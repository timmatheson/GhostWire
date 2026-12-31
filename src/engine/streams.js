import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { Transfers } from './transfers.js'
import { cleanText, kindOf } from './util.js'

const KEEP = 4
const KEEP_BYTES = 4 * 1024 ** 3

/** Plays someone's file without keeping it. It arrives like any download, but in a folder that is emptied at the next start. */
export class Streams extends EventEmitter {
  constructor ({ dir, network, library, limiter }) {
    super()
    this.library = library
    this.dir = path.join(dir, 'stream')
    fs.rmSync(this.dir, { recursive: true, force: true })
    fs.mkdirSync(this.dir, { recursive: true })
    this.cache = new Transfers({ dir: this.dir, network, downloadDir: () => this.dir })
    if (limiter) this.cache.limiter = limiter
    this.cache.on('change', () => this.emit('change'))
    this.cache.on('bad-source', b => this.emit('bad-source', b))
  }

  /** Returns the ref to play. */
  open ({ root, name, size, owners = [] }) {
    name = cleanText(name, 255)
    if (!['audio', 'video'].includes(kindOf(name))) throw new Error('Only music and videos can be played')
    if (this.library.byRoot.has(root)) return 'f/' + root
    if (!this.media(root)) this.cache.add({ root, name, size, owners })
    this.focus(root)
    let bytes = 0; let kept = 0
    for (const t of [...this.cache.items].sort((a, b) => (b.root === root) - (a.root === root))) {
      bytes += t.size
      if (++kept > 1 && (kept > KEEP || bytes > KEEP_BYTES)) this._discard(t)
    }
    return 's/' + root
  }

  /** Only what's on the deck keeps arriving. */
  focus (root) {
    for (const t of this.cache.items) {
      if (t.state === 'done') continue
      if (t.root !== root) this.cache.pause(t.id); else if (t.state === 'paused') this.cache.resume(t.id)
    }
  }

  _discard (t) {
    const file = t.state === 'done' && t.path
    this.cache.remove(t.id).then(() => file && fsp.rm(file, { force: true })).catch(() => {})
  }

  media (root) { return this.cache.items.find(t => t.root === root && t.state === 'done')?.path || null }
  arriving (root) { return this.cache.items.find(t => t.root === root) || null }
  view () { return this.cache.list().map(({ root, state, received, size, speed }) => ({ root, state, received, size, speed })) }
  close () { return this.cache.close() }
}
