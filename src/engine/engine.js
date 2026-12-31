import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import hcrypto from 'hypercore-crypto'
import { parseFile } from 'music-metadata'
import { JsonStore, isHex, cleanText, shareProblem, safeName } from './util.js'
import { Library } from './library.js'
import { Network } from './p2p.js'
import { Transfers } from './transfers.js'
import { Party } from './party.js'
import { Pictures } from './pictures.js'
import { Streams } from './streams.js'
import { Shelf } from './shelf.js'
import { Lyrics } from './lyrics.js'
import { Torrents } from './torrents.js'
import { searchArchive } from './archive.js'
import { Torznab, parseSource } from './torznab.js'
import { SoundCloud } from './soundcloud.js'

const LOBBY = '#lobby'
const SETTINGS = ['skin', 'sound', 'volume', 'crt', 'motion', 'player', 'closeToTray', 'magnets', 'notify', 'seedAfter', 'quotes', 'updates', 'lyricsOnline']

/** Everything behind the UI. Runs in its own process and never touches the DOM or Electron. */
export class Engine extends EventEmitter {
  constructor ({ dir, defaultDownloads, bootstrap, torrentOpts, soundcloud, lyrics }) {
    super()
    fs.mkdirSync(dir, { recursive: true })
    this.dir = dir
    this.bootstrap = bootstrap
    this.torrentOpts = torrentOpts
    this.store = new JsonStore(path.join(dir, 'config.json'), {
      handle: '', status: '', onboarded: false, downloadDir: defaultDownloads, shareDownloads: true,
      folders: [], friends: [], blocked: [], rooms: [], limits: { down: 0, up: 0 },
      sources: [], soundcloud: {}, hidden: [], seedAfter: true, quotes: true, look: 1,
      skin: 'holo', sound: true, volume: 0.5, crt: true, motion: true, player: {}, closeToTray: false, magnets: false, notify: true, updates: true, lyricsOnline: false,
      stats: { up: 0, down: 0 }
    })
    this.config = this.store.data
    // 1.1 brought a new look. Move people off the old default once; skins they picked stay.
    if (this.config.look < 2) { if (this.config.skin === 'blackice') this.config.skin = 'holo'; this.config.look = 2; this.store.save() }
    this.torznab = new Torznab()
    this.soundcloud = new SoundCloud(this.config.soundcloud, () => this.store.save(), soundcloud)
    this.keyPair = loadIdentity(path.join(dir, 'identity.key'))
    this.id = this.keyPair.publicKey.toString('hex')
    this.session = { up: 0, down: 0 }
    this.logs = new JsonStore(path.join(dir, 'chat.json'), { rooms: {}, dms: {} })
    this.pictures = new Pictures({ dir, logs: this.logs.data, onHave: root => this.emit('push', 'picture', root) })
    this.hidden = new Set(this.config.hidden)
    this.shelf = new Shelf({ dir, onChange: () => this.emit('push', 'shelf', this.shelf.view()) })
    this.lyrics = new Lyrics({ dir, ...lyrics })
    this.library = new Library({ dir, getFolders: () => [{ path: this.config.downloadDir, shared: this.config.shareDownloads }, ...this.config.folders], getHidden: () => this.hidden })
    this.library.on('change', () => { this.emit('push', 'library', this.libraryInfo()); this.net?.announce() })
    this.library.on('scan', s => this.emit('push', 'scan', { ...s }))
    this.running = false
  }

