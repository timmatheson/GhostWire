import fsp from 'node:fs/promises'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import WebTorrent from 'webtorrent'
import parseTorrent from 'parse-torrent'
import { JsonStore, kindOf, sleep } from './util.js'
import { CHUNK } from './hash.js'

const ANNOUNCE = ['udp://tracker.opentrackr.org:1337/announce', 'udp://open.stealth.si:80/announce', 'udp://exodus.desync.com:6969/announce']

export class Torrents extends EventEmitter {
  constructor ({ dir, downloadDir, limits = {}, seedAfter = () => true, onBytes, clientOpts = {} }) {
    super()
    this.dir = path.join(dir, 'torrents')
    this.downloadDir = downloadDir
    this.seedAfter = seedAfter
    this.store = new JsonStore(path.join(dir, 'torrents.json'), { items: [] })
    this.items = this.store.data.items
    this.live = new Map() // infoHash -> webtorrent Torrent
    this.adding = new Set()
    this.client = new WebTorrent({ maxConns: 60, downloadLimit: limits.down || -1, uploadLimit: limits.up || -1, ...clientOpts })
    this.client.on('error', err => this.emit('fault', err.message))
    this.count = onBytes || (() => {})
  }

  async start () {
    await fsp.mkdir(this.dir, { recursive: true })
    for (const rec of this.items) if (!rec.paused) this._launch(rec).catch(err => { rec.error = err.message })
  }

  setLimits ({ down, up }) {
    this.client.throttleDownload(down || -1)
    this.client.throttleUpload(up || -1)
  }

