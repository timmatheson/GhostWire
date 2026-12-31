import { EventEmitter } from 'node:events'
import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import Hyperswarm from 'hyperswarm'
import Protomux from 'protomux'
import c from 'compact-encoding'
import b4a from 'b4a'
import hcrypto from 'hypercore-crypto'
import { CHUNK, blake, chunkCount, chunkSize, readFull } from './hash.js'
import { publicView } from './library.js'
import { cleanPicture } from './pictures.js'
import { TokenBucket, RateLimiter, Speed, isHex, cleanText, kindOf, extOf } from './util.js'

const PROTOCOL = 'ghostwire/1'
const LOBBY = '#lobby'
const MAX_JSON = 512 * 1024
const SEARCH_TTL = 2
const PAGE = 400
const MAX_PENDING_UPLOADS = 64
const MAX_PARTY = 8192
const MAX_EXTRAS = 1024
const NO_PICTURES = '[sent a picture. Update Ghostwire to see it]'

const topicFor = (name, secret = '') => name === LOBBY
  ? blake(b4a.from('ghostwire:v1:lobby'))
  : blake(b4a.from('ghostwire:v1:room\n' + name + '\n' + secret))
// Peers compare room ids, not topics or names, so a room's name or key is never sent to strangers.
const roomIdOf = topic => b4a.toString(blake(b4a.from('room-id'), topic), 'hex')

const blobEncoding = {
  preencode (s, m) { c.uint.preencode(s, m.req); c.uint.preencode(s, m.index); c.buffer.preencode(s, m.data) },
  encode (s, m) { c.uint.encode(s, m.req); c.uint.encode(s, m.index); c.buffer.encode(s, m.data) },
  decode (s) { return { req: c.uint.decode(s), index: c.uint.decode(s), data: c.buffer.decode(s) } }
}

/** One live encrypted connection to another Ghostwire user. */
class Peer extends EventEmitter {
  constructor (net, conn) {
    super()
    this.setMaxListeners(0)
    this.net = net
    this.conn = conn
    this.id = b4a.toString(conn.remotePublicKey, 'hex')
    this.profile = null
    this.rooms = new Set()
    this.since = Date.now()
    this.req = 0
    this.pending = new Map()
    this.uploads = []
    this.serving = false
    this.down = new Speed()
    this.up = new Speed()
    this.buckets = { search: new TokenBucket(4, 16), chat: new TokenBucket(2, 10), misc: new TokenBucket(20, 60), relay: new TokenBucket(60, 200) }
    this.closed = false

    this.channel = Protomux.from(conn).createChannel({ protocol: PROTOCOL, onclose: () => this._onclose() })
    if (!this.channel) { conn.destroy(); return }
    this.ctl = this.channel.addMessage({ encoding: c.buffer, onmessage: m => this._onctl(m) })
    this.blob = this.channel.addMessage({ encoding: blobEncoding, onmessage: m => this._onblob(m) })
    this.channel.open()
    conn.on('error', () => {})
    conn.on('close', () => this._onclose())
  }

  send (msg) {
    if (this.closed) return false
    return this.ctl.send(b4a.from(JSON.stringify(msg)))
  }

  /** Send a request and wait for the matching reply. */
  request (msg, timeout = 30000) {
    if (this.closed) return Promise.reject(new Error('peer disconnected'))
    const req = ++this.req
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(req); reject(new Error('peer timed out')) }, timeout)
      timer.unref?.()
      this.pending.set(req, { resolve, reject, timer, type: msg.t, index: msg.i || 0 })
      this.send({ ...msg, req })
    })
  }

  _settle (req, err, value) {
    const p = this.pending.get(req)
    if (!p) return
    this.pending.delete(req)
    clearTimeout(p.timer)
    if (err) p.reject(err); else p.resolve(value)
  }

  _onctl (buf) {
    if (!buf || buf.byteLength > MAX_JSON) return this.conn.destroy()
    let m
    try { m = JSON.parse(b4a.toString(buf)) } catch { return this.conn.destroy() }
    if (!m || typeof m !== 'object') return
    this.net._onmessage(this, m).catch(() => {})
  }

  _onblob (m) {
    const p = this.pending.get(m.req)
    if (!p || m.index !== p.index) return
    this.down.add(m.data.byteLength)
    this.net.count('down', m.data.byteLength)
    this._settle(m.req, null, m.data)
  }

  _onclose () {
    if (this.closed) return
    this.closed = true
    this.uploads.length = 0
    for (const req of [...this.pending.keys()]) this._settle(req, new Error('peer disconnected'))
    this.emit('close')
    this.net._drop(this)
  }
}