  /** Networking only starts after onboarding, so nothing goes online before the user agrees. */
  async start () {
    if (this.running || !this.config.onboarded) return
    this.running = true
    // The folder may be on a drive that isn't plugged in; everything else should still work.
    await fsp.mkdir(this.config.downloadDir, { recursive: true }).catch(err => this.emit('push', 'notice', { level: 'warn', text: `Can't use your download folder: ${err.message}` }))
    const onBytes = (dir, n) => { this.session[dir] += n; this.config.stats[dir] += n; this.store.save(5000) }
    this.netConfig = { blocked: this.config.blocked, friends: this.config.friends, uploadLimit: this.config.limits.up }
    this.net = new Network({ library: this.library, keyPair: this.keyPair, config: this.netConfig, bootstrap: this.bootstrap, onBytes, profile: () => ({ handle: this.config.handle, status: this.config.status }) })
    this.net.pictures = this.pictures; this.pictures.net = this.net
    this.transfers = new Transfers({ dir: this.dir, network: this.net, downloadDir: () => this.config.downloadDir, downloadLimit: this.config.limits.down })
    this.torrents = new Torrents({ dir: this.dir, downloadDir: () => this.config.downloadDir, limits: this.config.limits, seedAfter: () => this.config.seedAfter, onBytes, clientOpts: this.torrentOpts })

    this.party = new Party({ dir: this.dir, network: this.net, library: this.library, limiter: this.transfers.limiter })
    this.party.on('change', () => this._soon('party', () => this.party.view()))

    this.streams = new Streams({ dir: this.dir, network: this.net, library: this.library, limiter: this.transfers.limiter })
    this.streams.on('change', () => this._soon('streams', () => this.streams.view()))
    this.streams.on('bad-source', b => this.emit('push', 'notice', { level: 'warn', text: `Dropped a source sending bad data for ${b.name}` }))

    this.net.on('results', r => this.emit('push', 'results', r))
    this.net.on('peers', () => this._soon('peers', () => this.net.list()))
    this.net.on('room', m => { this._log('rooms', m.room, m); this._autoPicture(m) })
    this.net.on('dm', m => { this._log('dms', m.with, m); this._autoPicture(m) })
    this.net.on('room-extras', m => {
      const old = this.logs.data.rooms[m.room]?.find(x => x.id === m.id)
      if (!old) return
      Object.assign(old, m)
      this.logs.save(1500)
      this.emit('push', 'edit', m)
      this._autoPicture(m)
    })
    this.net.on('upload', u => this.emit('push', 'upload', u))
    this.transfers.on('change', () => this._soon('transfers', () => this.transfers.list()))
    this.transfers.on('done', t => { this.library.rescan(); this.emit('push', 'done', { name: t.name, source: 'peer' }) })
    this.transfers.on('bad-source', b => this.emit('push', 'notice', { level: 'warn', text: `Dropped a source sending bad data for ${b.name}` }))
    this.torrents.on('change', () => this._soon('torrents', () => this.torrents.list()))
    this.torrents.on('done', t => { this.library.rescan(); this.emit('push', 'done', { name: t.name, source: 'torrent' }) })
    this.torrents.on('fault', text => this.emit('push', 'notice', { level: 'warn', text }))

    await this.net.start()
    for (const r of this.config.rooms) this.net.joinRoom(r.name, r.secret)
    await this.torrents.start()
    this.library.rescan()
    this.rescanTimer = setInterval(() => this.library.rescan(), 10 * 60000)
    this.ticker = setInterval(() => {
      this.emit('push', 'tick', this.tick())
    }, 1000)
  }

  tick () {
    const torrents = this.torrents.list()
    const peers = this.net.list()
    const transfers = this.transfers.list()
    const sum = (a, k) => a.reduce((n, x) => n + (x[k] || 0), 0)
    return {
      online: this.net.online, peers, transfers, torrents,
      down: sum(peers, 'down') + sum(torrents, 'down'), up: sum(peers, 'up') + sum(torrents, 'up'),
      swarm: sum(torrents, 'peers'), session: this.session, stats: this.config.stats
    }
  }

  /** Coalesce bursts of changes into one update. */
  _soon (name, get) {
    this._pending ??= new Map()
    if (this._pending.has(name)) return
    this._pending.set(name, setTimeout(() => { this._pending.delete(name); if (this.running) this.emit('push', name, get()) }, 120))
  }

