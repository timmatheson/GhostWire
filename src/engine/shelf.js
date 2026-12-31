import crypto from 'node:crypto'
import path from 'node:path'
import { JsonStore, cleanText, isHex } from './util.js'

const MAX_LISTS = 200
const MAX_TRACKS = 5000

/** Liked files and playlists. They go by a file's hash, so renaming or moving it changes nothing. */
export class Shelf {
  constructor ({ dir, onChange = () => {} }) {
    this.store = new JsonStore(path.join(dir, 'shelf.json'), { liked: [], playlists: [] })
    this.data = this.store.data
    this.onChange = onChange
  }

  view () { return this.data }
  _changed () { this.store.save(); this.onChange() }
  _list (id) { const p = this.data.playlists.find(x => x.id === id); if (!p) throw new Error('That playlist is gone'); return p }
  _name (name, id) {
    name = cleanText(name, 60).trim()
    if (!name) throw new Error('Give the playlist a name')
    if (this.data.playlists.some(p => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) throw new Error('You already have a playlist with that name')
    return name
  }

  like (roots, on) {
    const pick = clean(roots); const set = new Set(pick)
    this.data.liked = this.data.liked.filter(r => !set.has(r))
    if (on) this.data.liked.unshift(...pick)
    this._changed()
  }

  create (name, roots = []) {
    if (this.data.playlists.length >= MAX_LISTS) throw new Error('That is a lot of playlists. Delete one first.')
    const p = { id: crypto.randomBytes(8).toString('hex'), name: this._name(name), tracks: clean(roots).slice(0, MAX_TRACKS) }
    this.data.playlists.push(p)
    this._changed()
    return p.id
  }

  rename (id, name) { const p = this._list(id); p.name = this._name(name, id); this._changed() }
  remove (id) { this.data.playlists = this.data.playlists.filter(p => p.id !== id); this._changed() }

  /** Returns how many were new to the playlist. */
  add (id, roots) {
    const p = this._list(id); const have = new Set(p.tracks)
    const fresh = clean(roots).filter(r => !have.has(r))
    if (p.tracks.length + fresh.length > MAX_TRACKS) throw new Error('That playlist is full')
    p.tracks.push(...fresh)
    this._changed()
    return fresh.length
  }

  drop (id, roots) { const p = this._list(id); const set = new Set(clean(roots)); p.tracks = p.tracks.filter(r => !set.has(r)); this._changed() }

  /** Put a track where another one is now. */
  move (id, root, to) {
    const p = this._list(id); const a = p.tracks.indexOf(root); const b = p.tracks.indexOf(to)
    if (a < 0 || b < 0 || a === b) return
    p.tracks.splice(a, 1)
    p.tracks.splice(b, 0, root)
    this._changed()
  }

  close () { return this.store.flush() }
}

const clean = roots => [...new Set([].concat(roots))].filter(r => isHex(r))
