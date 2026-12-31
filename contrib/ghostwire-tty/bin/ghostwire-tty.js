#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import util from 'node:util'
import readline from 'node:readline/promises'
import { Engine } from '../../../src/engine/engine.js'
import { shareProblem } from '../../../src/engine/util.js'
import { Client } from '../src/client.js'
import { Terminal } from '../src/term.js'
import { lock, defaultDir, guiDir, expand, realFolder } from '../src/profile.js'
import { setUtf8, show, said, bytes, count } from '../src/text.js'

const USAGE = `ghostwire-tty: a terminal client for the Ghostwire network

  --data DIR         Keep the profile here (default ~/.ghostwire-tty)
  --gui-profile      Use the desktop app's identity, friends and shares. Quit that app first
  --headless         No screen: just share files and log what happens
  --handle NAME      Set up without questions, under this name
  --share DIR        Share this folder (can be repeated)
  --share-downloads  With --handle: also share what you download
  --utf8             Show accents and other alphabets (default is plain ASCII)
  --mono             No color. NO_COLOR works too
  --bell             Beep for direct messages and mentions
  --upnp             Let torrents ask your router to open a port (default is not to)
  --no-discovery     No torrent DHT, trackers or local discovery
  --help
`
const die = msg => { console.error(msg); process.exit(1) }

let opt
try {
  const b = { type: 'boolean' }
  opt = util.parseArgs({ options: { data: { type: 'string' }, 'gui-profile': b, headless: b, handle: { type: 'string' }, share: { type: 'string', multiple: true }, 'share-downloads': b, utf8: b, mono: b, bell: b, upnp: b, 'no-discovery': b, help: b } }).values
} catch (err) { die(`${err.message}\n\n${USAGE}`) }
if (opt.help) { console.log(USAGE); process.exit(0) }
if (opt.data && opt['gui-profile']) die('Use --data or --gui-profile, not both.')
const tty = process.stdin.isTTY && process.stdout.isTTY
if (!opt.headless && (!tty || process.env.TERM === 'dumb')) die('This needs a real terminal. Use --headless to share files without one.')
setUtf8(opt.utf8)

const dir = opt['gui-profile'] ? guiDir() : opt.data ? expand(opt.data) : defaultDir()
if (opt['gui-profile'] && !fs.existsSync(path.join(dir, 'config.json'))) die(`No desktop profile at ${dir}`)
let unlock
try { unlock = lock(dir) } catch (err) { die(err.message) }
process.on('exit', unlock)

const nat = { natUpnp: !!opt.upnp, natPmp: !!opt.upnp }
const engine = new Engine({
  dir,
  defaultDownloads: process.env.GHOSTWIRE_DOWNLOADS || path.join(os.homedir(), 'Downloads', 'Ghostwire'),
  bootstrap: process.env.GHOSTWIRE_BOOTSTRAP ? JSON.parse(process.env.GHOSTWIRE_BOOTSTRAP) : undefined,
  torrentOpts: opt['no-discovery'] ? { ...nat, dht: false, lsd: false, tracker: false } : nat
})

let folders
try {
  folders = (opt.share || []).map(realFolder)
  for (const f of folders) { const bad = shareProblem(f); if (bad) throw new Error(`${f}: ${bad}`) }
} catch (err) { die(err.message) }

if (!engine.config.onboarded) {
  if (opt.handle) await setup({ handle: opt.handle, folders, shareDownloads: !!opt['share-downloads'] })
  else if (tty) await questions()
  else die('First run: give --handle NAME, and --share DIR for each folder to share.')
} else for (const f of folders) engine.api.addFolder({ path: f, shared: true })

// onboard() also starts the network, which can take a while. Save the answers now, connect later.
async function setup ({ handle, folders, shareDownloads }) {
  const start = engine.start
  engine.start = async () => {}
  try { await engine.api.onboard({ handle, folders, shareDownloads }) } finally { engine.start = start }
}