export class Network extends EventEmitter {
  /**
   * @param library  the Library whose shared files are offered
   * @param keyPair  ed25519 identity
   * @param profile  () => ({ handle, status })
   */
  constructor ({ library, keyPair, profile, config, bootstrap, onBytes }) {
    super()
    this.setMaxListeners(0)
    this.library = library
    this.keyPair = keyPair
    this.id = b4a.toString(keyPair.publicKey, 'hex')
    this.profile = profile
    this.config = config // { blocked: [], friends: [], uploadLimit }
    this.count = onBytes || (() => {})
    this.peers = new Map()
    this.rooms = new Map() // name -> { name, secret, topic, id, discovery }
    this.seen = new Map() // message/query id -> time
    this.routes = new Map() // query id -> { peer, left }
    this.mine = new Set() // query ids we started
    this.plain = new Set() // messages that reached us without their extras
    this.pictures = null // chat pictures, which are offered only to the people they were sent to
    this.uploadLimiter = new RateLimiter(config.uploadLimit || 0)
    this.handles = new Map() // open file cache: root -> { fh, timer }
    this.bootstrap = bootstrap
    this.swarm = null
    this.sweep = setInterval(() => this._sweep(), 60000)
    this.sweep.unref?.()
  }

  async start () {
    this.swarm = new Hyperswarm({
      keyPair: this.keyPair,
      bootstrap: this.bootstrap,
      maxPeers: 96,
      firewall: key => this.config.blocked.some(b => b.key === b4a.toString(key, 'hex'))
    })
    this.swarm.on('connection', conn => {
      const peer = new Peer(this, conn)
      if (!peer.channel) return
      this.peers.get(peer.id)?.conn.destroy()
      this.peers.set(peer.id, peer)
      peer.send(this._hello())
      this.emit('peers')
    })
    this.joinRoom(LOBBY)
    for (const f of this.config.friends) this.swarm.joinPeer(b4a.from(f.key, 'hex'))
    this._refresh(0)
  }

  /**
   * Hyperswarm only repeats lookups every ~10 minutes, so two people who come online
   * at the same moment can miss each other. Look again soon after start, then steadily.
   */
  _refresh (step) {
    const delay = [1500, 4000, 10000, 30000][step] || 120000
    clearTimeout(this.refresher)
    this.refresher = setTimeout(() => {
      for (const r of this.rooms.values()) r.discovery.refresh({ server: true, client: true }).catch(() => {})
      this._refresh(step + 1)
    }, delay)
    this.refresher.unref?.()
  }

  get online () { return !!this.swarm?.dht?.bootstrapped }

  _hello () {
    const { files, bytes } = this.library.totals()
    return { t: 'hello', v: 1, ...this.profile(), files, bytes, rooms: [...this.rooms.values()].map(r => r.id) }
  }

  announce () {
    const h = this._hello()
    for (const p of this.peers.values()) p.send(h)
  }

  _drop (peer) {
    if (this.peers.get(peer.id) === peer) this.peers.delete(peer.id)
    this.emit('peers')
  }

  _sweep () {
    const old = Date.now() - 10 * 60000
    for (const [k, t] of this.seen) if (t < old) { this.seen.delete(k); this.routes.delete(k); this.mine.delete(k); this.plain.delete(k) }
  }

  _fresh (id) {
    if (this.seen.has(id)) return false
    if (this.seen.size > 50000) this._sweep()
    if (this.seen.size > 50000) return false
    this.seen.set(id, Date.now())
    return true
  }

  // ---- incoming -----------------------------------------------------------

