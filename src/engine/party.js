import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import { Transfers } from './transfers.js'
import { cleanHit } from './p2p.js'
import { publicView } from './library.js'
import { cleanText, isHex, sleep, kindOf } from './util.js'

const BEAT = 4000 // how often a host repeats what is playing
const GONE = 15000 // a host this quiet has left
const PATIENCE = 60000 // but the music plays on this long for people listening, in case it's only a bad connection
const MAX = { audio: 300 * 1024 ** 2, video: 16 * 1024 ** 3 }
const PER_ROOM = 8
const KEEP = 6 // songs held on disk while tuned in
const KEEP_BYTES = 2 * 1024 ** 3 // videos fill a disk quickly
const fits = f => Object.hasOwn(MAX, f.kind) && f.size <= MAX[f.kind]
const SAMPLES = 8

/**
 * Listening parties. A host tells a room what their deck is doing; listeners fetch the song,
 * work out how far apart the two clocks are, and play the same moment at the same time.
 * Videos are too big to wait for, so those start playing while they arrive.
 */
export class Party extends EventEmitter {
  constructor ({ dir, network, library, limiter, now = Date.now }) {
    super()
    this.net = network
    this.library = library
    this.now = now
    this.mine = null // the party we host
    this.live = new Map() // host id -> party we can hear about
    this.tuned = null // { id, host, room, samples, offset }
    // Songs land here rather than in the download folder, and are gone by the next start.
    this.begun = new Set() // videos with enough here to start
    this.dir = path.join(dir, 'party')
    fs.rmSync(this.dir, { recursive: true, force: true })
    fs.mkdirSync(this.dir, { recursive: true })
    this.cache = new Transfers({ dir: this.dir, network, downloadDir: () => this.dir })
    if (limiter) this.cache.limiter = limiter
    this.cache.on('change', () => this._changed())
    this.cache.on('begun', root => { this.begun.add(root); this._changed() })
    this.cache.on('done', () => { this._fetch(); this._changed() })
    network.on('party', p => this._onparty(p))
    network.on('sync', (peer, m) => this._onsync(peer, m))
    this.beat = setInterval(() => { if (this.mine) this._send() }, BEAT)
    this.sweep = setInterval(() => this._sweep(), 2000)
    this.beat.unref?.(); this.sweep.unref?.()
  }

  _changed () { this.emit('change') }

  /** What the interface needs. `got` is our own clock, so anyone can draw a moving position. */
  view () {
    const show = ({ ts, ears, ...p }) => ({ ...p, ears: [...ears] })
    const list = [...this.live.values()].map(show)
    if (this.mine) list.unshift({ ...show({ ...this.mine, ears: this.mine.ears.keys() }), mine: true, host: this.net.id, handle: this.net.profile().handle })
    const t = this.tuned; const song = t && this.live.get(t.host)?.song
    return { list, tuned: t && { id: t.id, offset: t.offset, lost: t.lost, ref: song ? this._ref(song.root) : null, progress: song ? this._progress(song.root) : 0 } }
  }

  // ---- hosting ----------------------------------------------------------------

  host (room) {
    if (!this.net.rooms.has(room)) throw new Error('Join that room first')
    this.leave()
    this.end()
    this.mine = { id: crypto.randomBytes(16).toString('hex'), room, song: null, next: null, playing: false, pos: 0, at: this.now(), got: Date.now(), hidden: false, ears: new Map(), ts: 0 }
    this._send()
    this._changed()
  }

  /** The deck changed. Only files the host shares are ever announced. */
  cast ({ root, next, playing, pos, at }) {
    const m = this.mine
    if (!m) return
    const song = r => { const e = isHex(r) && this.library.shared(r); return e && fits(e) ? publicView(e) : null }
    m.song = song(root)
    m.next = song(next)
    m.hidden = !!root && !m.song
    m.playing = !!playing
    m.pos = Number.isFinite(pos) ? Math.max(0, pos) : 0
    m.at = Number.isFinite(at) ? Math.round(at) : this.now()
    m.got = Date.now()
    this._send()
    this._changed()
  }

  end () {
    if (!this.mine) return
    this._send(false)
    this.mine = null
    this._changed()
  }

  _send (on = true) {
    const m = this.mine; const now = this.now()
    if (m.playing) { m.pos = Math.max(0, m.pos + (now - m.at) / 1000); m.at = now; m.got = Date.now() }
    m.ts = Math.max(m.ts + 1, now)
    const { id, song, next, playing, pos, at, ts } = m
    this.net.cast(m.room, { id, handle: this.net.profile().handle, ts, on, song, next, playing, pos, at, ears: [...m.ears.keys()].slice(0, 64) })
  }

  /** A listener checking in: answer with our clock, and remember they are here. */
  _onsync (peer, m) {
    const p = this.mine
    const no = why => { if (Number.isSafeInteger(m.req)) peer.send({ t: 'no', req: m.req, why }) }
    if (!p || m.id !== p.id || !peer.rooms.has(this.net.rooms.get(p.room)?.id)) return no('no party')
    if (m.off) { if (p.ears.delete(peer.id)) this._changed(); return }
    if (!Number.isSafeInteger(m.req)) return
    peer.send({ t: 'ok', req: m.req, v: this.now() })
    const fresh = !p.ears.has(peer.id)
    p.ears.set(peer.id, Date.now())
    if (fresh) this._changed()
  }

  // ---- listening ----------------------------------------------------------------