async function questions () {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  rl.on('close', () => { if (!engine.config.onboarded) { console.log(); process.exit(0) } })
  const picked = [...folders]
  console.log('\nWelcome to the wire.\n\nAnyone on the network can see and download what you share, and people you\nconnect to can see your IP address. Only share what you have the right to share.\nNothing connects until you finish these questions.\n')
  let handle = ''
  while (!handle.trim()) handle = await rl.question('Pick a handle: ')
  for (;;) {
    const p = (await rl.question(`Folder to share (Enter ${picked.length ? 'when done' : 'to skip'}): `)).trim()
    if (!p) break
    try {
      const f = realFolder(p); const bad = shareProblem(f)
      if (bad) throw new Error(bad)
      picked.push(f); console.log(`  Sharing ${f}`)
    } catch (err) { console.log('  ' + (err.code === 'ENOENT' ? 'There is no folder there.' : err.message)) }
  }
  const yes = await rl.question(`Also share what you download, from ${engine.config.downloadDir}? (y/N) `)
  await setup({ handle, folders: picked, shareDownloads: /^y/i.test(yes.trim()) })
  rl.close()
}

let term = null; let client = null; let stopping = false
async function quit (code = 0) {
  if (stopping) process.exit(code || 1) // asked twice: don't wait
  stopping = true
  term?.stop()
  if (!opt.headless) process.stdout.write('Saving and saying goodbye.\n')
  await Promise.race([engine.stop().catch(() => {}), new Promise(resolve => setTimeout(resolve, 5000))])
  process.exit(code)
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => quit())

// Libraries print to the console, which would scribble on the screen.
const logFile = path.join(dir, 'tty.log')
const stamp = (...a) => new Date().toISOString() + ' ' + show(util.format(...a)) + '\n'
const log = opt.headless ? (...a) => process.stdout.write(stamp(...a)) : (...a) => { try { fs.appendFileSync(logFile, stamp(...a), { mode: 0o600 }) } catch {} }
if (!opt.headless) { try { fs.rmSync(logFile, { force: true }) } catch {} }
for (const k of ['log', 'info', 'warn', 'error', 'debug']) console[k] = log
// Same rule as the desktop app's engine: one bad socket must not take everything down.
process.on('uncaughtException', err => log('error', err?.stack || err))
process.on('unhandledRejection', err => log('error', err?.stack || err))

if (opt.headless) {
  let sharing = ''
  engine.on('push', (name, d) => {
    if (name === 'notice') log(d.level, d.text)
    if (name === 'done') log('finished', d.name)
    if (name === 'room') log(d.room, `<${d.handle}#${d.from.slice(0, 4)}>`, said(d))
    if (name === 'dm' && d.from !== engine.id) log('dm', `<${d.handle}#${d.from.slice(0, 4)}>`, said(d))
    if (name === 'library' && !engine.library.scan.active) { const t = d.totals; const s = `sharing ${count(t.files, 'file')}, ${bytes(t.bytes)}`; if (s !== sharing) log(sharing = s) }
  })
  const seen = new Set()
  setInterval(() => {
    const now = new Map((engine.net?.list() || []).map(p => [p.id, p]))
    for (const [id, p] of now) if (!seen.has(id)) { seen.add(id); log('linked', `${p.handle}#${id.slice(0, 4)}`) }
    for (const id of seen) if (!now.has(id)) { seen.delete(id); log('left', `#${id.slice(0, 4)}`) }
  }, 1000)
  log('profile', dir); log('your id', engine.id)
} else {
  term = new Terminal({ mono: opt.mono || !!process.env.NO_COLOR })
  let timer = null
  const draw = () => { timer = null; term.draw(client.render(term.cols, term.rows)) }
  const redraw = () => { timer ??= setTimeout(draw, 30) }
  client = new Client(engine, { redraw, quit, bell: () => { if (opt.bell) term.bell() } })
  term.start({ onKey: (s, k) => client.key(s, k), onPaste: s => client.paste(s), onResize: redraw })
  redraw()
}
engine.start().catch(err => { log('error', err.stack); client?.say('Network failed to start: ' + err.message, 'bad'); client?.redraw() })