  async _onmessage (peer, m) {
    switch (m.t) {
      case 'hello': {
        if (!peer.buckets.misc.take()) return
        const first = !peer.profile
        peer.profile = {
          handle: cleanText(m.handle, 24).trim() || 'anon',
          status: cleanText(m.status, 120),
          files: Math.max(0, m.files | 0),
          bytes: Number.isFinite(m.bytes) ? Math.max(0, m.bytes) : 0
        }
        peer.rooms = new Set((Array.isArray(m.rooms) ? m.rooms : []).filter(r => isHex(r)).slice(0, 64))
        this.emit('peers')
        if (first) this.emit('peer-ready', peer)
        return
      }
      case 'q': return this._onquery(peer, m)
      case 'r': return this._onresults(peer, m)
      case 'msg': return this._onroom(peer, m)
      case 'party': return this._onparty(peer, m)
      case 'sync':
        if (peer.buckets.misc.take()) this.emit('sync', peer, m)
        return
      case 'dm': {
        if (!peer.buckets.chat.take()) return
        const x = cleanExtras(m.x)
        const text = x.img && m.x.bare === true ? '' : cleanText(m.text, 2000).trim()
        if (text || x.img) this.emit('dm', { id: isHex(m.id, 16) ? m.id : newId(), with: peer.id, from: peer.id, handle: peer.profile?.handle || 'anon', text, ts: Date.now(), ...x })
        return
      }
      case 'browse': {
        if (!Number.isSafeInteger(m.req) || !peer.buckets.misc.take()) return
        const list = this.library.sharedList()
        const at = Math.max(0, m.at | 0)
        peer.send({ t: 'ok', req: m.req, v: { total: list.length, items: list.slice(at, at + PAGE).map(publicView) } })
        return
      }
      case 'have':
        if (!Number.isSafeInteger(m.req) || !peer.buckets.relay.take()) return
        peer.send({ t: 'ok', req: m.req, v: !!(isHex(m.root) && this.library.shared(m.root)) })
        return
      case 'manifest':
      case 'get':
        if (!Number.isSafeInteger(m.req) || !isHex(m.root)) return
        if (peer.uploads.length >= MAX_PENDING_UPLOADS) return peer.send({ t: 'no', req: m.req, why: 'busy' })
        peer.uploads.push(m)
        return this._serve(peer)
      case 'ok': {
        const type = peer.pending.get(m.req)?.type
        // Only JSON replies are valid here; file data must arrive as verified blobs.
        if (type && type !== 'get' && type !== 'manifest') peer._settle(m.req, null, m.v)
        return
      }
      case 'no': peer._settle(m.req, new Error(cleanText(m.why, 80) || 'refused'))
    }
  }

  // ---- search: flood with a hop limit, results retrace the path --------------

  search (text, kind = 'any') {
    const id = crypto.randomBytes(16).toString('hex')
    this._fresh(id)
    this.mine.add(id)
    const q = { t: 'q', id, text: cleanText(text, 200), kind, ttl: SEARCH_TTL }
    for (const p of this.peers.values()) p.send(q)
    return { id, asked: this.peers.size }
  }

  _onquery (peer, m) {
    if (!isHex(m.id, 16) || typeof m.text !== 'string' || !peer.buckets.search.take() || !this._fresh(m.id)) return
    const text = m.text.slice(0, 200)
    const kind = typeof m.kind === 'string' ? m.kind : 'any'
    const hits = this.library.search(text, { kind, limit: 100 })
    if (hits.length) {
      peer.send({ t: 'r', id: m.id, hits: hits.map(e => ({ ...publicView(e), owner: this.id, handle: this.profile().handle })) })
    }
    const ttl = Math.min(SEARCH_TTL, m.ttl | 0) - 1
    if (ttl > 0) {
      this.routes.set(m.id, { peer, left: 400 })
      for (const p of this.peers.values()) if (p !== peer) p.send({ t: 'q', id: m.id, text, kind, ttl })
    }
  }

  _onresults (peer, m) {
    if (!isHex(m.id, 16) || !Array.isArray(m.hits) || !peer.buckets.relay.take()) return
    const hits = m.hits.slice(0, 100).map(h => cleanHit(h, peer)).filter(h => h && h.owner !== this.id)
    if (!hits.length) return
    if (this.mine.has(m.id)) return this.emit('results', { id: m.id, hits })
    const route = this.routes.get(m.id)
    if (!route || route.left <= 0 || route.peer === peer) return
    route.left -= hits.length
    route.peer.send({ t: 'r', id: m.id, hits })
  }

  // ---- rooms: signed messages gossiped between members ------------------------

