import fsp from 'node:fs/promises'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { JsonStore, Speed, RateLimiter, safeName, safeRelDir, uniquePath, isHex, sleep, kindOf } from './util.js'
import { CHUNK, HASH, MAX_FILE, chunkCount, chunkSize, rootOf, verifyChunk, readFull } from './hash.js'

const MAX_ACTIVE = 4
const PIPELINE = 8 // chunks in flight per source
const RETRY_MS = 30000

/** Multi-source downloads. Every chunk is checked against the file's hash before it is kept. */
export class Transfers extends EventEmitter {
  constructor ({ dir, network, downloadDir, downloadLimit = 0 }) {
    super()
    this.net = network
    this.downloadDir = downloadDir // () => path
    this.store = new JsonStore(path.join(dir, 'transfers.json'), { items: [] })
    this.items = this.store.data.items
    this.live = new Map() // id -> runtime state
    this.limiter = new RateLimiter(downloadLimit)
    this.closed = false
    this.retryAt = new Map()
    this.readers = new Set() // wake-up calls for people playing a file that is still arriving
    for (const t of this.items) if (t.state === 'active') t.state = 'queued'
    network.on('peer-ready', peer => {
      // A source came back: try its waiting downloads right away.
      for (const t of this.items) if (t.state === 'waiting' && t.owners.includes(peer.id)) { t.state = 'queued'; this.retryAt.delete(t.id) }
      this.pump()
    })
    this.timer = setInterval(() => this._tick(), 2000)
    this.timer.unref?.()
  }

  add ({ root, name, size, owners = [], dir = '' }) {
    if (!isHex(root) || !Number.isSafeInteger(size) || size <= 0 || size > MAX_FILE) throw new Error('Invalid file link')
    owners = owners.filter(o => isHex(o) && o !== this.net.id)
    const old = this.items.find(t => t.root === root && t.state !== 'done')
    if (old) {
      for (const o of owners) if (!old.owners.includes(o)) old.owners.push(o)
      if (['error', 'paused', 'waiting'].includes(old.state)) old.state = 'queued'
      this._changed()
      this.pump()
      return old.id
    }
    const t = { id: root.slice(0, 16) + Date.now().toString(36), root, name: safeName(name), dir: safeRelDir(dir), size, owners, state: 'queued', received: 0, have: '', added: Date.now() }
    this.items.unshift(t)
    this._changed()
    this.pump()
    return t.id
  }

  pause (id) { const t = this._find(id); if (t && t.state !== 'done') { t.state = 'paused'; this._changed(); this.pump() } }
  resume (id) { const t = this._find(id); if (t && t.state !== 'done') { t.state = 'queued'; t.error = null; this.retryAt.delete(id); this._changed(); this.pump() } }

  async remove (id) {
    const t = this._find(id)
    if (!t) return
    this.items.splice(this.items.indexOf(t), 1)
    const run = this.live.get(id)
    const wasDone = t.state === 'done'
    t.state = 'removed'
    this._changed()
    await run?.finished
    if (!wasDone) await fsp.rm(this._part(t), { force: true })
    this.pump()
  }

  clearDone () {
    for (let i = this.items.length - 1; i >= 0; i--) if (this.items[i].state === 'done') this.items.splice(i, 1)
    this._changed()
  }

  list () {
    return this.items.map(t => {
      const run = this.live.get(t.id)
      return { id: t.id, root: t.root, name: t.name, kind: kindOf(t.name), size: t.size, state: t.state, received: t.received, error: t.error, added: t.added, finished: t.finished, speed: run ? run.speed.get() : 0, sources: run ? run.sources.size : 0, owners: t.owners.length }
    })
  }

  _find (id) { return this.items.find(t => t.id === id) }
  _part (t) { return path.join(this.downloadDir(), '.ghostwire-parts', t.root + '.part') }
  _changed () { this.store.save(); this._wake(); this.emit('change') }
  _wake () { for (const wake of [...this.readers]) wake() }

