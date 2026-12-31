import { signal, computed, batch } from '@preact/signals'
import { sfx, setSound } from './audio.js'
import { playable } from './format.js'
import { prepare } from './picture.js'

export const ready = signal(false)
export const me = signal('')
export const info = signal({ platform: 'darwin', version: '' })
export const maximized = signal(false)
export const updates = signal({ version: '', found: null, checking: false, installing: false, checked: 0, error: '', failed: '' })
export const config = signal({ skin: 'holo', crt: true, motion: true, sources: [], soundcloud: false, friends: [], blocked: [], rooms: [], folders: [], limits: {} })
export const library = signal({ totals: { files: 0, bytes: 0 }, items: [] })
export const scan = signal({ active: false })
export const online = signal(false)
export const peers = signal([])
export const transfers = signal([])
export const torrents = signal([])
export const rates = signal({ down: 0, up: 0, swarm: 0, session: { up: 0, down: 0 }, stats: { up: 0, down: 0 } })
export const chat = signal({ rooms: {}, dms: {} })
export const pictures = signal(new Set()) // roots of chat pictures on this computer
export const answering = signal(null) // the message being replied to
export const attached = signal(null) // { data, thumb, size }: a picture waiting to be sent
export const party = signal({ list: [], tuned: null })
export const shelf = signal({ liked: [], playlists: [] })
export const liked = computed(() => new Set(shelf.value.liked))
export const streams = signal([]) // files playing from someone else's computer, and how much has arrived
export const unread = signal({})
export const pinged = signal({}) // channels with an unread mention of you, or a reply to you
export const view = signal('search')
export const channel = signal('#lobby')
export const browsing = signal(null) // { id, handle, items, loading, error }
export const toasts = signal([])
export const menu = signal(null) // { x, y, items }
export const modal = signal(null) // 'torrent' | 'room' | 'friend' | 'source' | 'soundcloud' | 'intro'
const blank = () => ({ id: null, picked: false, asked: 0, hits: [], at: 0, archive: { loading: false, items: [], total: 0, error: null }, web: { items: [], waiting: [], errors: [] }, cloud: { loading: false, items: [], error: null } })
export const search = signal({ text: '', kind: 'any', tab: 'people', ...blank() })
export const clearSearch = () => { search.value = { ...search.value, ...blank(), text: '' } }
export const lastUpload = signal(null)
export const myRoots = computed(() => new Set(library.value.items.map(i => i.root)))
export const busy = computed(() => transfers.value.filter(t => ['active', 'queued', 'waiting'].includes(t.state)).length + torrents.value.filter(t => ['active', 'metadata', 'checking', 'starting'].includes(t.state)).length)

let toastId = 0
export function toast (text, level = 'info') {
  const id = ++toastId
  toasts.value = [...toasts.value.slice(-3), { id, text, level }]
  if (level === 'error') sfx('error')
  setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id) }, level === 'error' ? 7000 : 4200)
}

// A finished album is one message, not twelve.
let streak = 0; let streakAt = 0
function finished (name) {
  streak = Date.now() - streakAt < 4000 ? streak + 1 : 1
  streakAt = Date.now()
  toasts.value = toasts.value.filter(t => t.level !== 'done')
  toast(streak > 1 ? `Finished ${streak} downloads` : `Finished ${name}`, 'done')
}

/** Call the engine; failures become a toast and return undefined. */
export async function call (method, ...args) {
  try { return await window.gw.call(method, ...args) } catch (err) { toast(err.message, 'error') }
}
export async function attempt (fn) { try { return await fn() } catch (err) { toast(err.message, 'error') } }

/** What's playing has a view of its own, opened from the deck. The same button goes back. */
let before = 'library'
export function toggleNow () { if (view.value === 'now') go(before); else { before = view.value; go('now') } }
export function showNow () { if (view.value !== 'now') { before = view.value; view.value = 'now' } }

export function go (v) { if (view.value !== v) { sfx('key'); view.value = v } }

export function setting (patch) { config.value = { ...config.value, ...patch }; applySound(); call('set', patch) }
const applySound = () => setSound(config.value.sound, config.value.volume)

// ---- searching ------------------------------------------------------------------