  joinRoom (name, secret = '') {
    if (this.rooms.has(name)) return this.rooms.get(name)
    const topic = topicFor(name, secret)
    const room = { name, secret, topic, id: roomIdOf(topic), discovery: this.swarm.join(topic, { server: true, client: true }) }
    this.rooms.set(name, room)
    this._refresh(0)
    this.announce()
    return room
  }

  leaveRoom (name) {
    const room = this.rooms.get(name)
    if (!room || name === LOBBY) return
    this.rooms.delete(name)
    this.swarm.leave(room.topic).catch(() => {})
    this.announce()
  }

  /**
   * Replies and pictures travel beside the message with a signature of their own, so people on
   * versions that only know plain text still see, check and pass along the text.
   */
  say (name, text, extras = {}) {
    const room = this.rooms.get(name)
    text = cleanText(text, 2000).trim()
    const x = cleanExtras(extras)
    if (!room || (!text && !x.img)) return null
    const m = { t: 'msg', room: room.id, from: this.id, handle: this.profile().handle, ts: Date.now(), text: text || NO_PICTURES }
    const digest = msgDigest(m)
    m.sig = b4a.toString(hcrypto.sign(digest, this.keyPair.secretKey), 'hex')
    if (Object.keys(x).length) {
      m.x = JSON.stringify(text ? x : { ...x, bare: true })
      m.xsig = b4a.toString(hcrypto.sign(extrasDigest(digest, m.x), this.keyPair.secretKey), 'hex')
    }
    this._fresh(b4a.toString(digest, 'hex'))
    for (const p of this.peers.values()) if (p.rooms.has(room.id)) p.send(m)
    return { id: idOf(digest), room: name, from: this.id, handle: m.handle, ts: m.ts, text, ...x }
  }

  _onroom (peer, m) {
    if (!isHex(m.room) || !isHex(m.from) || !isHex(m.sig, 64) || typeof m.text !== 'string' || typeof m.handle !== 'string') return
    if (m.text.length > 2000 || m.handle.length > 24 || !Number.isSafeInteger(m.ts) || Math.abs(Date.now() - m.ts) > 10 * 60000) return
    if (!peer.buckets.relay.take()) return
    const room = [...this.rooms.values()].find(r => r.id === m.room)
    if (!room || this.config.blocked.some(b => b.key === m.from)) return
    const digest = msgDigest(m)
    const key = b4a.toString(digest, 'hex')
    const again = this.seen.has(key)
    if (again && !(m.x && this.plain.has(key))) return
    if (!hcrypto.verify(digest, b4a.from(m.sig, 'hex'), b4a.from(m.from, 'hex'))) return
    let extras = null
    if (typeof m.x === 'string' && m.x.length <= MAX_EXTRAS && isHex(m.xsig, 64) && hcrypto.verify(extrasDigest(digest, m.x), b4a.from(m.xsig, 'hex'), b4a.from(m.from, 'hex'))) {
      try { extras = JSON.parse(m.x) } catch {}
    }
    const x = cleanExtras(extras)
    if (again && !extras) return
    if (extras) this.plain.delete(key); else this.plain.add(key)
    if (!again) this._fresh(key)
    const text = x.img && extras.bare === true ? '' : cleanText(m.text, 2000).trim()
    // A copy relayed by an older version arrives stripped; when the whole one follows, it fills in the rest.
    if (text || x.img) this.emit(again ? 'room-extras' : 'room', { id: idOf(digest), room: room.name, from: m.from, handle: cleanText(m.handle, 24).trim() || 'anon', ts: m.ts, text, ...x })
    const out = { t: 'msg', room: m.room, from: m.from, handle: m.handle, ts: m.ts, text: m.text, sig: m.sig }
    if (extras) { out.x = m.x; out.xsig = m.xsig }
    for (const p of this.peers.values()) if (p !== peer && p.id !== m.from && p.rooms.has(m.room)) p.send(out)
  }

  /** Tell a room what a listening party is doing. Travels like a room message: signed, passed along once. */
  cast (name, body) {
    const room = this.rooms.get(name)
    if (!room) return
    const m = { t: 'party', room: room.id, from: this.id, body: JSON.stringify(body) }
    const digest = partyDigest(m)
    m.sig = b4a.toString(hcrypto.sign(digest, this.keyPair.secretKey), 'hex')
    for (const p of this.peers.values()) if (p.rooms.has(room.id)) p.send(m)
  }