  /**
   * Part of a file from `start`, at most to the end of its chunk, even while the file is still arriving.
   * Asking for a chunk moves it, and what follows it, to the front of the line.
   */
  async read (id, start, end, patience = 60000) {
    const t = this._find(id)
    if (!t || !(start >= 0) || start >= t.size) throw new Error('Nothing to read there')
    const i = Math.floor(start / CHUNK)
    const want = Math.min(end, t.size - 1, (i + 1) * CHUNK - 1) - start + 1
    const from = async fh => {
      const buf = Buffer.allocUnsafeSlow(want)
      if (await readFull(fh, buf, want, start) !== want) throw new Error('That file changed')
      return buf
    }
    const giveUp = Date.now() + patience
    for (;;) {
      if (t.state === 'done') {
        const fh = await fsp.open(t.path, 'r')
        try { return await from(fh) } finally { await fh.close() }
      }
      if (this.closed || ['removed', 'paused', 'error'].includes(t.state) || Date.now() > giveUp) throw new Error('That file stopped arriving')
      const run = this.live.get(id)
      if (run?.have?.[i]) return from(run.fh)
      if (run?.have) hurry(run, i)
      await new Promise(resolve => {
        const wake = () => { clearTimeout(timer); this.readers.delete(wake); resolve() }
        const timer = setTimeout(wake, 500)
        this.readers.add(wake)
      })
    }
  }

  _tick () {
    const now = Date.now()
    for (const t of this.items) if (t.state === 'waiting' && now >= (this.retryAt.get(t.id) || 0)) t.state = 'queued'
    this.pump()
  }

  pump () {
    if (this.closed) return
    for (const t of [...this.items].reverse()) {
      if (this.live.size >= MAX_ACTIVE) return
      if (t.state !== 'queued' || this.live.has(t.id)) continue
      t.state = 'active'
      const run = { speed: new Speed(), sources: new Set() }
      this.live.set(t.id, run)
      run.finished = this._run(t, run).then(done => {
        if (t.state === 'active') t.state = done ? 'done' : 'waiting'
        if (t.state === 'waiting') { t.error = 'No source online'; this.retryAt.set(t.id, Date.now() + RETRY_MS) }
      }, err => {
        if (t.state === 'active') { t.state = 'error'; t.error = err.code === 'ENOSPC' ? 'Disk is full' : err.message }
      }).finally(() => {
        this.live.delete(t.id)
        this._changed()
        if (t.state === 'done') this.emit('done', t)
        this.pump()
      })
      this._changed()
    }
  }