  _log (kind, key, m) {
    const box = this.logs.data[kind]
    const list = Object.hasOwn(box, key) ? box[key] : (box[key] = [])
    list.push(m)
    if (list.length > 300) list.splice(0, list.length - 300)
    this.logs.save(1500)
    this.emit('push', kind === 'rooms' ? 'room' : 'dm', m)
  }

  /** Pictures load by themselves from friends and in rooms with a key. Elsewhere, strangers choose what you'd see, so you choose first. */
  _autoPicture (m) {
    if (!m.img) return
    if (this.config.friends.some(f => f.key === m.from) || this.config.rooms.some(r => r.name === m.room && r.secret)) this.pictures.get(m.img, m.from).catch(() => {})
  }

  /** Save the picture before the message goes out, so it is there when people ask for it. */
  async _extras ({ re, at, picture }) { return { re, at, img: picture ? await this.pictures.add(picture) : undefined } }

  libraryInfo () {
    return {
      totals: this.library.totals(),
      items: [...this.library.entries.values()].map(e => ({ root: e.root, name: e.name, dir: e.dir, size: e.size, kind: e.kind, ext: e.ext, meta: e.meta, shared: e.shared, folderShared: e.folderShared, added: e.added }))
    }
  }

  publicConfig () {
    // API keys stay in the engine; the interface only learns that they are set.
    const { stats, soundcloud, sources, hidden, ...rest } = this.config
    return structuredClone({ ...rest, soundcloud: this.soundcloud.ready, sources: sources.map(({ key, ...s }) => s) })
  }

  _saveConfig () {
    this.store.save()
    this.emit('push', 'config', this.publicConfig())
  }