  _onparty ({ room, from, body: b }) {
    const old = this.live.get(from)
    if (!isHex(b.id, 16) || !Number.isSafeInteger(b.ts) || !Number.isSafeInteger(b.at) || !Number.isFinite(b.pos) || b.pos < 0 || (old && b.ts <= old.ts)) return
    if (b.on !== true) { if (old?.id === b.id) this.drop(from); return }
    if (!old && [...this.live.values()].filter(p => p.room === room).length >= PER_ROOM) return
    // Starting a new party ends the old one, along with anyone's place in it.
    if (old && old.id !== b.id && this.tuned?.id === old.id) this.tuned = null
    const song = s => { const f = cleanHit(s, { id: from }); return f && fits(f) ? f : null }
    this.live.set(from, {
      id: b.id, room, host: from, handle: cleanText(b.handle, 24).trim() || 'anon', ts: b.ts,
      song: song(b.song), next: song(b.next), playing: b.playing === true, pos: b.pos, at: b.at, got: Date.now(),
      ears: (Array.isArray(b.ears) ? b.ears : []).filter(e => isHex(e)).slice(0, 64)
    })
    if (this.tuned?.host === from) this._fetch()
    this._changed()
  }

  tune (id) {
    const p = [...this.live.values()].find(x => x.id === id)
    if (!p) throw new Error('That party is over')
    if (this.tuned?.id === id) return
    this.end()
    this.leave()
    const t = this.tuned = { id, host: p.host, room: p.room, samples: [], offset: null, lost: false }
    this._fetch()
    this._changed()
    this._keepSync(t)
  }

  leave () {
    const t = this.tuned
    if (!t) return
    this.tuned = null
    this.net.peers.get(t.host)?.send({ t: 'sync', id: t.id, off: true })
    for (const x of this.cache.items) if (x.state !== 'done') this.cache.pause(x.id)
    this._changed()
  }

  /** Same idea as NTP: the quickest round trip gives the most honest reading of the other clock. */
  async _keepSync (t) {
    while (this.tuned === t) {
      try {
        const peer = await this.net.reach(t.host)
        if (this.tuned !== t) return
        if (!peer) throw new Error('unreachable')
        const sent = this.now()
        const theirs = await peer.request({ t: 'sync', id: t.id }, 5000)
        const back = this.now()
        if (!Number.isFinite(theirs)) throw new Error('bad clock')
        t.samples.push({ trip: back - sent, offset: theirs - (sent + back) / 2 })
        if (t.samples.length > SAMPLES) t.samples.shift()
        const best = t.samples.reduce((a, b) => b.trip < a.trip ? b : a)
        if (best.offset !== t.offset || t.lost) { t.offset = best.offset; t.lost = false; if (this.tuned === t) this._changed() }
      } catch {
        if (!t.lost && this.tuned === t) { t.lost = true; this._changed() }
      }
      await sleep(!t.lost && t.samples.length < 5 ? 120 : BEAT)
    }
  }

  _cached (root) { return this.cache.items.find(t => t.root === root && t.state === 'done') }
  _here (root) { return this.library.byRoot.has(root) || !!this._cached(root) }
  _ref (root) { return this.library.byRoot.has(root) ? 'f/' + root : this._cached(root) || this.begun.has(root) ? 'p/' + root : null }
  _progress (root) { const t = this.cache.items.find(x => x.root === root); return this._here(root) ? 1 : t ? t.received / t.size : 0 }

  /** Get what is playing, then what comes next, so the change of tape has no gap. */
  _fetch () {
    const p = this.tuned && this.live.get(this.tuned.host)
    if (!p) return
    for (const f of [p.song, p.next]) {
      if (!f || this._here(f.root)) continue
      const t = this.cache.items.find(x => x.root === f.root)
      if (!t || !['active', 'queued'].includes(t.state)) this.cache.add({ root: f.root, name: f.name, size: f.size, owners: [p.host] })
      break
    }
    const wanted = new Set([p.song?.root, p.next?.root])
    let bytes = this.cache.items.reduce((n, t) => n + (wanted.has(t.root) ? t.size : 0), 0); let kept = wanted.size
    for (const t of this.cache.items.filter(x => !wanted.has(x.root))) {
      if (++kept > KEEP || (bytes += t.size) > KEEP_BYTES) this._discard(t)
      // Someone who skips through videos shouldn't make us finish each one.
      else if (kindOf(t.name) === 'video' && t.state !== 'done') this.cache.pause(t.id)
    }
  }

  _discard (t) {
    const file = t.state === 'done' && t.path
    this.begun.delete(t.root)
    this.cache.remove(t.id).then(() => file && fsp.rm(file, { force: true })).catch(() => {})
  }

  media (root) { return this._cached(root)?.path || null }
  arriving (root) { return this.begun.has(root) ? this.cache.items.find(t => t.root === root) || null : null }

  // ---- housekeeping -----------------------------------------------------------------

  drop (host) {
    if (this.tuned?.host === host) this.leave()
    if (this.live.delete(host)) this._changed()
  }

  leftRoom (room) {
    if (this.mine?.room === room) this.end()
    for (const p of [...this.live.values()]) if (p.room === room) this.drop(p.host)
  }

  _sweep () {
    const now = Date.now(); const old = now - GONE
    for (const p of [...this.live.values()]) if (now - p.got > (this.tuned?.host === p.host ? PATIENCE : GONE)) this.drop(p.host)
    if (this.mine) for (const [id, at] of this.mine.ears) if (at < old) { this.mine.ears.delete(id); this._changed() }
  }

  async close () {
    clearInterval(this.beat)
    clearInterval(this.sweep)
    this.end()
    this.leave()
    await this.cache.close()
  }
}
