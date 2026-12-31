import fsp from 'node:fs/promises'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { parseFile } from 'music-metadata'
import { JsonStore, kindOf, extOf, isHex } from './util.js'
import { hashFile, MAX_FILE, HASH, chunkCount, rootOf } from './hash.js'

const JUNK = /^(thumbs\.db|desktop\.ini|\.ds_store)$/i
const PARTIAL = /\.(part|crdownload|download|tmp|!ut)$/i

export const normalize = s => String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Indexes folders, hashes their files and answers searches. */
export class Library extends EventEmitter {
  constructor ({ dir, getFolders, getHidden = () => new Set() }) {
    super()
    this.manifestDir = path.join(dir, 'manifests')
    this.getFolders = getFolders // -> [{ path, shared }]
    this.getHidden = getHidden // -> Set of roots the user keeps to themselves
    this.cache = new JsonStore(path.join(dir, 'index.json'), { files: {} })
    this.entries = new Map() // absolute path -> entry
    this.byRoot = new Map() // root -> entry (a shared copy wins)
    this.scan = { active: false, done: 0, total: 0, file: '' }
    this.running = null
    this.again = false
    this.closed = false
  }

  /** Rescan every folder. Calls made mid-scan are folded into one follow-up pass. */
  rescan () {
    if (this.running) { this.again = true; return this.running }
    this.running = (async () => {
      do { this.again = false; await this._scan() } while (this.again && !this.closed)
    })().finally(() => { this.running = null })
    return this.running
  }

  async _scan () {
    await fsp.mkdir(this.manifestDir, { recursive: true })
    const found = new Map()
    for (const folder of this.getFolders()) await this._walk(folder.path, folder, found)

    for (const p of this.entries.keys()) if (!found.has(p)) this.entries.delete(p)
    const todo = []
    for (const [p, f] of found) {
      const c = this.cache.data.files[p]
      if (c && c.size === f.size && c.mtime === f.mtime && isHex(c.root)) this._put(p, f, c)
      else todo.push([p, f])
    }
    this._reindex()
    this.scan = { active: todo.length > 0, done: 0, total: todo.length, file: '' }
    this.emit('change')
    for (const [p, f] of todo) {
      if (this.closed || this.again) break
      this.scan.file = f.name
      this.emit('scan', this.scan)
      try { await this._ingest(p, f) } catch (err) { if (this.closed) break }
      this.scan.done++
    }
    for (const p of Object.keys(this.cache.data.files)) if (!found.has(p)) delete this.cache.data.files[p]
    this.scan = { active: false, done: 0, total: 0, file: '' }
    this._reindex()
    this.cache.save()
    this.emit('scan', this.scan)
    this.emit('change')
  }

  async _walk (dir, folder, out, depth = 0) {
    if (depth > 24 || this.closed) return
    let list
    try { list = await fsp.readdir(dir, { withFileTypes: true }) } catch { return }
    for (const d of list) {
      // Dotfiles and symlinks are never indexed: links could lead outside the shared folder.
      if (d.name.startsWith('.') || JUNK.test(d.name) || PARTIAL.test(d.name) || d.isSymbolicLink()) continue
      const p = path.join(dir, d.name)
      if (d.isDirectory()) { await this._walk(p, folder, out, depth + 1); continue }
      if (!d.isFile()) continue
      let st
      try { st = await fsp.stat(p) } catch { continue }
      if (!st.size || st.size > MAX_FILE) continue
      const prev = out.get(p)
      const rel = path.join(path.basename(folder.path), path.relative(folder.path, dir))
      out.set(p, { name: d.name, dir: rel.split(path.sep).join('/'), size: st.size, mtime: Math.round(st.mtimeMs), shared: folder.shared || !!prev?.shared })
    }
  }