export async function runSearch (text = search.value.text) {
  text = text.trim()
  if (!text) return
  sfx('search')
  browsing.value = null
  view.value = 'search'
  const { kind, picked, tab: was } = search.value
  const sources = config.value.sources.filter(s => s.on)
  // Stay on a tab the user chose; otherwise open the one most likely to have something.
  const tab = picked ? was : peers.value.length ? 'people' : sources.length ? 'web' : 'archive'
  const at = Math.max(Date.now(), search.value.at + 1)
  const cloud = config.value.soundcloud && ['any', 'audio'].includes(kind)
  search.value = { ...search.value, ...blank(), text, tab, picked, at, archive: { loading: true, items: [], total: 0, error: null }, web: { items: [], waiting: sources.map(s => s.name), errors: [] }, cloud: { loading: cloud, items: [], error: null } }
  // Each place answers in its own time, so results appear as they land.
  const land = (key, fn) => { if (search.value.at === at) search.value = { ...search.value, [key]: fn(search.value[key]) } }
  window.gw.call('archive', { text, kind }).then(r => land('archive', () => ({ loading: false, error: null, ...r })), err => land('archive', () => ({ loading: false, items: [], total: 0, error: err.message })))
  if (cloud) window.gw.call('soundcloud', { text }).then(items => land('cloud', () => ({ loading: false, items, error: null })), err => land('cloud', () => ({ loading: false, items: [], error: err.message })))
  for (const s of sources) {
    const done = w => { const waiting = [...w.waiting]; waiting.splice(waiting.indexOf(s.name), 1); return { ...w, waiting } }
    window.gw.call('torrentSearch', { id: s.id, text, kind }).then(
      items => land('web', w => { const seen = new Set(w.items.map(i => i.hash).filter(Boolean)); return { ...done(w), items: [...w.items, ...items.filter(i => !seen.has(i.hash))] } }),
      err => land('web', w => ({ ...done(w), errors: [...w.errors, err.message] })))
  }
  const r = await call('search', { text, kind })
  if (r && search.value.at === at) search.value = { ...search.value, id: r.id, asked: r.asked }
}

function addHits ({ id, hits }) {
  const s = search.value
  // Results can beat the search call's own reply, so accept them while its id is unknown.
  if (s.id ? id !== s.id : !s.at) return
  const by = new Map(s.hits.map(h => [h.root, h]))
  for (const h of hits) {
    const old = by.get(h.root)
    if (!old) by.set(h.root, { ...h, owners: [h.owner] })
    else if (!old.owners.includes(h.owner)) by.set(h.root, { ...old, owners: [...old.owners, h.owner] })
  }
  search.value = { ...s, hits: [...by.values()] }
  sfx('hit')
}

export async function download (files) {
  files = [].concat(files)
  if (!files.length) return
  const r = await window.gw.call('download', files.map(f => ({ root: f.root, name: f.name, size: f.size, owners: f.owners || [f.owner], dir: f.into || '' }))).then(() => true, err => toast(err.message, 'error'))
  if (r) { sfx('grab'); toast(files.length === 1 ? `Downloading ${files[0].name}` : `Downloading ${files.length} files`) }
}
export async function addTorrent (source, name) {
  if (await call('addTorrent', source)) { sfx('grab'); toast(name ? `Downloading ${name}` : 'Torrent added'); return true }
}
export async function grab (r) {
  if (await call('grab', r.id)) { sfx('grab'); toast(`Downloading ${r.title}`) }
}
export async function shareFiles (files, shared) {
  await call('shareFiles', { roots: files.map(f => f.root), shared })
  toast(files.length === 1 ? `${shared ? 'Sharing' : 'Stopped sharing'} ${files[0].name}` : `${shared ? 'Sharing' : 'Stopped sharing'} ${files.length} files`)
}
export async function like (roots, on = !roots.every(r => liked.value.has(r))) {
  sfx(on ? 'on' : 'off')
  await call('like', { roots, on })
}
export async function addToPlaylist (list, roots) {
  const n = await call('addToPlaylist', { id: list.id, roots })
  if (n !== undefined) toast(n ? `Added ${n === 1 ? '' : n + ' files '}to ${list.name}` : `Already in ${list.name}`)
}
export async function openLink (link) {
  if (/^ghostwire:/i.test(link)) { if (await call('openLink', link)) { sfx('grab'); view.value = 'transfers'; return true } } else if (await addTorrent(link)) { view.value = 'transfers'; return true }
}

