import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, protocol, screen, session, shell, Tray, utilityProcess, clipboard } from 'electron'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { Updater, DOWNLOADS } from './updater.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..', '..')
const UI = path.join(ROOT, 'dist-ui')
const isMac = process.platform === 'darwin'

// Set by src/shell/boot.js, which decides which version of this file runs.
const { versions, version, works, relaunch, engine: engineFile } = globalThis.ghostwire

protocol.registerSchemesAsPrivileged([{ scheme: 'gw', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

let win = null
let tray = null
let quitting = false
let started = false
let config = {}
const waitingLinks = []

// ---- engine process ---------------------------------------------------------

let engine = null
let nextId = 1
let restarts = 0
const calls = new Map()
const engineDir = () => path.join(app.getPath('userData'), 'engine')

function startEngine () {
  const opts = { dir: engineDir(), defaultDownloads: process.env.GHOSTWIRE_DOWNLOADS || path.join(app.getPath('downloads'), 'Ghostwire') }
  if (process.env.GHOSTWIRE_BOOTSTRAP) opts.bootstrap = JSON.parse(process.env.GHOSTWIRE_BOOTSTRAP)
  engine = utilityProcess.fork(engineFile, [JSON.stringify(opts), ROOT], { serviceName: 'Ghostwire Engine', stdio: 'inherit' })
  engine.on('message', m => {
    if (m.push) {
      if (m.push === 'config') onConfig(m.data)
      if (m.push === 'done') notifyDone(m.data)
      win?.webContents.send('push', m.push, m.data)
    } else if (m.id) {
      const c = calls.get(m.id)
      calls.delete(m.id)
      if (m.error) c?.reject(new Error(m.error)); else c?.resolve(m.value)
    }
  })
  engine.on('exit', code => {
    for (const c of calls.values()) c.reject(new Error('The network engine restarted. Try again.'))
    calls.clear()
    if (quitting) return
    console.error('[main] engine exited with', code)
    if (restarts++ < 5) setTimeout(() => { startEngine(); win?.webContents.send('push', 'restarted', null) }, 800)
  })
}

function call (method, args, internal = false) {
  return new Promise((resolve, reject) => {
    const id = nextId++
    calls.set(id, { resolve, reject })
    engine.postMessage({ id, method, args, internal })
  })
}

// ---- gw:// serves the interface, plus music, videos and cover art ----------------

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.json': 'application/json', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime' }

async function serve (req) {
  const u = new URL(req.url)
  const p = decodeURIComponent(u.pathname)
  if (u.host !== 'app') return new Response(null, { status: 404 })
  if (p.startsWith('/media/')) {
    const ref = p.slice(7)
    const from = await call('source', [ref], true)
    return !from ? new Response(null, { status: 404 }) : from.path ? sendRange(req, from.path) : sendArriving(req, ref, from)
  }
  if (p.startsWith('/picture/')) {
    const file = await call('picture', [p.slice(9)], true)
    return file ? sendRange(req, file) : new Response(null, { status: 404 })
  }
  if (p.startsWith('/art/')) {
    const art = await call('art', [p.slice(5)], true).catch(() => null)
    return art ? new Response(art.data, { headers: { 'content-type': art.type, 'cache-control': 'max-age=3600' } }) : new Response(null, { status: 404 })
  }
  const file = path.join(UI, path.normalize(p === '/' ? '/index.html' : p))
  if (!file.startsWith(UI + path.sep)) return new Response(null, { status: 403 })
  try {
    return new Response(await fsp.readFile(file), { headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' } })
  } catch { return new Response(null, { status: 404 }) }
}

/** Range support is what makes seeking work. */
async function sendRange (req, file) {
  let size
  try { size = (await fsp.stat(file)).size } catch { return new Response(null, { status: 404 }) }
  return ranged(req, size, file, (start, end) => {
    const stream = fs.createReadStream(file, { start, end })
    stream.on('error', () => {})
    return Readable.toWeb(stream)
  })
}

/** The same for a file that is still downloading. The engine fetches the part being played first. */
function sendArriving (req, ref, { size, name }) {
  return ranged(req, size, name, (at, end) => {
    let on = true
    return new ReadableStream({
      async pull (c) {
        try {
          const data = await call('piece', [{ ref, start: at, end }], true)
          if (!on) return
          at += data.byteLength
          c.enqueue(new Uint8Array(data))
          if (at > end) c.close()
        } catch (err) { if (on) c.error(err) }
      },
      cancel () { on = false }
    }, { highWaterMark: 1 })
  })
}

function ranged (req, size, name, body) {
  const type = MIME[path.extname(name).toLowerCase()] || 'application/octet-stream'
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '')
  let start = 0; let end = size - 1
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])) } else start = Math.max(0, size - Number(m[2]))
    if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
  }
  const headers = { 'content-type': type, 'content-length': String(end - start + 1), 'accept-ranges': 'bytes' }
  if (m) headers['content-range'] = `bytes ${start}-${end}/${size}`
  return new Response(body(start, end), { status: m ? 206 : 200, headers })
}