  async _ingest (p, f) {
    const { root, leaves } = await hashFile(p, f.size, { aborted: () => this.closed })
    const c = { size: f.size, mtime: f.mtime, root, added: Date.now() }
    if (kindOf(f.name) === 'video') {
      // Only the length: titles inside videos are more often a program's name than a film's.
      try { const { format } = await parseFile(p, { skipCovers: true, duration: false }); if (format.duration) c.meta = { secs: Math.round(format.duration) } } catch {}
    }
    if (kindOf(f.name) === 'audio') {
      try {
        const { common, format } = await parseFile(p, { skipCovers: true, duration: false })
        c.meta = {
          artist: common.artist?.slice(0, 200),
          title: common.title?.slice(0, 200),
          album: common.album?.slice(0, 200),
          track: common.track?.no || undefined,
          year: common.year,
          secs: format.duration ? Math.round(format.duration) : undefined,
          kbps: format.bitrate ? Math.round(format.bitrate / 1000) : undefined,
          lossless: format.lossless || undefined
        }
      } catch {}
    }
    await fsp.writeFile(this._manifestPath(root), leaves)
    this.cache.data.files[p] = c
    this.cache.save(2000)
    this._put(p, f, c)
    const entry = this.entries.get(p)
    const old = this.byRoot.get(root)
    if (!old || (!old.shared && entry.shared)) this.byRoot.set(root, entry)
    return entry
  }

  _put (p, f, c) {
    const m = c.meta || {}
    this.entries.set(p, {
      path: p, root: c.root, name: f.name, dir: f.dir, size: f.size, shared: f.shared && !this.getHidden().has(c.root), folderShared: f.shared, added: c.added || f.mtime,
      kind: kindOf(f.name), ext: extOf(f.name), meta: c.meta,
      hay: ' ' + normalize([f.dir, f.name, m.artist, m.title, m.album].filter(Boolean).join(' '))
    })
  }

  /** Hiding goes by content, so every copy of a file is covered at once. */
  applyHidden () {
    const hidden = this.getHidden()
    for (const e of this.entries.values()) e.shared = e.folderShared && !hidden.has(e.root)
    this._reindex()
    this.emit('change')
  }

  _reindex () {
    this.byRoot.clear()
    for (const e of this.entries.values()) {
      const old = this.byRoot.get(e.root)
      if (!old || (!old.shared && e.shared)) this.byRoot.set(e.root, e)
    }
  }

  _manifestPath (root) { return path.join(this.manifestDir, root + '.bin') }

  /** The entry for a root, only if the user shares it. Peers must go through here. */
  shared (root) {
    const e = this.byRoot.get(root)
    return e?.shared ? e : null
  }

  async manifest (root) {
    const e = this.byRoot.get(root)
    if (!e) return null
    try {
      const leaves = await fsp.readFile(this._manifestPath(root))
      if (leaves.length === chunkCount(e.size) * HASH && rootOf(e.size, leaves).toString('hex') === root) return leaves
    } catch {}
    return null
  }

  search (text, { kind, limit = 100, sharedOnly = true } = {}) {
    const words = normalize(text).split(' ').filter(Boolean).slice(0, 12)
    if (!words.length) return []
    const out = []
    for (const e of this.entries.values()) {
      if (sharedOnly && !e.shared) continue
      if (kind && kind !== 'any' && e.kind !== kind) continue
      if (words.every(w => e.hay.includes(w))) { out.push(e); if (out.length >= limit) break }
    }
    return out
  }

  sharedList () { return [...this.entries.values()].filter(e => e.shared) }

  totals () {
    let files = 0; let bytes = 0
    for (const e of this.entries.values()) if (e.shared) { files++; bytes += e.size }
    return { files, bytes }
  }

  async close () {
    this.closed = true
    await this.running?.catch(() => {})
    await this.cache.flush()
  }
}

/** What other peers get to see about a file: never its real location on disk. */
export const publicView = e => ({ root: e.root, name: e.name, dir: e.dir, size: e.size, kind: e.kind, meta: e.meta })