export async function browse (id, handle) {
  sfx('key')
  view.value = 'people'
  browsing.value = { id, handle, items: [], loading: true }
  try {
    const r = await window.gw.call('browse', id)
    if (browsing.value?.id === id) browsing.value = { ...r, loading: false }
  } catch (err) { if (browsing.value?.id === id) browsing.value = { id, handle, items: [], loading: false, error: err.message } }
}

export async function attach (file) {
  const at = channel.value
  try { const p = await prepare(file); if (channel.value === at) attached.value = p } catch (err) { toast(err.message, 'error') }
}

export function openChannel (key) {
  if (key !== channel.value) { answering.value = null; attached.value = null }
  channel.value = key
  view.value = 'chat'
  const { [key]: _, ...rest } = unread.value
  unread.value = rest
  if (pinged.value[key]) { const { [key]: _p, ...others } = pinged.value; pinged.value = others }
}

export const checkUpdates = () => attempt(() => window.gw.updates('check'))
export const installUpdate = () => attempt(() => window.gw.updates('install'))
function onUpdates (u) {
  if (u.found && u.found.version !== updates.value.found?.version && view.value !== 'update') toast(`Ghostwire ${u.found.version} is out. See Settings.`)
  updates.value = u
}

// ---- engine -> UI ------------------------------------------------------------------

function onTick (t) {
  if (!t) return
  batch(() => {
    online.value = t.online
    peers.value = t.peers; transfers.value = t.transfers; torrents.value = t.torrents
    rates.value = { down: t.down, up: t.up, swarm: t.swarm, session: t.session, stats: t.stats }
  })
}
function addChat (kind, key, m) {
  const box = chat.value[kind]
  chat.value = { ...chat.value, [kind]: { ...box, [key]: [...(box[key] || []).slice(-299), m] } }
  if (m.from === me.value) return
  if (view.value !== 'chat' || channel.value !== key || !document.hasFocus()) {
    unread.value = { ...unread.value, [key]: (unread.value[key] || 0) + 1 }
    const toMe = m.at?.some(p => p.id === me.value) || (m.re && (box[key] || []).some(x => x.id === m.re && x.from === me.value))
    if (toMe) pinged.value = { ...pinged.value, [key]: true }
    if (kind === 'dms' || toMe || m.text.toLowerCase().includes(config.value.handle.toLowerCase())) sfx('message')
  }
}
const PUSH = {
  tick: onTick,
  config: c => { config.value = c; applySound() },
  library: l => { library.value = l },
  scan: s => { scan.value = s },
  peers: p => { if (p.length > peers.value.length) sfx('peer'); peers.value = p },
  transfers: t => { transfers.value = t },
  torrents: t => { torrents.value = t },
  results: addHits,
  room: m => addChat('rooms', m.room, m),
  dm: m => addChat('dms', m.with, m),
  edit: m => { const { rooms } = chat.value; chat.value = { ...chat.value, rooms: { ...rooms, [m.room]: (rooms[m.room] || []).map(x => x.id === m.id ? m : x) } } },
  picture: root => { pictures.value = new Set(pictures.value).add(root) },
  party: p => { party.value = p },
  shelf: s => { shelf.value = s },
  streams: s => { streams.value = s },
  upload: u => { lastUpload.value = { ...u, at: Date.now() } },
  done: d => { sfx('done'); finished(d.name) },
  notice: n => toast(n.text, n.level),
  window: w => { maximized.value = w.max },
  links: () => takeLinks(),
  updates: onUpdates,
  restarted: () => { toast('The network engine restarted', 'warn'); load() }
}
async function takeLinks () {
  for (const l of await window.gw.links()) { if (l.torrent) { if (await addTorrent(l.torrent, l.name)) view.value = 'transfers' } else await openLink(l.link) }
}
async function load () {
  const b = await window.gw.call('boot')
  batch(() => {
    me.value = b.id; config.value = b.config; library.value = b.library; scan.value = b.scan; chat.value = b.chat; pictures.value = new Set(b.pictures); party.value = b.party || { list: [], tuned: null }; shelf.value = b.shelf
    onTick(b.tick)
  })
  applySound()
}
export async function init () {
  window.gw.onPush((name, data) => PUSH[name]?.(data))
  const i = await window.gw.info()
  info.value = i; maximized.value = i.max
  await load()
  updates.value = await window.gw.updates()
  ready.value = true
}
export const onReady = () => { if (config.value.onboarded) takeLinks() }

// ---- library helpers ------------------------------------------------------------------
export const tracks = computed(() => library.value.items.filter(f => f.kind === 'audio' && playable(f)))