  async _run (t, run) {
    const running = () => t.state === 'active' && !this.closed
    const banned = new Set()
    let onLate = () => {}
    const sources = await this._findSources(t, peer => onLate(peer))
    if (!running() || !sources.length) return false

    let leaves = null
    for (const p of sources) {
      try {
        const m = await p.request({ t: 'manifest', root: t.root })
        if (m.byteLength === chunkCount(t.size) * HASH && rootOf(t.size, m).toString('hex') === t.root) { leaves = Buffer.from(m); break }
        banned.add(p.id)
      } catch {}
    }
    if (!leaves) return false

    const part = this._part(t)
    await fsp.mkdir(path.dirname(part), { recursive: true })
    let fh
    try { fh = await fsp.open(part, 'r+') } catch { fh = await fsp.open(part, 'w+') }
    const n = chunkCount(t.size)
    const have = new Uint8Array(n)
    try {
      // Re-verify whatever an earlier session left behind rather than trusting the saved state.
      const onDisk = (await fh.stat()).size
      const claimed = Buffer.from(t.have || '', 'base64')
      const buf = Buffer.alloc(CHUNK)
      t.received = 0
      for (let i = 0; i < n && onDisk; i++) {
        if (!(claimed[i >> 3] & (1 << (i & 7)))) continue
        const want = chunkSize(t.size, i)
        if (await readFull(fh, buf, want, i * CHUNK) === want && verifyChunk(leaves, i, buf.subarray(0, want))) { have[i] = 1; t.received += want }
      }

      const todo = []
      for (let i = n - 1; i >= 0; i--) if (!have[i]) todo.push(i)
      let left = todo.length
      run.have = have; run.todo = todo; run.fh = fh
      if (kindOf(t.name) === 'video') this.emit('begun', t.root)
      this._wake()
      const save = () => {
        const bits = Buffer.alloc(Math.ceil(n / 8))
        for (let i = 0; i < n; i++) if (have[i]) bits[i >> 3] |= 1 << (i & 7)
        t.have = bits.toString('base64')
        this.store.save(2000)
      }

      let failure = null
      const worker = async peer => {
        let misses = 0
        while (running() && !failure && left && !banned.has(peer.id) && !peer.closed && misses < 3) {
          // Chunks still in flight elsewhere may come back if that source fails, so stay ready.
          if (!todo.length) { await sleep(40); continue }
          const i = todo.pop()
          let data
          try {
            await this.limiter.wait(chunkSize(t.size, i))
            data = await peer.request({ t: 'get', root: t.root, i })
          } catch (err) {
            todo.push(i)
            misses++
            if (err.message === 'busy') await sleep(1000)
            continue
          }
          if (data.byteLength !== chunkSize(t.size, i) || !verifyChunk(leaves, i, data)) {
            todo.push(i)
            banned.add(peer.id) // sent data that doesn't match the hash
            this.emit('bad-source', { peer: peer.id, name: t.name })
            break
          }
          misses = 0
          try { await fh.write(data, 0, data.byteLength, i * CHUNK) } catch (err) { failure = err; break }
          have[i] = 1
          left--
          this._wake()
          t.received += data.byteLength
          run.speed.add(data.byteLength)
        }
      }
      const attach = async peer => {
        if (run.sources.has(peer.id) || banned.has(peer.id)) return
        run.sources.add(peer.id)
        await Promise.all(Array.from({ length: PIPELINE }, () => worker(peer)))
        run.sources.delete(peer.id)
      }
      const saver = setInterval(save, 3000)
      const jobs = new Set()
      const start = p => { const j = attach(p).finally(() => jobs.delete(j)); jobs.add(j) }
      const joiner = peer => {
        if (!running() || !left) return
        peer.request({ t: 'have', root: t.root }).then(ok => { if (ok === true && running() && left && !failure) start(peer) }).catch(() => {})
      }
      this.net.on('peer-ready', joiner)
      onLate = p => { if (running() && left && !failure) start(p) }
      try {
        for (const p of sources) start(p)
        while (jobs.size) await Promise.race(jobs)
      } finally {
        clearInterval(saver)
        onLate = () => {}
        this.net.off('peer-ready', joiner)
        save()
      }
      if (failure) throw failure
      if (left) return false
      if (!running()) return false
      await fh.sync()
    } finally { run.have = null; await fh.close() }

    const dir = path.join(this.downloadDir(), t.dir || '')
    await fsp.mkdir(dir, { recursive: true })
    const dest = await uniquePath(path.join(dir, t.name))
    await fsp.rename(part, dest)
    t.path = dest
    t.finished = Date.now()
    t.have = ''
    t.error = null
    return true
  }

  /** Known owners plus any connected peer that also has the file. */
  async _findSources (t, onLate) {
    const found = new Map()
    let returned = false
    const ask = async peer => {
      if (!peer || found.has(peer.id)) return
      try { if (await peer.request({ t: 'have', root: t.root }, 8000) === true) { found.set(peer.id, peer); if (returned) onLate(peer) } } catch {}
    }
    let first
    const gotOne = new Promise(resolve => { first = resolve })
    const all = Promise.all([
      ...t.owners.slice(0, 12).map(async o => ask(await this.net.reach(o))),
      ...[...this.net.peers.values()].filter(p => p.profile && !t.owners.includes(p.id)).map(ask)
    ].map(p => p.then(() => { if (found.size) first() })))
    // Don't let one unreachable owner stall the start; stragglers join through onLate.
    await Promise.race([all, gotOne.then(() => sleep(400))])
    returned = true
    for (const id of found.keys()) if (!t.owners.includes(id)) t.owners.push(id)
    return [...found.values()]
  }

  async close () {
    this.closed = true
    this._wake()
    clearInterval(this.timer)
    await Promise.race([Promise.allSettled([...this.live.values()].map(r => r.finished)), sleep(1500)])
    for (const t of this.items) if (t.state === 'active') t.state = 'queued'
    await this.store.flush()
  }
}

/** Workers take from the end of the list, so put chunk i there, with the ones after it next. */
function hurry ({ todo, have }, i) {
  if (todo.at(-1) === i || !todo.includes(i)) return
  const rank = x => x >= i ? x - i : x + have.length
  todo.sort((a, b) => rank(b) - rank(a))
}