  _onparty (peer, m) {
    if (!isHex(m.room) || !isHex(m.from) || !isHex(m.sig, 64) || typeof m.body !== 'string' || m.body.length > MAX_PARTY) return
    if (m.from === this.id || !peer.buckets.relay.take()) return
    const room = [...this.rooms.values()].find(r => r.id === m.room)
    if (!room || this.config.blocked.some(b => b.key === m.from)) return
    const digest = partyDigest(m); const key = b4a.toString(digest, 'hex')
    if (this.seen.has(key) || !hcrypto.verify(digest, b4a.from(m.sig, 'hex'), b4a.from(m.from, 'hex'))) return
    let body
    try { body = JSON.parse(m.body) } catch { return }
    if (!body || !Number.isSafeInteger(body.ts) || Math.abs(Date.now() - body.ts) > 10 * 60000 || !this._fresh(key)) return
    this.emit('party', { room: room.name, from: m.from, body })
    const out = { t: 'party', room: m.room, from: m.from, body: m.body, sig: m.sig }
    for (const p of this.peers.values()) if (p !== peer && p.id !== m.from && p.rooms.has(m.room)) p.send(out)
  }

  dm (id, text, extras = {}) {
    const peer = this.peers.get(id)
    text = cleanText(text, 2000).trim()
    const x = cleanExtras(extras)
    if (!peer) throw new Error('That user is offline')
    if (!text && !x.img) return null
    const mid = newId()
    peer.send({ t: 'dm', id: mid, text: text || NO_PICTURES, x: text ? x : { ...x, bare: true } })
    return { id: mid, with: id, from: this.id, handle: this.profile().handle, text, ts: Date.now(), ...x }
  }

  // ---- uploads ----------------------------------------------------------------

  /** One loop per peer; the shared limiter interleaves peers fairly. */
  async _serve (peer) {
    if (peer.serving) return
    peer.serving = true
    try {
      while (peer.uploads.length && !peer.closed) {
        const m = peer.uploads.shift()
        const entry = this.library.shared(m.root) || this.pictures?.offered(m.root, peer)
        if (!entry) { peer.send({ t: 'no', req: m.req, why: 'not shared' }); continue }
        let data, index = 0
        try {
          if (m.t === 'manifest') data = await (entry.picture ? this.pictures : this.library).manifest(m.root)
          else {
            index = m.i
            if (!Number.isSafeInteger(index) || index < 0 || index >= chunkCount(entry.size)) throw new Error('bad chunk')
            data = await this._readChunk(entry, index)
          }
        } catch { data = null }
        if (!data) { peer.send({ t: 'no', req: m.req, why: 'unavailable' }); continue }
        await this.uploadLimiter.wait(data.byteLength)
        if (peer.closed) return
        const flushed = peer.blob.send({ req: m.req, index, data })
        peer.up.add(data.byteLength)
        this.count('up', data.byteLength)
        if (!entry.picture) this.emit('upload', { peer: peer.id, root: m.root, name: entry.name, bytes: data.byteLength })
        if (!flushed) await new Promise(resolve => {
          const done = () => { peer.conn.off('drain', done); peer.off('close', done); resolve() }
          peer.conn.once('drain', done)
          peer.once('close', done)
        })
      }
    } finally { peer.serving = false }
  }

  async _readChunk (entry, index) {
    let h = this.handles.get(entry.root)
    if (!h) {
      h = { opening: fsp.open(entry.path, 'r'), users: 0 }
      this.handles.set(entry.root, h)
      h.opening.catch(() => this.handles.delete(entry.root))
    }
    clearTimeout(h.timer)
    h.users++
    try {
      const fh = await h.opening
      const want = chunkSize(entry.size, index)
      const buf = b4a.allocUnsafeSlow(want)
      return (await readFull(fh, buf, want, index * CHUNK)) === want ? buf : null
    } finally {
      if (--h.users === 0) {
        h.timer = setTimeout(() => { this.handles.delete(entry.root); h.opening.then(fh => fh.close()).catch(() => {}) }, 10000)
      }
    }
  }

  // ---- outgoing requests --------------------------------------------------------

