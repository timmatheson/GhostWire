// The client: state, keys, commands and drawing. Knows the engine's API but not the terminal,
// so tests can drive it with keys and read the screen it returns.
import { realFolder, expand } from './profile.js'
import { show, said, strip, fit, wrap, width, bytes, speed, clock, eta, count, hhmm, meter, fileLink } from './text.js'

const VIEWS = ['search', 'people', 'chat', 'transfers', 'library', 'setup']
const STATES = { active: 'Downloading', queued: 'Queued', waiting: 'No source yet', paused: 'Paused', error: 'Failed', done: 'Finished', metadata: 'Finding peers', checking: 'Checking', starting: 'Starting', seeding: 'Seeding' }
const GHOST = ['     .-""""-.', '    /        \\', '   |  []  []  |', '   |          |', '   |    --    |', '   |          |      ____', "   |  /\\  /\\  |_____|__  )=", "    \\/  \\/  \\/      |____)"]
const HELP = `KEYS
  Tab, Shift-Tab    Next or previous screen (F2 to F7 also work, or Alt-1 to Alt-6)
  Up, Down, PgUp... Move through a list. In Chat, Up and Down change rooms
  Enter             Search, send, or act on the highlighted line
  Space             Mark lines, then Enter or /get takes them all
  Left, Right       In Search, switch between people and the Internet Archive
  Esc               Clear what you typed, or go back
  Ctrl-C            Quit

FILES
  /get              Download the highlighted or marked files
  /folder           Download everything in the highlighted file's folder
  /link             Show a ghostwire:// link for the highlighted file
  /add LINK         Download a ghostwire:// link, magnet link or .torrent address
  /pause /resume    Pause or resume the highlighted transfer
  /remove           Remove a transfer from the list. Finished files stay on disk
  /clear            Clear finished transfers
  /share PATH       Share a folder. In Library, /share alone shares one file again
  /unshare PATH     Stop sharing a folder. In Library, alone, it hides one file
  /rescan           Look for new files now

PEOPLE AND CHAT        WHO is a name, or the start of an ID
  /browse WHO       See someone's files
  /msg WHO TEXT     Send a direct message
  /join ROOM KEY    Join a room. With a key, it's private
  /leave            Leave this room
  /friend ID NAME   Add a friend. Ghostwire keeps looking for them
  /unfriend WHO     /block WHO     /unblock WHO     /whois WHO

YOU
  /id               Show your full ID
  /nick NAME        /status TEXT
  /downloads PATH   Change where downloads go
  /limit up 500     Limit in KB/s, or 0 for none. Also: /limit down 500
  /quit             Start a message with // to send a leading slash`.split('\n')

export class Client {
  constructor (engine, { redraw = () => {}, quit = () => {}, bell = () => {} } = {}) {
    this.engine = engine
    this.api = engine.api
    this.redraw = redraw; this.quit = quit; this.bell = bell
    const b = this.api.boot()
    this.id = b.id; this.config = b.config; this.library = b.library; this.scan = b.scan; this.chat = b.chat
    this.tick = { online: false, peers: [], transfers: [], torrents: [], down: 0, up: 0, session: { up: 0, down: 0 }, ...b.tick }
    this.view = 'search'
    this.input = []; this.at = 0; this.history = []; this.past = 0
    this.cursors = {} // list name -> { key, index, top }
    this.marks = new Set()
    this.search = { text: '', id: null, asked: 0, hits: new Map(), tab: 'people', archive: null }
    this.browsing = null
    this.channel = '#lobby'; this.scroll = 0; this.unread = {}
    this.note = { text: 'Tab changes screens. Type /help for everything else.', level: 'dim' }
    this.modal = null; this.ask = null; this.upload = null
    engine.on('push', (name, data) => { this.onPush(name, data); this.redraw() })
  }

  // ---- from the engine ---------------------------------------------------------

  onPush (name, d) {
    if (name === 'tick') this.tick = d
    else if (['peers', 'transfers', 'torrents'].includes(name)) this.tick = { ...this.tick, [name]: d }
    else if (name === 'config') this.config = d
    else if (name === 'library') this.library = d
    else if (name === 'scan') this.scan = d
    else if (name === 'upload') this.upload = d
    else if (name === 'notice') this.say(d.text, d.level === 'error' ? 'bad' : 'warn')
    else if (name === 'done') this.say(`Finished ${d.name}`, 'ok')
    else if (name === 'results' && d.id === this.search.id) {
      for (const h of d.hits) {
        const old = this.search.hits.get(h.root)
        if (!old) this.search.hits.set(h.root, { ...h, owners: [h.owner] })
        else if (!old.owners.includes(h.owner)) old.owners.push(h.owner)
      }
    } else if (name === 'room' || name === 'dm') {
      // The engine has already logged it; this.chat is the engine's own log.
      const key = name === 'room' ? d.room : d.with
      if (d.from === this.id) return
      if (this.view === 'chat' && this.channel === key) { if (this.scroll) this.scroll++; return }
      this.unread[key] = (this.unread[key] || 0) + 1
      if (name === 'dm') this.say(`Message from ${this.nick(d.from, d.handle)}: ${said(d)}`, 'hot')
      if (name === 'dm' || d.at?.some(p => p.id === this.id) || d.text.toLowerCase().includes(this.config.handle.toLowerCase())) this.bell()
    }
  }