  /** Methods the UI may call. */
  api = {
    boot: () => ({ id: this.id, config: this.publicConfig(), library: this.libraryInfo(), scan: this.library.scan, chat: this.logs.data, pictures: [...this.pictures.have.keys()], party: this.party?.view() || null, shelf: this.shelf.view(), tick: this.torrents ? this.tick() : null }),

    onboard: async ({ handle, folders = [], shareDownloads }) => {
      this.config.handle = cleanText(handle, 24).trim() || 'ghost' + crypto.randomInt(1000, 9999)
      this.config.shareDownloads = !!shareDownloads
      for (const f of folders) this._addFolder(f, true)
      this.config.onboarded = true
      await this.store.flush()
      this._saveConfig()
      await this.start()
    },
    setProfile: ({ handle, status }) => {
      if (handle !== undefined) this.config.handle = cleanText(handle, 24).trim() || this.config.handle
      if (status !== undefined) this.config.status = cleanText(status, 120)
      this._saveConfig()
      this.net?.announce()
    },
    set: patch => {
      for (const k of SETTINGS) if (Object.hasOwn(patch, k)) this.config[k] = patch[k]
      this._saveConfig()
    },
    setLimits: ({ down, up }) => {
      const n = v => Math.max(0, Math.floor(Number(v) || 0))
      this.config.limits = { down: n(down), up: n(up) }
      if (this.net) { this.net.uploadLimiter.rate = this.config.limits.up; this.transfers.limiter.rate = this.config.limits.down; this.torrents.setLimits(this.config.limits) }
      this._saveConfig()
    },
    setDownloadDir: async dir => {
      if (this.config.shareDownloads) { const bad = shareProblem(dir); if (bad) throw new Error(bad) }
      await fsp.mkdir(dir, { recursive: true })
      this.config.downloadDir = dir
      this._saveConfig()
      this.library.rescan()
    },
    setShareDownloads: on => {
      if (on) { const bad = shareProblem(this.config.downloadDir); if (bad) throw new Error(bad) }
      this.config.shareDownloads = !!on
      this._saveConfig()
      this.library.rescan()
    },
    addFolder: ({ path: p, shared = true }) => { this._addFolder(p, shared); this._saveConfig(); this.library.rescan() },
    checkFolder: p => shareProblem(p),
    removeFolder: p => { this.config.folders = this.config.folders.filter(f => f.path !== p); this._saveConfig(); this.library.rescan() },
    rescan: () => { this.library.rescan() },

    search: ({ text, kind }) => this._net().search(text, kind),
    archive: ({ text, kind, page }) => searchArchive(text, { kind, page }),
    addSource: async input => {
      const s = parseSource(input)
      if (this.config.sources.some(x => x.url === s.url)) throw new Error('You already have that source')
      if (this.config.sources.length >= 30) throw new Error('That is a lot of sources. Remove one first.')
      await this.torznab.test(s)
      this.config.sources.push(s)
      this._saveConfig()
    },
    toggleSource: ({ id, on }) => { const s = this.config.sources.find(x => x.id === id); if (s) { s.on = !!on; this._saveConfig() } },
    removeSource: id => { this.config.sources = this.config.sources.filter(s => s.id !== id); this._saveConfig() },
    torrentSearch: ({ id, text, kind }) => {
      const s = this.config.sources.find(x => x.id === id)
      if (!s) throw new Error('That source was removed')
      return this.torznab.search(s, { text, kind })
    },
    grab: async id => { this._net(); const { link, name } = this.torznab.link(id); return this.torrents.add(link, { name }) },
    connectSoundCloud: async keys => { await this.soundcloud.connect(keys); this._saveConfig() },
    disconnectSoundCloud: () => { this.soundcloud.disconnect(); this._saveConfig() },
    soundcloud: ({ text }) => this.soundcloud.search(text),
    /** Keep single files private, even inside a shared folder. */
    shareFiles: ({ roots, shared }) => {
      const set = this.hidden
      for (const r of [].concat(roots)) if (isHex(r)) shared ? set.delete(r) : set.add(r)
      this.config.hidden = [...set]
      this.store.save()
      this.library.applyHidden()
    },
    browse: id => this._net().browse(id),

    like: ({ roots, on }) => this.shelf.like(roots, !!on),
    newPlaylist: ({ name, roots }) => this.shelf.create(name, roots),
    renamePlaylist: ({ id, name }) => this.shelf.rename(id, name),
    deletePlaylist: id => this.shelf.remove(id),
    addToPlaylist: ({ id, roots }) => this.shelf.add(id, roots),
    dropFromPlaylist: ({ id, roots }) => this.shelf.drop(id, roots),
    moveInPlaylist: ({ id, root, to }) => this.shelf.move(id, root, to),
    /** Looking online tells lrclib.net what you're playing, so it waits for a click or the setting. */
    lyrics: ({ ref, root, artist, title, album, secs, online }) => this.lyrics.get({ file: this.internal.media(String(ref)), root, artist, title, album, secs }, !!online || this.config.lyricsOnline === true),

    stream: file => { this._net(); return this.streams.open(file) },
    streamFocus: root => this.streams?.focus(root),

    download: files => { this._net(); for (const f of [].concat(files).slice(0, 5000)) this.transfers.add(f) },
    openLink: link => {
      const f = parseLink(link)
      if (!f) throw new Error('That is not a valid ghostwire link')
      this._net()
      return this.transfers.add(f)
    },
    transfer: ({ id, act }) => { this._net(); if (['pause', 'resume', 'remove'].includes(act)) return this.transfers[act](id) },
    clearDone: () => this._net() && this.transfers.clearDone(),

    addTorrent: source => { this._net(); return this.torrents.add(source) },
    createTorrent: source => { this._net(); return this.torrents.create(source) },
    torrent: ({ hash, act }) => { this._net(); if (['pause', 'resume', 'remove'].includes(act)) return this.torrents[act](hash) },
    torrentDetail: hash => this._net() && this.torrents.detail(hash),
    torrentFiles: ({ hash, skip }) => { this._net(); return this.torrents.selectFiles(hash, skip) },

    say: async ({ room, text, ...more }) => { const m = this._net().say(room, text, await this._extras(more)); if (m) this._log('rooms', room, m) },
    dm: async ({ id, text, ...more }) => { const m = this._net().dm(id, text, await this._extras(more)); if (m) this._log('dms', id, m) },
    /** Only pictures from messages we have can be fetched, and only from whoever sent them. */
    picture: ({ channel, id }) => {
      this._net()
      const box = this.logs.data[String(channel).startsWith('#') ? 'rooms' : 'dms']
      const m = Object.hasOwn(box, channel) && box[channel].find(x => x.id === id)
      if (!m?.img) throw new Error('That picture isn’t available any more')
      return this.pictures.get(m.img, m.from)
    },
    joinRoom: ({ name, secret = '' }) => {
      name = '#' + safeName(cleanText(name, 32).toLowerCase().replace(/^#+/, '').replace(/\s+/g, '-'), 'room')
      if (name === LOBBY || this.config.rooms.some(r => r.name === name)) return name
      if (this.config.rooms.length >= 40) throw new Error('You are in too many rooms')
      const r = { name, secret: String(secret).slice(0, 128) }
      this.config.rooms.push(r)
      this._net().joinRoom(r.name, r.secret)
      this._saveConfig()
      return name
    },
    partyHost: room => this._net() && this.party.host(room),
    partyCast: deck => this._net() && this.party.cast(deck),
    partyEnd: () => this._net() && this.party.end(),
    tuneIn: id => this._net() && this.party.tune(id),
    tuneOut: () => this._net() && this.party.leave(),
    leaveRoom: name => { this.party?.leftRoom(name); this.config.rooms = this.config.rooms.filter(r => r.name !== name); this._net().leaveRoom(name); this._saveConfig() },

    friend: ({ id, handle }) => {
      if (!isHex(id) || id === this.id) throw new Error('That is not a valid Ghostwire ID')
      if (!this.config.friends.some(f => f.key === id)) { this.config.friends.push({ key: id, handle: cleanText(handle, 24) || id.slice(0, 8) }); this.net?.addFriend(id) }
      this._saveConfig()
    },
    unfriend: id => { drop(this.config.friends, id); this.net?.removeFriend(id); this._saveConfig() },
    block: ({ id, handle }) => {
      if (!isHex(id)) return
      drop(this.config.friends, id)
      if (!this.config.blocked.some(f => f.key === id)) this.config.blocked.push({ key: id, handle: cleanText(handle, 24) })
      this.net?.removeFriend(id)
      this.net?.block(id)
      this.party?.drop(id)
      this._saveConfig()
    },
    unblock: id => { drop(this.config.blocked, id); this._saveConfig() }
  }

  /** Methods only the main process may call; these return real file paths. */
  internal = {
    media: ref => {
      const [type, a, b] = ref.split('/')
      if (type === 'f' && isHex(a)) return this.library.byRoot.get(a)?.path || null
      if (type === 'p' && isHex(a)) return this.party?.media(a) || null
      if (type === 's' && isHex(a)) return this.streams?.media(a) || null
      if (type === 'd') return this.transfers?.items.find(t => t.id === a && t.state === 'done')?.path || null
      if (type === 't' && isHex(a, 20)) return this.torrents?.filePath(a, Number(b)) || null
      return null
    },
    /** What to play: a finished file's { path }, or the { size, name } of one that is still arriving. */
    source: ref => {
      const file = this.internal.media(ref)
      if (file) return { path: file }
      const [type, a, b] = ref.split('/')
      const t = type === 't' && isHex(a, 20) ? this.torrents?.arriving(a, Number(b)) : this._arriving(type, a)?.t
      return t ? { size: t.size, name: t.name } : null
    },
    /** The next bytes of a file that is still arriving. Waits until they are here and checked. */
    piece: ({ ref, start, end }) => {
      const [type, a, b] = ref.split('/')
      if (type === 't') return this.torrents.read(a, Number(b), start, end)
      const x = this._arriving(type, a)
      if (!x) throw new Error('That file is not arriving any more')
      return x.from.read(x.t.id, start, end)
    },
    picture: root => this.pictures.have.get(root) || null,
    art: async ref => {
      const p = this.internal.media(ref)
      if (!p) return null
      const { common } = await parseFile(p, { duration: false })
      const pic = common.picture?.[0]
      if (pic && /^image\/(jpe?g|png|webp|gif)$/i.test(pic.format)) return { type: pic.format, data: pic.data }
      for (const n of ['cover.jpg', 'folder.jpg', 'front.jpg', 'cover.png', 'folder.png']) {
        try { return { type: n.endsWith('png') ? 'image/png' : 'image/jpeg', data: await fsp.readFile(path.join(path.dirname(p), n)) } } catch {}
      }
      return null
    },
    place: ({ kind, id }) => {
      if (kind === 'picture') return this.pictures.have.get(id) || null
      if (kind === 'file') return this.library.byRoot.get(id)?.path || null
      if (kind === 'transfer') return this.transfers?.items.find(t => t.id === id)?.path || this.config.downloadDir
      if (kind === 'torrent') { const r = this.torrents?.items.find(t => t.hash === id); return r ? path.join(r.path, safeJoin(r.name)) : null }
      return this.config.downloadDir
    }
  }

  _arriving (type, key) {
    if (!this.net) return null
    const from = { p: this.party.cache, s: this.streams.cache, d: this.transfers }[type]
    const t = type === 'p' ? this.party.arriving(key) : type === 's' ? this.streams.arriving(key) : type === 'd' ? this.transfers.items.find(x => x.id === key) : null
    return t ? { t, from } : null
  }

  _net () { if (!this.net) throw new Error('Finish setup first'); return this.net }

  _addFolder (p, shared) {
    const bad = shared && shareProblem(p)
    if (bad) throw new Error(bad)
    p = path.resolve(p)
    const old = this.config.folders.find(f => f.path === p)
    if (old) old.shared = !!shared
    else this.config.folders.push({ path: p, shared: !!shared })
  }

  async stop () {
    clearInterval(this.ticker)
    clearInterval(this.rescanTimer)
    this.running = false
    await Promise.allSettled([this.party?.close(), this.streams?.close(), this.shelf.close(), this.transfers?.close(), this.torrents?.close(), this.library.close(), this.store.flush(), this.logs.flush()])
    await Promise.race([this.net?.stop(), new Promise(resolve => setTimeout(resolve, 2000))])
  }
}

// Remove in place: the network holds a reference to these lists.
function drop (list, id) { const i = list.findIndex(f => f.key === id); if (i >= 0) list.splice(i, 1) }
const safeJoin = name => name.split(/[\\/]/).filter(s => s && s !== '..' && s !== '.').join(path.sep)

function loadIdentity (file) {
  try {
    const seed = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex')
    if (seed.length === 32) return hcrypto.keyPair(seed)
    fs.renameSync(file, file + '.corrupt')
  } catch (err) { if (err.code !== 'ENOENT') throw err }
  const seed = crypto.randomBytes(32)
  fs.writeFileSync(file, seed.toString('hex'), { mode: 0o600 })
  return hcrypto.keyPair(seed)
}

/** ghostwire://file/<root>?n=<name>&s=<size>&o=<owner> */
export function parseLink (link) {
  let u
  try { u = new URL(String(link).trim()) } catch { return null }
  if (u.protocol !== 'ghostwire:' || u.hostname !== 'file') return null
  const root = u.pathname.replace(/^\/+|\/+$/g, '')
  const size = Number(u.searchParams.get('s'))
  if (!isHex(root) || !Number.isSafeInteger(size) || size <= 0) return null
  return { root, size, name: cleanText(u.searchParams.get('n'), 255) || root.slice(0, 12), owners: u.searchParams.getAll('o').filter(o => isHex(o)) }
}