  /** @param source magnet link, info hash, http(s) .torrent URL, or raw .torrent bytes */
  async add (source, { path: dest, name } = {}) {
    if (typeof source === 'string') {
      source = source.trim()
      if (/^https?:\/\//i.test(source)) source = await fetchTorrent(source)
      if (typeof source === 'string' && !/^magnet:\?/i.test(source) && !/^([0-9a-f]{40}|[a-z2-7]{32})$/i.test(source)) throw new Error('That is not a magnet link, info hash or .torrent URL')
    } else source = Buffer.from(source)
    let meta
    try { meta = await parseTorrent(source) } catch { throw new Error('That torrent is damaged or invalid') }
    if (!meta?.infoHash) throw new Error('That torrent has no info hash')
    const hash = meta.infoHash
    const known = this.items.find(i => i.hash === hash)
    if (known) { if (known.paused || known.error) await this.resume(hash); return hash }
    const rec = { hash, name: meta.name || name || hash, path: dest || this.downloadDir(), added: Date.now(), paused: false, magnet: typeof source === 'string' ? source : null, size: meta.length || 0, skip: [] }
    if (Buffer.isBuffer(source)) await fsp.writeFile(this._file(hash), source)
    this.items.unshift(rec)
    this._changed()
    this._launch(rec).catch(err => { rec.error = err.message; this._changed() })
    return hash
  }

  async _launch (rec) {
    if (this.live.has(rec.hash) || this.adding.has(rec.hash)) return
    this.adding.add(rec.hash)
    try {
      rec.error = null
      let source = rec.magnet || rec.hash
      try { source = await fsp.readFile(this._file(rec.hash)) } catch {}
      if (rec.paused || !this.items.includes(rec)) return
      await fsp.mkdir(rec.path, { recursive: true })
      const t = this.client.add(source, { path: rec.path, deselect: !!rec.skip?.length })
      this.live.set(rec.hash, t)
      t.on('error', err => {
        rec.error = err.message
        if (this.live.get(rec.hash) === t) this.live.delete(rec.hash)
        this._changed()
      })
      t.on('metadata', () => { fsp.writeFile(this._file(rec.hash), t.torrentFile).catch(() => {}) })
      t.on('ready', () => {
        rec.name = t.name
        rec.size = t.length
        if (rec.skip?.length) t.files.forEach((f, i) => { if (!rec.skip.includes(i)) f.select() })
        this._changed()
      })
      t.on('download', n => this.count('down', n))
      t.on('upload', n => { rec.uploaded = (rec.uploaded || 0) + n; this.count('up', n) })
      t.on('done', () => {
        // 'done' also fires when existing data passes its recheck; only announce it once.
        if (!rec.finished) {
          rec.finished = Date.now()
          this.emit('done', { hash: rec.hash, name: t.name })
          if (!this.seedAfter()) this.pause(rec.hash)
        }
        this._changed()
      })
    } finally { this.adding.delete(rec.hash) }
  }

  async pause (hash) {
    const rec = this._find(hash)
    if (!rec) return
    const t = this.live.get(hash)
    if (t) { rec.progress = t.progress; rec.received = t.downloaded }
    rec.paused = true
    await this._stop(hash)
    this._changed()
  }

  async resume (hash) {
    const rec = this._find(hash)
    if (!rec) return
    rec.paused = false
    this._changed()
    await this._launch(rec)
  }

  async remove (hash) {
    const rec = this._find(hash)
    if (!rec) return
    this.items.splice(this.items.indexOf(rec), 1)
    await this._stop(hash)
    await fsp.rm(this._file(hash), { force: true })
    this._changed()
  }

  _stop (hash) {
    const t = this.live.get(hash)
    this.live.delete(hash)
    // Files stay on disk; only the session is torn down.
    return t && !t.destroyed ? new Promise(resolve => t.destroy({ destroyStore: false }, () => resolve())) : Promise.resolve()
  }

  /** Choose which files to fetch. Restarts the session because selections are fixed when it opens. */
  async selectFiles (hash, skip) {
    const rec = this._find(hash)
    const t = this.live.get(hash)
    if (!rec || !t?.ready) return
    rec.skip = [...new Set(skip)].filter(i => Number.isInteger(i) && i >= 0 && i < t.files.length)
    rec.finished = null
    this._changed()
    await this._stop(hash)
    await this._launch(rec)
  }

  async create (source, { name, trackers = true } = {}) {
    const t = await new Promise((resolve, reject) => {
      const t = this.client.seed(source, { name: name || path.basename(source), announce: trackers ? ANNOUNCE : [], createdBy: 'Ghostwire' }, resolve)
      t.on('error', reject)
    })
    const hash = t.infoHash
    if (!this._find(hash)) {
      await fsp.writeFile(this._file(hash), t.torrentFile)
      this.items.unshift({ hash, name: t.name, path: path.dirname(source), added: Date.now(), finished: Date.now(), paused: false, magnet: t.magnetURI, size: t.length, skip: [] })
    }
    const rec = this._find(hash)
    t.on('upload', n => { rec.uploaded = (rec.uploaded || 0) + n; this.count('up', n) })
    this.live.set(hash, t)
    this._changed()
    return { hash, magnet: t.magnetURI }
  }

  list () {
    return this.items.map(rec => {
      const t = this.live.get(rec.hash)
      const progress = t ? (t.ready ? t.progress : 0) : rec.finished ? 1 : (rec.progress || 0)
      const state = rec.error ? 'error' : rec.paused ? 'paused' : !t ? 'starting' : !t.metadata ? 'metadata' : !t.ready ? 'checking' : t.done ? 'seeding' : 'active'
      return {
        hash: rec.hash, name: t?.name || rec.name, size: t?.length || rec.size, path: rec.path, added: rec.added, state, error: rec.error, progress,
        received: Math.round((t?.length || rec.size || 0) * progress), uploaded: rec.uploaded || 0,
        down: t?.downloadSpeed || 0, up: t?.uploadSpeed || 0, peers: t?.numPeers || 0, eta: t && !t.done && Number.isFinite(t.timeRemaining) ? t.timeRemaining : null
      }
    })
  }

  detail (hash) {
    const t = this.live.get(hash)
    const rec = this._find(hash)
    if (!rec) return null
    return {
      hash,
      magnet: t?.magnetURI || rec.magnet || 'magnet:?xt=urn:btih:' + hash,
      files: t?.ready ? t.files.map((f, i) => ({ i, name: f.name, path: f.path, size: f.length, progress: f.progress, kind: kindOf(f.name), skip: !!rec.skip?.includes(i) })) : []
    }
  }

  /** Size and name of a file that is still arriving. */
  arriving (hash, index) {
    const t = this.live.get(hash)
    const f = t?.ready ? t.files[index] : null
    return f && !this._find(hash)?.skip?.includes(index) ? { size: f.length, name: f.name } : null
  }

  /** Part of a file from `start`, at most to the end of its piece, fetching that piece and the next few first. */
  async read (hash, index, start, end, patience = 60000) {
    const t = this.live.get(hash)
    const f = t?.ready ? t.files[index] : null
    if (!f || !(start >= 0) || start >= f.length) throw new Error('Nothing to read there')
    const at = f.offset + start
    const p = Math.floor(at / t.pieceLength); const last = Math.floor((f.offset + f.length - 1) / t.pieceLength)
    const length = Math.min(end - start + 1, f.length - start, (p + 1) * t.pieceLength - at, CHUNK)
    const giveUp = Date.now() + patience
    if (!t.bitfield.get(p)) { t.select(p, Math.min(last, p + 8), 5); t.critical(p, Math.min(last, p + 2)) }
    while (!t.bitfield.get(p)) {
      if (Date.now() > giveUp || this.live.get(hash) !== t) throw new Error('That file stopped arriving')
      await sleep(150)
    }
    return new Promise((resolve, reject) => t.store.get(p, { offset: at - p * t.pieceLength, length }, (err, buf) => err ? reject(err) : resolve(Buffer.from(buf))))
  }

  /** Path of a finished file inside a torrent, for playback. */
  filePath (hash, index) {
    const t = this.live.get(hash)
    const f = t?.ready ? t.files[index] : null
    return f && f.progress === 1 ? path.join(t.path, f.path) : null
  }

  _find (hash) { return this.items.find(i => i.hash === hash) }
  _file (hash) { return path.join(this.dir, hash + '.torrent') }
  _changed () { this.store.save(); this.emit('change') }

  async close () {
    await this.store.flush()
    await Promise.race([new Promise(resolve => this.client.destroy(() => resolve())), new Promise(resolve => setTimeout(resolve, 2000))])
  }
}

async function fetchTorrent (url) {
  let res
  // Follow redirects by hand: indexers often redirect a download address to a magnet link.
  for (let hop = 0; ; hop++) {
    res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30000) }).catch(() => { throw new Error('Could not download that torrent') })
    const to = res.status >= 300 && res.status < 400 && res.headers.get('location')
    if (!to) break
    await res.body?.cancel()
    if (/^magnet:\?/i.test(to)) return to
    if (hop >= 6) throw new Error('That torrent address goes round in circles')
    url = new URL(to, url)
    if (!/^https?:$/.test(url.protocol)) throw new Error('That torrent address is not safe to open')
  }
  if (!res.ok) throw new Error(`Could not download that torrent (HTTP ${res.status})`)
  const max = 20 * 1024 * 1024
  const parts = []
  let n = 0
  for await (const chunk of res.body) {
    n += chunk.length
    if (n > max) throw new Error('That file is too big to be a torrent')
    parts.push(chunk)
  }
  return Buffer.concat(parts)
}