  /** Get a live peer by id, dialing it through the DHT if needed. */
  async reach (id, timeout = 20000) {
    const live = this.peers.get(id)
    if (live) return live
    if (!this.swarm || !isHex(id)) return null
    const key = b4a.from(id, 'hex')
    this.swarm.joinPeer(key)
    const friend = this.config.friends.some(f => f.key === id)
    return new Promise(resolve => {
      const done = peer => {
        clearTimeout(timer)
        this.off('peers', check)
        // Stop redialing people who are not friends; an open connection stays open.
        if (!friend) this.swarm.leavePeer(key)
        resolve(peer)
      }
      const check = () => { const p = this.peers.get(id); if (p) done(p) }
      const timer = setTimeout(() => done(null), timeout)
      timer.unref?.()
      this.on('peers', check)
    })
  }

  async browse (id) {
    const peer = await this.reach(id)
    if (!peer) throw new Error('Could not reach that user')
    const items = []
    let total = Infinity
    while (items.length < Math.min(total, 50000)) {
      const page = await peer.request({ t: 'browse', at: items.length })
      if (!page || !Array.isArray(page.items) || !page.items.length) break
      total = page.total | 0
      items.push(...page.items.slice(0, PAGE).map(h => cleanHit(h, peer)).filter(Boolean))
      if (page.items.length < PAGE) break
    }
    return { id, handle: peer.profile?.handle || 'anon', items }
  }

  addFriend (id) { this.swarm?.joinPeer(b4a.from(id, 'hex')) }
  removeFriend (id) { this.swarm?.leavePeer(b4a.from(id, 'hex')) }
  block (id) { this.peers.get(id)?.conn.destroy() }

  list () {
    return [...this.peers.values()].filter(p => p.profile).map(p => ({
      id: p.id, ...p.profile, since: p.since, down: p.down.get(), up: p.up.get(),
      rooms: [...this.rooms.values()].filter(r => p.rooms.has(r.id)).map(r => r.name)
    }))
  }

  async stop () {
    clearInterval(this.sweep)
    clearTimeout(this.refresher)
    for (const h of this.handles.values()) { clearTimeout(h.timer); h.opening.then(fh => fh.close()).catch(() => {}) }
    this.handles.clear()
    await this.swarm?.destroy()
  }
}

function msgDigest (m) {
  return blake(b4a.from(JSON.stringify(['ghostwire-msg', m.room, m.from, m.handle, m.ts, m.text])))
}

const extrasDigest = (digest, x) => blake(b4a.from('ghostwire-msg-extras'), digest, b4a.from(x))
// Part of a room message's own hash, so everyone in the room knows it by the same id and nobody can reuse one.
const idOf = digest => b4a.toString(digest, 'hex').slice(0, 32)
const newId = () => crypto.randomBytes(16).toString('hex')

/** What a message can carry besides text: the id of the message it answers, a picture, and who it mentions. */
function cleanExtras (x) {
  const out = {}
  if (isHex(x?.re, 16)) out.re = x.re
  const img = cleanPicture(x?.img)
  if (img) out.img = img
  const at = (Array.isArray(x?.at) ? x.at : []).slice(0, 5).filter(p => isHex(p?.id)).map(p => ({ id: p.id, name: cleanText(p.name, 24).trim() })).filter(p => p.name)
  if (at.length) out.at = at
  return out
}

const partyDigest = m => blake(b4a.from(JSON.stringify(['ghostwire-party', m.room, m.from, m.body])))

/** Validate a file record that came from another machine. */
export function cleanHit (h, peer) {
  if (!h || !isHex(h.root) || typeof h.name !== 'string' || !Number.isSafeInteger(h.size) || h.size <= 0) return null
  const name = cleanText(h.name, 255)
  const num = v => Number.isFinite(v) && v > 0 ? Math.round(v) : undefined
  const str = v => typeof v === 'string' && v ? cleanText(v, 200) : undefined
  const m = h.meta && typeof h.meta === 'object' ? h.meta : null
  return {
    root: h.root,
    name,
    dir: cleanText(h.dir, 500),
    size: h.size,
    // Derived locally so a peer can't label an .exe as audio.
    kind: kindOf(name),
    ext: extOf(name),
    meta: m ? { artist: str(m.artist), title: str(m.title), album: str(m.album), track: num(m.track), year: num(m.year), secs: num(m.secs), kbps: num(m.kbps), lossless: m.lossless === true || undefined } : undefined,
    owner: isHex(h.owner) ? h.owner : peer.id,
    handle: typeof h.handle === 'string' ? cleanText(h.handle, 24) : peer.profile?.handle
  }
}
