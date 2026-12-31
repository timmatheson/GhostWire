import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import b4a from 'b4a'
import { CHUNK, HASH, blake, chunkCount, chunkSize, rootOf, verifyChunk } from './hash.js'
import { isHex } from './util.js'

export const MAX_PICTURE = 8 * 1024 * 1024
const MAX_SIDE = 4096
const PARALLEL = 4

/** Type and dimensions from a picture's own first bytes, or null if it isn't one we show. */
export function sniff (d) {
  const ok = (type, w, h) => w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE ? { type, w, h } : null
  if (!d || d.byteLength < 30 || d.byteLength > MAX_PICTURE) return null
  const b = Buffer.from(d.buffer, d.byteOffset, d.byteLength)
  const tag = (at, n = 4) => b.toString('latin1', at, at + n)
  if (/^GIF8[79]a$/.test(tag(0, 6))) return ok('gif', b.readUInt16LE(6), b.readUInt16LE(8))
  if (tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return null
  if (tag(12) === 'VP8X') return ok('webp', b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1)
  if (tag(12) === 'VP8L') { const v = b.readUInt32LE(21); return b[20] === 0x2f ? ok('webp', (v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1) : null }
  if (tag(12) === 'VP8 ') return ok('webp', b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff)
  return null
}

/** Validate a picture record that came from another machine. */
export function cleanPicture (p) {
  if (!p || typeof p !== 'object' || !isHex(p.root) || !['webp', 'gif'].includes(p.type)) return null
  const whole = (n, max) => Number.isSafeInteger(n) && n > 0 && n <= max
  if (!whole(p.size, MAX_PICTURE) || !whole(p.w, MAX_SIDE) || !whole(p.h, MAX_SIDE)) return null
  return { root: p.root, type: p.type, size: p.size, w: p.w, h: p.h }
}

function leavesOf (data) {
  const n = chunkCount(data.byteLength)
  const leaves = b4a.alloc(n * HASH)
  for (let i = 0; i < n; i++) leaves.set(blake(data.subarray(i * CHUNK, i * CHUNK + chunkSize(data.byteLength, i))), i * HASH)
  return leaves
}

/**
 * Pictures sent in chat. They live apart from the library, so they never show up in searches,
 * and only the person who sent one hands it out, to the people it was sent to.
 */
export class Pictures {
  constructor ({ dir, logs, onHave = () => {} }) {
    this.dir = path.join(dir, 'pictures')
    this.logs = logs
    this.onHave = onHave
    this.net = null
    this.have = new Map() // root -> path
    this.getting = new Map() // root -> promise
    fs.mkdirSync(this.dir, { recursive: true })
    // Old messages fall off the end of the log; their pictures go with them.
    const wanted = new Set(this._all().filter(m => m.img).map(m => m.img.root))
    for (const f of fs.readdirSync(this.dir)) {
      const root = f.split('.')[0]
      if (wanted.has(root) && /^[0-9a-f]{64}\.(webp|gif)$/.test(f)) this.have.set(root, path.join(this.dir, f))
      else fs.rmSync(path.join(this.dir, f), { force: true })
    }
  }

  _all () { return [...Object.values(this.logs.rooms), ...Object.values(this.logs.dms)].flat() }

  /** Keep a picture we are about to send. */
  async add (data) {
    const s = data instanceof Uint8Array && sniff(data)
    if (!s) throw new Error('That picture can’t be sent')
    const root = b4a.toString(rootOf(data.byteLength, leavesOf(data)), 'hex')
    await this._keep(root, s.type, data)
    return { root, type: s.type, size: data.byteLength, w: s.w, h: s.h }
  }

  async _keep (root, type, data) {
    if (this.have.has(root)) return
    const file = path.join(this.dir, `${root}.${type}`)
    await fsp.writeFile(file + '.tmp', data, { mode: 0o600 })
    await fsp.rename(file + '.tmp', file)
    this.have.set(root, file)
    this.onHave(root)
  }

  /** What a peer may fetch: pictures we sent to them, or to a room they are in. */
  offered (root, peer) {
    if (!this.have.has(root)) return null
    const sent = list => list?.find(m => m.from === this.net.id && m.img?.root === root)
    const m = sent(this.logs.dms[peer.id]) || Object.entries(this.logs.rooms).filter(([name]) => peer.rooms.has(this.net.rooms.get(name)?.id)).map(([, l]) => sent(l)).find(Boolean)
    return m ? { root, size: m.img.size, path: this.have.get(root), picture: true } : null
  }

  async manifest (root) { return leavesOf(await fsp.readFile(this.have.get(root))) }

  /** Fetch a picture from whoever sent it. Asking twice joins the first request. */
  get (img, from) {
    if (this.have.has(img.root)) return Promise.resolve()
    if (!this.getting.has(img.root)) this.getting.set(img.root, this._get(img, from).finally(() => this.getting.delete(img.root)))
    return this.getting.get(img.root)
  }

  async _get ({ root, size, type, w, h }, from) {
    const peer = await this.net.reach(from)
    if (!peer) throw new Error('The person who sent that is offline')
    const leaves = await peer.request({ t: 'manifest', root }).catch(() => { throw new Error('That picture isn’t available any more') })
    const bad = () => new Error('That picture arrived damaged')
    if (leaves.byteLength !== chunkCount(size) * HASH || b4a.toString(rootOf(size, leaves), 'hex') !== root) throw bad()
    const data = Buffer.alloc(size); let next = 0
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (next < chunkCount(size)) {
        const i = next++
        const part = await peer.request({ t: 'get', root, i })
        if (part.byteLength !== chunkSize(size, i) || !verifyChunk(leaves, i, part)) throw bad()
        data.set(part, i * CHUNK)
      }
    }))
    const s = sniff(data)
    if (!s || s.type !== type || s.w !== w || s.h !== h) throw bad()
    await this._keep(root, type, data)
  }
}