  say (text, level = 'dim') { this.note = { text: show(text), level } }

  /** Run something that may fail; the reason goes on the notice line. */
  async run (fn) {
    try { return await fn() } catch (err) { this.say(err.message, 'bad') } finally { this.redraw() }
  }

  // ---- people --------------------------------------------------------------------

  /** Anyone can use any name, so always show a piece of the ID beside it. */
  nick (id, handle) { return `${show(handle) || 'anon'}#${id.slice(0, 4)}` }

  people () {
    const on = new Set(this.tick.peers.map(p => p.id)); const friends = new Set(this.config.friends.map(f => f.key))
    return [...this.tick.peers.map(p => ({ ...p, on: true, friend: friends.has(p.id) })),
      ...this.config.friends.filter(f => !on.has(f.key)).map(f => ({ id: f.key, handle: f.handle, on: false, friend: true }))]
      .sort((a, b) => b.on - a.on || b.friend - a.friend || a.handle.localeCompare(b.handle))
  }

  nameOf (id) {
    const m = this.people().find(p => p.id === id)
    return this.nick(id, m?.handle || this.chat.dms[id]?.findLast(x => x.from === id)?.handle)
  }

  who (arg, among = this.people()) {
    if (!arg) {
      const id = this.view === 'people' ? (this.browsing?.id || this.current()?.id) : this.view === 'chat' && !this.channel.startsWith('#') ? this.channel : this.view === 'search' ? this.current()?.owner : null
      if (!id) throw new Error('Who? Give a name or the start of an ID.')
      return { id, handle: among.find(p => p.id === id)?.handle || id.slice(0, 8) }
    }
    const a = arg.toLowerCase()
    if (/^[0-9a-f]{64}$/.test(a)) return among.find(p => p.id === a) || { id: a, handle: a.slice(0, 8) }
    const [name, tail] = a.split(/#(?=[0-9a-f]{1,64}$)/)
    const hits = among.filter(p => tail ? p.id.startsWith(tail) && show(p.handle).toLowerCase() === name : show(p.handle).toLowerCase() === a || (/^[0-9a-f]{4,}$/.test(a) && p.id.startsWith(a)))
    if (hits.length === 1) return hits[0]
    throw new Error(hits.length ? `More than one person matches ${arg}. Use the start of their ID.` : `No one here matches ${arg}`)
  }

  openChannel (key) { this.channel = key; this.scroll = 0; delete this.unread[key]; this.go('chat') }
  channels () { return ['#lobby', ...this.config.rooms.map(r => r.name), ...new Set([...Object.keys(this.chat.dms), ...(this.channel.startsWith('#') ? [] : [this.channel])])] }

  browse (id, handle) {
    const b = this.browsing = { id, handle, items: [], loading: true }
    this.marks.clear(); delete this.cursors.browse; this.setInput(''); this.go('people')
    this.api.browse(id).then(r => Object.assign(b, r, { loading: false }), err => Object.assign(b, { loading: false, error: err.message })).then(() => this.redraw())
  }

  // ---- lists -----------------------------------------------------------------------

  /** The list on screen: { name, items, key }. */
  list () {
    const q = this.input[0] === '/' ? '' : show(this.input.join('')).toLowerCase().trim()
    const match = (...s) => !q || show(s.filter(Boolean).join(' ')).toLowerCase().includes(q)
    switch (this.view) {
      case 'search': return this.search.tab === 'archive'
        ? { name: 'archive', items: this.search.archive?.items || [], key: a => a.id }
        : { name: 'hits', items: [...this.search.hits.values()].sort((a, b) => b.owners.length - a.owners.length), key: f => f.root }
      case 'people': return this.browsing
        ? { name: 'browse', items: this.browsing.items.filter(f => match(f.dir, f.name, f.meta?.artist, f.meta?.title)).sort((a, b) => (a.dir + '/' + a.name).localeCompare(b.dir + '/' + b.name)), key: f => f.root + f.dir + f.name }
        : { name: 'people', items: this.people().filter(p => match(p.handle, p.status)), key: p => p.id }
      case 'transfers': return { name: 'transfers', key: t => t.key, items: [...this.tick.transfers.map(t => ({ ...t, type: 'peer', key: t.id })), ...this.tick.torrents.map(t => ({ ...t, type: 'torrent', key: t.hash }))].filter(t => match(t.name)).sort((a, b) => b.added - a.added) }
      case 'library': return { name: 'library', items: this.library.items.filter(f => match(f.dir, f.name, f.meta?.artist, f.meta?.title)).sort((a, b) => (a.dir + '/' + a.name).localeCompare(b.dir + '/' + b.name)), key: f => f.dir + '/' + f.name + f.root }
      case 'setup': return { name: 'setup', items: this.setupRows(), key: r => r.key }
    }
    return { name: 'none', items: [], key: () => '' }
  }

  /** Follow the highlighted item when the list around it changes. */
  cursor (l) {
    const c = this.cursors[l.name] ??= { key: null, index: 0, top: 0 }
    const i = c.key === null ? -1 : l.items.findIndex(x => l.key(x) === c.key)
    c.index = i >= 0 ? i : Math.max(0, Math.min(c.index, l.items.length - 1))
    return c
  }

  current () { const l = this.list(); return l.items[this.cursor(l).index] }
  move (n) {
    const l = this.list(); const c = this.cursor(l)
    c.index = Math.max(0, Math.min(l.items.length - 1, c.index + n))
    c.key = l.items.length ? l.key(l.items[c.index]) : null
  }

  picked () {
    const l = this.list()
    const marked = l.items.filter(x => this.marks.has(l.key(x)))
    const cur = l.items[this.cursor(l).index]
    return marked.length ? marked : cur ? [cur] : []
  }

  // ---- actions ------------------------------------------------------------------------

  go (view) {
    if (this.view !== view) { this.marks.clear(); this.view = view; if (this.input[0] !== '/') this.setInput('') }
    if (view === 'chat') delete this.unread[this.channel]
  }

  runSearch (text) {
    this.marks.clear(); delete this.cursors.hits; delete this.cursors.archive
    this.search = { text, id: null, asked: 0, hits: new Map(), tab: this.search.tab, archive: null }
    this.view = 'search'
    const r = this.api.search({ text, kind: 'any' })
    this.search.id = r.id; this.search.asked = r.asked
    if (this.search.tab === 'archive') this.askArchive()
  }

  /** archive.org only hears about a search if you open its tab. */
  askArchive () {
    const s = this.search
    if (!s.text || s.archive) return
    s.archive = { loading: true, items: [] }
    this.api.archive({ text: s.text, kind: 'any' }).then(r => { s.archive = { ...r } }, err => { s.archive = { items: [], error: err.message } }).then(() => this.redraw())
  }

  get (files) {
    if (!files.length) throw new Error('Nothing is highlighted')
    const list = this.list().name
    if (list === 'archive') {
      for (const a of files) this.run(async () => { await this.api.addTorrent(a.torrent); this.say(`Getting ${a.title}`, 'ok') })
      this.marks.clear()
      return
    }
    if (!['hits', 'browse'].includes(list)) throw new Error('Highlight a file in Search, or in someone\'s files, first')
    const start = () => {
      this.api.download(files.map(f => ({ root: f.root, name: f.name, size: f.size, owners: f.owners || [f.owner], dir: list === 'browse' ? f.dir : '' })))
      this.marks.clear()
      this.say(files.length === 1 ? `Downloading ${files[0].name}` : `Downloading ${files.length} files, ${bytes(files.reduce((n, f) => n + f.size, 0))}`, 'ok')
    }
    const apps = files.filter(f => f.kind === 'app').length
    if (apps) this.ask = { text: `${count(apps, 'program')} in that download. Programs from strangers can be harmful. Download anyway?`, yes: start }
    else start()
  }

  enter () {
    const x = this.current()
    if (!x) return
    if (this.view === 'search') return this.get(this.picked())
    if (this.view === 'people') return this.browsing ? this.get(this.picked()) : this.browse(x.id, x.handle)
    if (this.view === 'transfers') return this.act(['paused', 'error', 'waiting'].includes(x.state) ? 'resume' : 'pause')
    if (this.view === 'library') return this.command('link')
    if (this.view === 'setup') return x.act?.()
  }

  act (what) {
    const t = this.view === 'transfers' && this.current()
    if (!t) throw new Error('Highlight something in Transfers first')
    const go = () => this.run(() => t.type === 'peer' ? this.api.transfer({ id: t.id, act: what }) : this.api.torrent({ hash: t.hash, act: what }))
    if (what !== 'remove' && t.state === 'done') return
    if (what === 'remove' && t.type === 'peer' && t.state !== 'done') this.ask = { text: `Cancel ${show(t.name)}? The part you have so far is deleted.`, yes: go }
    else go()
  }

  setupRows () {
    const c = this.config; const t = this.library.totals
    const put = s => () => this.setInput(s)
    const flag = (key, label, on, act) => ({ key, label, value: on ? '[x] on' : '[ ] off', act })
    return [
      { key: 'handle', label: 'Handle', value: c.handle, act: put(`/nick ${c.handle}`) },
      { key: 'status', label: 'Status', value: c.status || '(none)', act: put(`/status ${c.status}`) },
      { key: 'id', label: 'Your ID', value: this.id, act: () => this.command('id') },
      { key: 'shared', label: 'You share', value: `${count(t.files, 'file')}, ${bytes(t.bytes)}, with everyone` },
      { key: 'dl', label: 'Downloads', value: c.downloadDir, act: put(`/downloads ${c.downloadDir}`) },
      flag('sd', 'Share downloads', c.shareDownloads, () => this.api.setShareDownloads(!c.shareDownloads)),
      flag('seed', 'Keep seeding', c.seedAfter, () => this.api.set({ seedAfter: !c.seedAfter })),
      { key: 'up', label: 'Upload limit', value: c.limits.up ? speed(c.limits.up) : 'none', act: put('/limit up ') },
      { key: 'down', label: 'Download limit', value: c.limits.down ? speed(c.limits.down) : 'none', act: put('/limit down ') },
      ...c.folders.map(f => ({ key: 'f:' + f.path, label: f.shared ? 'Shared folder' : 'Private folder', value: f.path, act: () => { this.api.addFolder({ path: f.path, shared: !f.shared }); this.say(f.shared ? 'Not shared any more' : 'Shared') } })),
      ...c.blocked.map(b => ({ key: 'b:' + b.key, label: 'Blocked', value: this.nick(b.key, b.handle), act: put(`/unblock ${b.key}`) }))
    ]
  }

  async command (name, rest = '') {
    const [first = '', ...more] = rest.split(/\s+/); const tail = more.join(' ')
    const need = what => { if (!rest) throw new Error(`Use it like this: /${name} ${what}`) }
    const roots = () => this.picked().map(f => f.root)
    switch (name) {
      case 'help': case 'h': case '?': this.modal = { title: 'HELP', lines: HELP, top: 0 }; return
      case 'quit': case 'q': case 'exit': return this.quit()
      case 'search': case 's': if (rest) this.runSearch(rest); else this.go('search'); return
      case 'people': case 'chat': case 'transfers': case 'library': case 'setup': return this.go(name)
      case 'get': return this.get(this.picked())
      case 'folder': {
        const f = this.current()
        if (!this.browsing || this.view !== 'people' || !f) throw new Error('Highlight a file in someone\'s files first')
        return this.get(this.browsing.items.filter(x => x.dir === f.dir))
      }
      case 'link': {
        const f = this.current()
        if (!f?.root || this.view === 'transfers') throw new Error('Highlight a file first')
        if (this.view === 'library' && !f.shared) throw new Error('You are not sharing that file, so a link would not work')
        this.modal = { title: 'LINK', lines: [show(f.name), '', fileLink(this.view === 'library' ? { ...f, owner: this.id } : f)], top: 0 }
        return
      }
      case 'add': need('LINK')
        if (/^ghostwire:/i.test(rest)) this.api.openLink(rest); else await this.api.addTorrent(rest)
        this.go('transfers'); return this.say('Added', 'ok')
      case 'pause': case 'resume': case 'remove': return this.act(name)
      case 'clear': this.api.clearDone(); return
      case 'share':
        if (!rest && this.view === 'library' && this.current()) {
          if (this.picked().some(f => !f.folderShared)) throw new Error('That folder is not shared. Use /share PATH.')
          this.api.shareFiles({ roots: roots(), shared: true }); this.marks.clear(); return this.say('Shared', 'ok')
        }
        need('PATH'); this.api.addFolder({ path: realFolder(rest), shared: true }); return this.say('Shared. Reading the files now.', 'ok')
      case 'unshare': {
        if (!rest && this.view === 'library' && this.current()) { this.api.shareFiles({ roots: roots(), shared: false }); this.marks.clear(); return this.say('Not shared any more', 'ok') }
        need('PATH')
        const f = this.config.folders.find(f => f.path === rest || f.path === expand(rest)) || this.config.folders.find(f => { try { return f.path === realFolder(rest) } catch { return false } })
        if (!f) throw new Error('You are not sharing that folder. Your folders are listed in Setup.')
        this.api.removeFolder(f.path); return this.say('Not shared any more', 'ok')
      }
      case 'rescan': this.api.rescan(); return this.say('Looking for new files')
      case 'browse': { const p = this.who(rest); return this.browse(p.id, p.handle) }
      case 'msg': case 'm': {
        const p = this.who(first)
        this.openChannel(p.id)
        return tail ? this.send(tail) : undefined
      }
      case 'join': { need('ROOM KEY'); return this.openChannel(this.api.joinRoom({ name: first, secret: tail })) }
      case 'leave': {
        if (this.view !== 'chat' || !this.channel.startsWith('#') || this.channel === '#lobby') throw new Error('Open the room you want to leave in Chat first')
        this.api.leaveRoom(this.channel); return this.openChannel('#lobby')
      }
      case 'friend': { const p = this.who(first); this.api.friend({ id: p.id, handle: tail || p.handle }); return this.say('Added. Ghostwire will keep looking for them.', 'ok') }
      case 'unfriend': { const p = this.who(rest); this.api.unfriend(p.id); return this.say(`Removed ${p.handle}`) }
      case 'block': { const p = this.who(rest); this.ask = { text: `Block ${this.nick(p.id, p.handle)}?`, yes: () => { this.api.block({ id: p.id, handle: p.handle }); this.say('Blocked') } }; return }
      case 'unblock': { need('WHO'); const p = this.who(rest, this.config.blocked.map(b => ({ id: b.key, handle: b.handle }))); this.api.unblock(p.id); return this.say('Unblocked') }
      case 'whois': {
        const p = this.who(rest); const x = this.people().find(y => y.id === p.id) || p
        this.modal = { title: 'WHO IS THIS', lines: [`Name      ${show(x.handle)}`, `ID        ${x.id}`, `Friend    ${x.friend ? 'yes' : 'no'}`, `Status    ${show(x.status) || (x.on ? '(none)' : 'offline')}`, ...(x.on ? [`Shares    ${count(x.files, 'file')}, ${bytes(x.bytes)}`] : []), '', 'Anyone can use any name. Only the ID proves who it is.'], top: 0 }
        return
      }
      case 'id': this.modal = { title: 'YOUR ID', lines: [this.id, '', 'Send this to a friend. They add it with /friend, and you find each other from anywhere.', 'It is safe to share.'], top: 0 }; return
      case 'nick': need('NAME'); this.api.setProfile({ handle: rest }); return this.say(`You are ${this.config.handle}`, 'ok')
      case 'status': this.api.setProfile({ status: rest }); return this.say('Status changed', 'ok')
      case 'downloads': need('PATH'); await this.api.setDownloadDir(expand(rest)); return this.say('Download folder changed', 'ok')
      case 'limit': {
        const kb = Number(tail)
        if (!['up', 'down'].includes(first) || !tail || !(kb >= 0)) throw new Error('Use it like this: /limit up 500')
        this.api.setLimits({ ...this.config.limits, [first]: kb * 1024 }); return this.say(kb ? `Limited to ${kb} KB/s` : 'No limit', 'ok')
      }
    }
    throw new Error(`There is no /${name}. Try /help.`)
  }

  send (text) {
    this.scroll = 0
    return this.channel.startsWith('#') ? this.api.say({ room: this.channel, text }) : this.api.dm({ id: this.channel, text })
  }

  // ---- keys ------------------------------------------------------------------------------

  setInput (s) { this.input = [...s]; this.at = this.input.length }
  insert (s) {
    const add = [...strip(s)]
    this.input.splice(this.at, 0, ...add)
    this.at += add.length
  }

  paste (s) { if (!this.modal && !this.ask) this.insert(s.replace(/[\r\n]+$/, '')); this.redraw() }

  key (str, key = {}) { this.run(() => this.onKey(str, key)) }

  onKey (str, { name, ctrl, meta, shift } = {}) {
    if (ctrl && name === 'c') { if (this.ask?.quit) return this.quit(); this.ask = { text: 'Quit Ghostwire? Your files stop being shared until you run it again.', yes: () => this.quit(), quit: true }; return }
    if (this.ask) { const a = this.ask; this.ask = null; if (str === 'y' || str === 'Y') return a.yes(); return }
    if (this.modal) {
      const step = { up: -1, down: 1, pageup: -10, pagedown: 10 }[name]
      if (step) this.modal.top = Math.max(0, this.modal.top + step); else this.modal = null
      return
    }
    const empty = !this.input.length; const chat = this.view === 'chat'; const n = VIEWS.indexOf(this.view)
    if (name === 'tab') return this.go(VIEWS[(n + (shift ? 5 : 1)) % 6])
    if (/^f[2-7]$/.test(name || '')) return this.go(VIEWS[name[1] - 2])
    if (meta && /^[1-6]$/.test(name || '')) return this.go(VIEWS[name - 1])
    if (name === 'f1') return this.command('help')
    if (name === 'return' || name === 'enter') return this.submit()
    if (name === 'escape') { if (!empty) this.setInput(''); else if (this.marks.size) this.marks.clear(); else if (this.view === 'people') this.browsing = null; return }
    if (name === 'up' || name === 'down') {
      const d = name === 'up' ? -1 : 1
      if (!chat) return this.move(d)
      const all = this.channels()
      return this.openChannel(all[(all.indexOf(this.channel) + d + all.length) % all.length])
    }
    if (name === 'pageup' || name === 'pagedown') {
      const d = (name === 'pageup' ? -1 : 1) * Math.max(1, (this.page || 10) - 1)
      if (chat) this.scroll = Math.max(0, this.scroll - d); else this.move(d)
      return
    }
    if (empty && this.view === 'search' && (name === 'left' || name === 'right')) { this.marks.clear(); this.search.tab = this.search.tab === 'people' ? 'archive' : 'people'; if (this.search.tab === 'archive') this.askArchive(); return }
    if (empty && !chat && (name === 'home' || name === 'end')) return this.move(name === 'home' ? -Infinity : Infinity)
    if (name === 'left') { this.at = Math.max(0, this.at - 1); return }
    if (name === 'right') { this.at = Math.min(this.input.length, this.at + 1); return }
    if (name === 'home' || (ctrl && name === 'a')) { this.at = 0; return }
    if (name === 'end' || (ctrl && name === 'e')) { this.at = this.input.length; return }
    if (name === 'backspace') { if (this.at) this.input.splice(--this.at, 1); return }
    if (name === 'delete') { if (empty && this.view === 'transfers') return this.act('remove'); this.input.splice(this.at, 1); return }
    if (ctrl && name === 'u') { this.input.splice(0, this.at); this.at = 0; return }
    if (ctrl && name === 'k') { this.input.length = this.at; return }
    if (ctrl && name === 'w') { let i = this.at; while (i && this.input[i - 1] === ' ') i--; while (i && this.input[i - 1] !== ' ') i--; this.input.splice(i, this.at - i); this.at = i; return }
    if (ctrl && (name === 'p' || name === 'n')) { this.past = Math.max(0, Math.min(this.history.length, this.past + (name === 'p' ? 1 : -1))); return this.setInput(this.history[this.history.length - this.past] || '') }
    if (str === ' ' && empty && ['hits', 'archive', 'browse', 'library'].includes(this.list().name)) {
      const x = this.current(); if (!x) return
      const k = this.list().key(x)
      if (!this.marks.delete(k)) this.marks.add(k)
      return this.move(1)
    }
    if (str && !ctrl && !meta && strip(str).trim() + (str === ' ' ? ' ' : '')) this.insert(str)
  }

  async submit () {
    const text = this.input.join('').trim()
    if (!text) return this.enter()
    const isCommand = text[0] === '/' && text[1] !== '/'
    if (!isCommand && !['search', 'chat'].includes(this.view)) return this.enter() // typing here filters the list
    this.history.push(text); this.past = 0
    if (isCommand) {
      const m = /^\/(\S*)\s*(.*)$/s.exec(text)
      this.setInput('')
      try { await this.command(m[1].toLowerCase(), m[2]) } catch (err) { if (!this.input.length) this.setInput(text); throw err }
      return
    }
    const plain = text.replace(/^\/\//, '/')
    this.setInput('')
    // If it fails, put back what you typed, unless you have started on something else.
    try { if (this.view === 'chat') await this.send(plain); else this.runSearch(plain) } catch (err) { if (!this.input.length) this.setInput(text); throw err }
  }

  // ---- drawing -----------------------------------------------------------------------------

  /** The whole screen, as `rows` lines of [text, style] spans. */
  render (cols, rows) {
    if (cols < 40 || rows < 10) return { lines: Array.from({ length: rows }, (_, i) => [[i ? '' : cut80('Window too small', cols)]]), cursor: null }
    const t = this.tick; const news = Object.values(this.unread).reduce((a, b) => a + b, 0)
    const left = ` GHOSTWIRE/tty  ${show(this.config.handle)}`
    const right = ` ${t.online ? count(t.peers.length, 'direct link') : 'connecting'}  down ${speed(t.down)}  up ${speed(t.up)} `
    const lines = [[[fit(left, Math.max(0, cols - right.length)) + right, 'bar']]]
    const moving = [...t.transfers, ...t.torrents].filter(x => ['active', 'queued', 'waiting', 'metadata', 'checking'].includes(x.state)).length
    const badge = { chat: news, transfers: moving }
    lines.push(VIEWS.flatMap((v, i) => [[` ${cols >= 76 ? i + 1 + ' ' : ''}${cols >= 60 ? v[0].toUpperCase() + v.slice(1) : v.slice(0, 5)}${badge[v] ? `(${badge[v]})` : ''} `, v === this.view ? 'sel' : badge[v] ? 'hot' : 'dim']]))
    lines.push([['-'.repeat(cols), 'dim']])
    const h = rows - 6
    const body = this.modal ? this.drawModal(cols, h) : this['draw_' + this.view](cols, h)
    for (let i = 0; i < h; i++) lines.push(body[i] || [['']])
    lines.push([['-'.repeat(cols), 'dim']])
    lines.push(this.ask ? [[fit(show(this.ask.text), cols - 6), 'warn'], [' (y/n)', 'warn']] : [[fit(this.note.text, cols), this.note.level]])
    const prompt = this.view === 'search' ? 'search> ' : this.view === 'chat' ? `${fit(this.channel.startsWith('#') ? show(this.channel) : this.nameOf(this.channel), Math.min(16, width(this.channel.startsWith('#') ? show(this.channel) : this.nameOf(this.channel))))}> ` : this.view === 'setup' || (this.view === 'transfers') ? 'command> ' : 'filter> '
    const room = cols - width(prompt) - 1
    let from = 0
    while (width(show(this.input.slice(from, this.at).join(''))) > room) from++
    lines.push([[prompt, 'head'], [fit(show(this.input.slice(from).join('')).slice(0, cols * 2), room)]])
    return { lines, cursor: this.modal ? null : { y: rows - 1, x: width(prompt) + width(show(this.input.slice(from, this.at).join(''))) } }
  }

  drawModal (cols, h) {
    const m = this.modal
    const all = m.lines.flatMap(l => wrapKeep(l, cols - 2))
    m.top = Math.max(0, Math.min(m.top, all.length - (h - 2)))
    return [[[' ' + m.title, 'head']], ...all.slice(m.top, m.top + h - 2).map(l => [[' ' + l, /^[A-Z][A-Z ]+( {3}|$)/.test(l) ? 'hot' : '']]),
      [[all.length > h - 2 ? ' Up and Down scroll. Any other key closes this.' : ' Press any key to close this.', 'dim']]]
  }

  /** columns: [label, width (0 = share what's left), value(item), alignRight] */
  table (cols, h, columns, style = () => '') {
    const l = this.list(); const c = this.cursor(l)
    const body = Math.max(1, h - 1); this.page = body
    c.top = Math.max(0, Math.min(c.top, l.items.length - body)); if (c.index < c.top) c.top = c.index; if (c.index >= c.top + body) c.top = c.index - body + 1
    const used = columns.reduce((n, x) => n + x[1], 0) + columns.length - 1 + 2
    const flex = columns.filter(x => !x[1]).length
    const free = Math.max(flex * 6, cols - used); let k = 0
    const w = columns.map(x => x[1] || (++k === flex ? free - Math.floor(free / flex) * (flex - 1) : Math.floor(free / flex)))
    const line = (mark, cells) => mark + ' ' + cells.map((s, i) => fit(s, w[i], columns[i][3])).join(' ')
    return [[[fit(line(' ', columns.map(x => x[0])), cols), 'dim']], ...l.items.slice(c.top, c.top + body).map((x, i) => {
      const on = c.top + i === c.index
      const text = line(this.marks.has(l.key(x)) ? '*' : on ? '>' : ' ', columns.map(col => show(col[2](x))))
      return [[fit(text, cols), on ? 'sel' : this.marks.has(l.key(x)) ? 'hot' : style(x)]]
    })]
  }

  draw_search (cols, h) {
    const s = this.search
    const tab = (k, label) => [` ${label} `, s.tab === k ? 'bright' : 'dim']
    const n = s.tab === 'people' ? s.hits.size : s.archive?.items.length || 0
    const top = [tab('people', s.tab === 'people' ? '<People>' : 'People'), tab('archive', s.tab === 'archive' ? '<Internet Archive>' : 'Internet Archive'), [s.text ? `  ${count(n, 'result')} for "${show(s.text)}"` : '', 'dim']]
    const tell = (...t) => [top, [['']], ...t.map(x => [['  ' + x]])]
    if (!s.text) {
      const ghost = h >= 14 ? GHOST.map(g => [['  ' + g, 'head']]) : []
      return [top, [['']], ...ghost, [['']], [['  Type what you want and press Enter.', 'bright']], [[`  ${this.tick.online ? this.tick.peers.length ? count(this.tick.peers.length, 'person is', 'people are') + ' on the wire.' : 'Listening. No one else is on the wire yet.' : 'Connecting to the wire.'}`, 'dim']], [['  Left and Right switch to the Internet Archive, which works on its own.', 'dim']]]
    }
    if (s.tab === 'archive') {
      const a = s.archive
      if (!a || a.loading) return tell('Asking archive.org.')
      if (a.error) return tell(a.error)
      if (!a.items.length) return tell('Nothing free matches that.')
      return [top, ...this.table(cols, h - 1, [['Title', 0, x => x.title], ['By', 0, x => x.creator], ['Type', 10, x => x.type], ['License', 13, x => x.license || ''], ['Size', 8, x => bytes(x.size), true]])]
    }
    if (!s.hits.size) return tell(s.asked ? `Asked ${count(s.asked, 'person', 'people')} and everyone they are linked to. No answers yet.` : 'No one else is online yet. Press Right to try the Internet Archive.')
    return [top, ...this.table(cols, h - 1, this.fileColumns(cols, [['Src', 3, f => String(f.owners.length), true], ['From', 14, f => this.nick(f.owner, f.handle)]]), f => this.fileStyle(f))]
  }

  fileColumns (cols, extra) {
    return [['Name', 0, f => f.meta?.title ? `${f.meta.title} (${f.ext || 'file'})` : f.name],
      ...(cols >= 70 ? [['Artist', 16, f => f.meta?.artist || '']] : []),
      ...(cols >= 100 ? [['Length', 6, f => clock(f.meta?.secs), true]] : []),
      ['Size', 8, f => bytes(f.size), true], ...extra]
  }

  fileStyle (f) {
    this.roots = this.rootsFor === this.library ? this.roots : new Set((this.rootsFor = this.library).items.map(i => i.root))
    return this.roots.has(f.root) ? 'ok' : f.kind === 'app' ? 'warn' : ''
  }

  draw_people (cols, h) {
    const b = this.browsing
    if (b) {
      const top = [[` ${this.nick(b.id, b.handle)}'s files `, 'head'], [b.loading ? 'asking...' : `${count(b.items.length, 'file')}, ${bytes(b.items.reduce((n, f) => n + f.size, 0))}. Enter gets one, /folder gets its folder, Esc goes back.`, 'dim']]
      if (b.loading || b.error || !b.items.length) return [top, [['']], [['  ' + (b.loading ? 'Opening their share. This can take 20 seconds.' : show(b.error) || 'They are not sharing anything right now.')]]]
      return [top, ...this.table(cols, h - 1, this.fileColumns(cols, [['Folder', Math.floor(cols / 4), f => f.dir]]), f => this.fileStyle(f))]
    }
    if (!this.list().items.length) return [[['']], [['  Just you so far.', 'bright']], [['  Send a friend your ID (/id), and add theirs with /friend ID NAME.', 'dim']]]
    return this.table(cols, h, [['Name', 24, p => this.nick(p.id, p.handle)], ['', 6, p => p.friend ? 'friend' : ''], ['Sharing', 24, p => p.on ? `${count(p.files, 'file')}, ${bytes(p.bytes)}` : 'offline'], ['Status', 0, p => p.status || '']], p => !p.on ? 'dim' : p.friend ? 'ok' : '')
  }

  /** Who a reply answers. It comes from our own log, so nobody can put words in someone's mouth. */
  quote (m, log) {
    if (!m.re) return ''
    const of = log.find(x => x.id === m.re)
    return `[re ${of ? this.nick(of.from, of.handle) : 'a message you do not have'}] `
  }

  draw_chat (cols, h) {
    const key = this.channel; const isRoom = key.startsWith('#')
    const log = (isRoom ? this.chat.rooms : this.chat.dms)[key] || []
    const side = cols >= 70 ? 20 : 0; const w = cols - side - (side ? 2 : 0)
    const names = this.channels(); const at = names.indexOf(key); const skip = Math.max(0, at - h + 1)
    const here = isRoom ? this.tick.peers.filter(p => p.rooms.includes(key)) : null
    const head = isRoom ? `${show(key)}: ${count(here.length + 1, 'person', 'people')} here${here.length ? ': ' + here.map(p => this.nick(p.id, p.handle)).join(', ') : ''}` : `${this.nameOf(key)}, ${this.tick.peers.some(p => p.id === key) ? 'online. Only the two of you can read this.' : 'offline'}`
    this.page = h - 1
    const text = []
    // Newest last; only wrap as far back as the screen needs.
    for (let i = log.length - 1; i >= 0 && text.length < this.scroll + h - 1; i--) {
      const m = log[i]; const mine = m.from === this.id
      const who = `<${this.nick(m.from, m.handle)}> `
      const start = hhmm(m.ts) + ' ' + who
      const parts = wrap(show(this.quote(m, log) + said(m)), w - Math.min(width(start), w >> 1))
      const pad = ' '.repeat(Math.min(width(start), w >> 1))
      const rows = width(start) > w >> 1 ? [[[start, mine ? 'me' : 'head']], ...parts.map(p => [[pad + p]])] : parts.map((p, j) => j ? [[pad + p]] : [[hhmm(m.ts) + ' ', 'dim'], [who, mine ? 'me' : 'head'], [p]])
      text.unshift(...rows)
    }
    this.scroll = Math.max(0, Math.min(this.scroll, text.length - (h - 1)))
    const end = text.length - this.scroll
    const shown = text.slice(Math.max(0, end - (h - 1)), end)
    if (!log.length) shown.push([['Quiet in here. Messages only reach people who are online now.', 'dim']])
    const right = [[[fit(head, w), 'bright']], ...shown]
    if (this.scroll) right[h - 1] = [[fit(`-- ${this.scroll} more below, PgDn --`, w), 'warn']]
    if (!side) return right
    return Array.from({ length: h }, (_, i) => {
      const k = names[i + skip]
      const label = k ? fit(`${k === key ? '>' : ' '}${k.startsWith('#') ? show(k) : this.nameOf(k)}${this.unread[k] ? ` (${this.unread[k]})` : ''}`, side) : ' '.repeat(side)
      return [[label, k === key ? 'sel' : k && this.unread[k] ? 'hot' : 'dim'], ['| ', 'dim'], ...(right[i] || [])]
    })
  }

  draw_transfers (cols, h) {
    const t = this.tick; const u = this.upload
    const foot = [[fit(` Session: ${bytes(t.session.down)} down, ${bytes(t.session.up)} up.${u ? ` Last sent: ${show(u.name)} to ${this.nameOf(u.peer)}` : ''}`, cols), 'dim']]
    if (!this.list().items.length) return [[['']], [['  Nothing moving. Search for something, or /add a link.']], [['']], foot]
    const part = x => x.type === 'peer' ? x.received / x.size : x.progress
    const rate = x => x.type === 'peer' ? x.speed : x.down
    const bar = cols >= 100 ? 20 : 10
    const rows = this.table(cols, h - 1, [['Name', 0, x => x.name], ['Progress', bar + 7, x => `${meter(part(x), bar)} ${String(Math.floor((part(x) || 0) * 100)).padStart(3)}%`],
      ['Size', 8, x => bytes(x.size), true], ['Speed', 10, x => ['done', 'paused'].includes(x.state) ? '' : x.state === 'seeding' ? '^' + speed(x.up) : speed(rate(x)), true],
      ...(cols >= 90 ? [['Left', 4, x => x.state === 'active' ? eta((x.size - x.received) / rate(x)) : '', true]] : []),
      ['State', cols >= 90 ? 24 : 13, x => x.state === 'error' ? x.error || 'Failed' : STATES[x.state] + (x.type === 'torrent' ? (x.peers ? `, ${count(x.peers, 'peer')}` : '') : x.state === 'active' && x.sources ? `, ${count(x.sources, 'source')}` : '')]],
    x => ({ done: 'ok', seeding: 'ok', error: 'bad', waiting: 'warn', paused: 'dim' })[x.state] || '')
    while (rows.length < h - 1) rows.push([['']])
    return [...rows, foot]
  }

  draw_library (cols, h) {
    const t = this.library.totals; const s = this.scan
    const top = [[` ${count(this.library.items.length, 'file')}, sharing ${t.files} (${bytes(t.bytes)}) `, 'head'], [s.active ? `reading ${s.done + 1} of ${s.total}: ${show(s.file)}` : 'Enter shows a link. /share and /unshare change one file.', 'dim']]
    if (!this.library.items.length) return [top, [['']], [['  Nothing here yet. Share a folder with /share PATH.']]]
    return [top, ...this.table(cols, h - 1, [['Shared', 6, f => f.shared ? 'yes' : 'no'], ...this.fileColumns(cols, [['Folder', Math.floor(cols / 4), f => f.dir]])], f => f.shared ? '' : 'dim')]
  }

  draw_setup (cols, h) {
    return this.table(cols, h, [['Setting', 16, r => r.label], ['Enter changes it', 0, r => r.value]])
  }
}

const cut80 = (s, w) => fit(s, w)
/** Wrap without touching lines that already fit, so columns in help text survive. */
const wrapKeep = (s, w) => width(s) <= w ? [s] : wrap(s, w)