// ---- window -----------------------------------------------------------------------

const boundsFile = () => path.join(app.getPath('userData'), 'window.json')

function createWindow () {
  let saved = {}
  try { saved = JSON.parse(fs.readFileSync(boundsFile(), 'utf8')) } catch {}
  const area = screen.getPrimaryDisplay().workAreaSize
  const visible = Number.isFinite(saved.x) && screen.getAllDisplays().some(d => saved.x >= d.bounds.x - 50 && saved.x < d.bounds.x + d.bounds.width - 100 && saved.y >= d.bounds.y - 10 && saved.y < d.bounds.y + d.bounds.height - 100)
  win = new BrowserWindow({
    width: saved.width || Math.min(1320, area.width - 40),
    height: saved.height || Math.min(860, area.height - 40),
    ...(visible ? { x: saved.x, y: saved.y } : {}),
    minWidth: 980, minHeight: 640,
    frame: false, show: false, backgroundColor: '#0c0d0f',
    icon: isMac ? undefined : path.join(ROOT, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(HERE, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: true, autoplayPolicy: 'no-user-gesture-required' }
  })
  // 'ready-to-show' avoids a white flash, but never let a stalled page leave people with no window.
  const reveal = () => { clearTimeout(fallback); if (!win || win.isVisible()) return; if (process.env.GHOSTWIRE_BACKGROUND) win.showInactive(); else win.show() }
  const fallback = setTimeout(reveal, 3000)
  win.once('ready-to-show', reveal)
  win.on('close', e => {
    fs.writeFileSync(boundsFile(), JSON.stringify(win.getNormalBounds()))
    if (!quitting && config.closeToTray) { e.preventDefault(); win.hide() }
  })
  win.on('closed', () => { clearTimeout(fallback); win = null })
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, () => win.webContents.send('push', 'window', { max: win.isMaximized() || win.isFullScreen() }))
  win.webContents.setWindowOpenHandler(({ url }) => { openWeb(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', e => { if (e.url !== 'gw://app/') e.preventDefault() })
  win.loadURL('gw://app/')
}

function showWindow () {
  // A link can arrive while the app is still starting; startup opens the window itself.
  if (!started) return
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function openWeb (url) { if (/^https?:\/\//i.test(url)) shell.openExternal(url) }

function onConfig (c) {
  const before = config
  config = c
  if (c.closeToTray && !tray) {
    const img = nativeImage.createFromPath(path.join(ROOT, 'assets', isMac ? 'trayTemplate.png' : 'tray.png'))
    tray = new Tray(img)
    tray.setToolTip('Ghostwire')
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Ghostwire', click: showWindow }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }]))
    tray.on('click', () => { if (!isMac) showWindow() })
  } else if (!c.closeToTray && tray) { tray.destroy(); tray = null }
  // Taking over magnet: links replaces another torrent app, so it is strictly opt-in.
  if (app.isPackaged && before.magnets !== undefined && before.magnets !== c.magnets) {
    if (c.magnets) app.setAsDefaultProtocolClient('magnet'); else app.removeAsDefaultProtocolClient('magnet')
  }
}

function notifyDone ({ name }) {
  if (config.notify === false || win?.isFocused() || !Notification.isSupported()) return
  const n = new Notification({ title: 'Download finished', body: name, silent: true })
  n.on('click', showWindow)
  n.show()
}

// ---- updates ----------------------------------------------------------------------------

const updater = new Updater({ versions, version, fetch: (url, opts) => net.fetch(url, opts), onChange: s => win?.webContents.send('push', 'updates', s), ...(!app.isPackaged && process.env.GHOSTWIRE_UPDATES ? JSON.parse(process.env.GHOSTWIRE_UPDATES) : {}) })
// Nothing goes online before setup is finished, and copies run from source are updated with git.
const lookForUpdates = () => { if (app.isPackaged && config.onboarded && config.updates !== false) updater.check() }

// ---- links and .torrent files opened from outside ------------------------------------

function openExternal (arg) {
  if (/^(magnet:\?|ghostwire:\/\/)/i.test(arg)) waitingLinks.push({ link: arg })
  else if (/\.torrent$/i.test(arg)) {
    try { waitingLinks.push({ torrent: fs.readFileSync(arg), name: path.basename(arg) }) } catch { return }
  } else return
  showWindow()
  win?.webContents.send('push', 'links', null)
}
app.on('open-url', (e, url) => { e.preventDefault(); app.whenReady().then(() => openExternal(url)) })
app.on('open-file', (e, file) => { e.preventDefault(); app.whenReady().then(() => openExternal(file)) })
app.on('second-instance', (_e, argv) => { showWindow(); argv.slice(1).forEach(openExternal) })

// ---- IPC ---------------------------------------------------------------------------------

function handle (name, fn) {
  ipcMain.handle(name, async (e, ...args) => {
    if (e.senderFrame?.origin !== 'gw://app') throw new Error('blocked')
    try { return { value: await fn(...args) } } catch (err) { return { error: err.message } }
  })
}
handle('call', (method, ...args) => call(String(method), args))
handle('links', () => waitingLinks.splice(0))
handle('pick', async kind => {
  const props = { folder: ['openDirectory', 'createDirectory'], torrent: ['openFile', 'multiSelections'], seed: isMac ? ['openFile', 'openDirectory'] : ['openFile'], seedFolder: ['openDirectory'] }[kind]
  if (!props) return null
  const r = await dialog.showOpenDialog(win, { properties: props, filters: kind === 'torrent' ? [{ name: 'Torrents', extensions: ['torrent'] }] : undefined })
  if (r.canceled) return null
  return kind === 'torrent' ? Promise.all(r.filePaths.map(f => fsp.readFile(f))) : r.filePaths[0]
})
// Only ever reveals a file in Finder/Explorer. Downloads are never launched from here.
handle('reveal', async what => {
  const p = await call('place', [what], true)
  if (!p) throw new Error('That file is not on this computer any more')
  if (fs.existsSync(p) && what.kind !== 'folder') return shell.showItemInFolder(p)
  await shell.openPath(config.downloadDir || path.dirname(p))
})
handle('copy', text => clipboard.writeText(String(text)))
handle('paste', () => clipboard.readText())
handle('web', openWeb)
handle('info', () => ({ version, platform: process.platform, max: !!win && (win.isMaximized() || win.isFullScreen()) }))
handle('updates', async act => {
  if (act === 'check') await updater.check()
  if (act === 'install') {
    if (!updater.state.found?.easy) openWeb(DOWNLOADS)
    else if (await updater.install()) { relaunch(); app.quit() }
  }
  return updater.state
})
// The interface is up and the engine answers, so this version is worth keeping.
handle('works', works)
handle('window', act => {
  if (act === 'min') win.minimize()
  if (act === 'max') win.isFullScreen() ? win.setFullScreen(false) : win.isMaximized() ? win.unmaximize() : win.maximize()
  if (act === 'close') win.close()
})

// ---- lifecycle ------------------------------------------------------------------------------

app.whenReady().then(async () => {
  protocol.handle('gw', req => serve(req).catch(err => { console.error('[gw]', err.message); return new Response(null, { status: 500 }) }))
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen')) // for videos
  if (isMac && !app.isPackaged) app.dock?.setIcon(path.join(ROOT, 'assets', 'icon.png'))
  if (app.isPackaged) app.setAsDefaultProtocolClient('ghostwire')
  Menu.setApplicationMenu(isMac
    ? Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
      { role: 'windowMenu' }
    ])
    : null)
  startEngine()
  // Tray and link settings are nice to have; the window must open even if the engine can't answer.
  await Promise.race([call('boot', []).then(b => onConfig(b.config)), new Promise(resolve => setTimeout(resolve, 5000))]).catch(err => console.error('[main]', err.message))
  started = true
  createWindow()
  process.argv.slice(1).forEach(openExternal)
  app.on('activate', showWindow)
  setTimeout(lookForUpdates, 15000)
  setInterval(lookForUpdates, 12 * 3600000)
})

app.on('window-all-closed', () => { if (!config.closeToTray) app.quit() })
app.on('before-quit', e => {
  if (quitting) return
  quitting = true
  if (!engine?.pid) return
  // Let the engine save partial downloads and say goodbye to peers.
  e.preventDefault()
  const finish = () => app.exit(0)
  const timer = setTimeout(finish, 5000)
  engine.on('message', m => { if (m.stopped) { clearTimeout(timer); finish() } })
  engine.once('exit', finish)
  engine.postMessage({ method: '$stop' })
  if (win) { fs.writeFileSync(boundsFile(), JSON.stringify(win.getNormalBounds())); win.hide() }
})
