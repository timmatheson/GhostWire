// Drives the real app with Playwright against two throwaway peers on a private local DHT.
// Usage: npm run test:ui [-- path/to/packaged/binary] [--walk | --reopen]   (no flag runs both)
// --part=chat, --part=media or --part=looks walks through one part, so they can run side by side.
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import http from 'node:http'
import createTestnet from 'hyperdht/testnet.js'
import { Engine } from '../src/engine/engine.js'

const require = createRequire(import.meta.url)
const flags = process.argv.slice(2).filter(a => a.startsWith('--')); const bin = process.argv.slice(2).find(a => !a.startsWith('--'))
const walk = !flags.includes('--reopen'); const reopen = !flags.includes('--walk')
const shots = path.resolve('test-output'); await fs.mkdir(shots, { recursive: true })
const base = await fs.mkdtemp(path.join(os.tmpdir(), 'gw-ui-'))
const part = flags.find(f => f.startsWith('--part='))?.slice(7)
const PARTS = { 'ghost quotes': 'looks', torrent: 'chat', 'stop sharing': 'chat', 'library plays': 'chat', people: 'chat', chat: 'chat', 'listening party': 'chat', 'album art': 'media', lyrics: 'media', stream: 'media', 'watch party': 'media', skins: 'looks', small: 'looks', cracktro: 'looks', 'interface sounds': 'looks' }
const step = async (name, fn) => {
  const mine = Object.entries(PARTS).find(([k]) => name.startsWith(k) || (k === 'torrent' && name.includes('torrent')))?.[1]
  if (part && mine && mine !== part) return
   const t = Date.now(); await fn(); console.log(`✔ ${name} (${Date.now() - t}ms)`) }
const until = async fn => { for (let i = 0; i < 200; i++) { if (await fn()) return; await new Promise(resolve => setTimeout(resolve, 50)) } throw new Error('timed out: ' + fn) }
const until2 = async fn => { let v; await until(async () => (v = await fn())); return v }
const TORRENT = { dht: false, lsd: false, natUpnp: false, natPmp: false, tracker: false }

const HASH = 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a'
const attr = o => Object.entries(o).map(([k, v]) => `<torznab:attr name="${k}" value="${v}"/>`).join('')
const indexer = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  if (u.searchParams.get('apikey') !== 'k3y') return res.end('<error code="100" description="Invalid API Key"/>')
  res.end(u.searchParams.get('t') === 'caps' ? '<caps></caps>' : '<rss><channel>' + [['debian-13.2.0-amd64-netinst.iso', 4000, 700e6, 812], ['Night of the Living Dead (1968) 1080p', 2000, 4.1e9, 230], ['Nine Inch Nails - Ghosts I-IV (CC BY-NC-SA) FLAC', 3000, 1.2e9, 96], ['Big Buck Bunny 4K', 2000, 640e6, 71]].map(([t, c, n, s], i) => `<item><title>${t}</title><link>magnet:?xt=urn:btih:${HASH.slice(0, -1)}${i}</link><pubDate>${new Date(Date.now() - i * 9e9).toUTCString()}</pubDate>${attr({ category: c, size: n, seeders: s, peers: s + 9 })}</item>`).join('') + '</channel></rss>')
}).listen(0, '127.0.0.1')
const testnet = await createTestnet(3)
let failed; let env
if (walk) {
const SONGS = [['Nightline', 'Static Bloom', 'Low Orbit', 220], ['Nightline', 'Copper Rain', 'Low Orbit', 165], ['Vela Sato', 'Dial Tone Heart', 'Soft Carrier', 277], ['Vela Sato', 'Handshake', 'Soft Carrier', 330], ['The Parity Bits', 'Checksum Love', 'Even / Odd', 196]]
async function peer (name, songs, status) {
  const dl = path.join(base, name, 'Music')
  for (const [artist, title, album, f] of songs) {
    const dir = path.join(dl, `${artist} - ${album.replace('/', '-')}`); await fs.mkdir(dir, { recursive: true })
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `aevalsrc='0.25*sin(2*PI*${f}*t)*(0.5+0.5*sin(2*PI*2*t))+0.15*sin(2*PI*${f * 3}*t)*abs(sin(2*PI*4*t))+0.05*random(0)':d=24`, '-metadata', `artist=${artist}`, '-metadata', `title=${title}`, '-metadata', `album=${album}`, '-b:a', '256k', path.join(dir, `${title}.mp3`)])
    if (title === 'Static Bloom') { // one with a cover inside
      const f = path.join(dir, title + '.mp3'); const pic = path.join(base, name + '.jpg'); const out = path.join(base, name + '.mp3')
      if (name !== 'crashtest') continue
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'mandelbrot=s=600x600', '-frames:v', '1', pic]); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', f, '-i', pic, '-map', '0:a', '-map', '1:v', '-c', 'copy', '-id3v2_version', '3', '-disposition:v', 'attached_pic', out]); await fs.rename(out, f)
    }
  }
  const e = new Engine({ dir: path.join(base, name, 'data'), defaultDownloads: dl, bootstrap: testnet.bootstrap, torrentOpts: TORRENT })
  e.config.status = status
  await e.api.onboard({ handle: name, shareDownloads: true })
  return e
}
const [ana, kit] = await Promise.all([peer('crashtest', SONGS.slice(0, 4), 'digitizing the tape shelf'), peer('zerocool99', SONGS.slice(1), 'seeding all night')])

env = { ...process.env, GHOSTWIRE_DATA: path.join(base, 'me'), GHOSTWIRE_DOWNLOADS: path.join(base, 'dl'), GHOSTWIRE_BOOTSTRAP: JSON.stringify(testnet.bootstrap), GHOSTWIRE_BACKGROUND: '1' }
delete env.ELECTRON_RUN_AS_NODE
const app = await _electron.launch(bin ? { executablePath: bin, env } : { executablePath: require('electron'), args: ['.'], env })
const page = await app.firstWindow()
page.setDefaultTimeout(12000)
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error' && !/archive\.org|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()) })
// CLEAN_SHOTS=1 leaves the pop-up notices out, for pictures in the README and on the website.
const shot = name => page.screenshot({ timeout: 40000, path: path.join(shots, name + '.png'), style: process.env.CLEAN_SHOTS ? '.toasts { visibility: hidden }' : '' })
const nav = name => page.locator('.keypad .cap', { hasText: name }).click()
try {
  await step('boot screen', async () => { await page.locator('.boot pre').waitFor(); await page.waitForTimeout(900); await shot('01-boot') })
  await step('nothing connects before setup', async () => { await page.locator('.onboard h1').waitFor(); await page.waitForTimeout(500); assert.equal(ana.net.peers.has(await page.evaluate(() => window.__gw.state.me.value)), false); await shot('02-setup') })
  await step('setup and connect', async () => {
    await page.fill('.onboard input[maxlength="24"]', 'acidburn'); await page.click('text=Jack in')
    await page.waitForFunction(() => window.__gw.state.peers.value.length === 2); await page.waitForTimeout(700); await shot('03-home')
    // Drawing the hologram is most of the work, and only one part is about looks.
    if (part === 'media') await page.evaluate(() => window.__gw.state.setting({ motion: false }))
  })
  await step('ghost quotes fit', async () => {
    await page.locator('.says q').waitFor(); await page.waitForTimeout(300); await shot('03b-quote')
    const cut = await page.evaluate(() => [...document.querySelectorAll('.panel, .deck, .deck .legend, .panel .btn, .says')].filter(e => { const r = e.getBoundingClientRect(); const p = (e.parentElement.closest('.panel, .deck, .case')).getBoundingClientRect(); return r.right > p.right + 1 || r.bottom > p.bottom + 1 }).map(e => e.className)); assert.deepEqual(cut, [], 'nothing is cut off')
    for (let i = 0; i < 14; i++) {
      const over = await page.evaluate(() => { const a = document.querySelector('.says'); const r = a.getBoundingClientRect(); const p = document.querySelector('.prompt').getBoundingClientRect(); return r.bottom > p.top && r.right > p.left ? a.textContent : '' }); assert.equal(over, '', 'quote clear of the search bar')
      await page.click('.says')
    }
  })
  await step('search merges sources', async () => {
    await page.fill('#q', 'nightline'); await page.press('#q', 'Enter')
    await page.locator('.tr:not(.th)').nth(1).waitFor(); assert.equal(await page.locator('.tr:not(.th)').count(), 2)
    await page.fill('#q', 'mp3'); await page.press('#q', 'Enter'); await page.waitForFunction(() => window.__gw.state.search.value.hits.length === 5); await page.waitForTimeout(200); await shot('04-search')
  })
  await step('download by keyboard and by button', async () => {
    await page.locator('.tr:not(.th)').first().click(); await page.locator('.table').press('ControlOrMeta+a'); await page.locator('.bar .btn.hot').click()
    await page.waitForFunction(() => window.__gw.state.transfers.value.filter(t => t.state === 'done').length === 5)
    await nav('Transfers'); await page.waitForTimeout(300); await shot('05-transfers')
  })
  await step('add a torrent source, search it, download', async () => {
    await nav('Search'); await page.locator('.tabs button', { hasText: 'Torrents' }).click(); await shot('05b-no-sources')
    await page.click('text=Add a torrent source'); await page.fill('dialog input >> nth=0', `http://127.0.0.1:${indexer.address().port}/api`)
    await page.click('dialog button[type=submit]'); await page.locator('dialog .err', { hasText: 'Invalid API Key' }).waitFor()
    await page.fill('dialog input >> nth=1', 'k3y'); await page.fill('dialog input >> nth=2', 'My indexers'); await shot('05c-add-source'); await page.click('dialog button[type=submit]')
    await page.locator('dialog').waitFor({ state: 'detached' })
    await page.fill('#q', 'free films'); await page.press('#q', 'Enter'); await page.locator('.tr:not(.th)').nth(3).waitFor(); await page.waitForTimeout(200); await shot('05d-torrents')
    await page.locator('.tr:not(.th) .btn').first().click(); await page.waitForFunction(() => window.__gw.state.torrents.value.length === 1)
    await page.locator('.tabs button', { hasText: 'SoundCloud' }).click(); await page.locator('.empty', { hasText: 'Connect' }).waitFor(); await shot('05e-soundcloud')
    await nav('Transfers'); await page.waitForTimeout(600); await shot('05f-transfers-wire')
    await nav('Search'); await page.click('text=Clear'); await page.waitForTimeout(600); await shot('05g-home-busy')
    await page.evaluate(() => window.gw.call('torrent', { hash: window.__gw.state.torrents.value[0].hash, act: 'remove' }))
  })
  await step('stop sharing one file', async () => {
    await nav('Library'); const cell = page.locator('.tr:not(.th) .link').first(); await cell.click(); await page.locator('.tr:not(.th) .link', { hasText: 'No' }).waitFor()
    await page.waitForFunction(() => window.__gw.state.library.value.totals.files === 4); await page.locator('.tr:not(.th) .link', { hasText: 'No' }).click(); await page.waitForFunction(() => window.__gw.state.library.value.totals.files === 5)
  })
  await step('library plays a track with sound', async () => {
    await nav('Library'); await page.locator('.tr:not(.th)').nth(4).waitFor()
    await page.locator('.tr:not(.th) .btn').first().click()
    await page.waitForFunction(() => window.__gw.player.position.value > 1.2)
    const seeked = await page.evaluate(async () => { window.__gw.player.seek(15); await new Promise(resolve => setTimeout(resolve, 700)); return window.__gw.player.position.value })
    assert.ok(seeked > 15 && seeked < 17, 'seek works: ' + seeked); await shot('06-library')
  })
  await step('people and browsing', async () => {
    await nav('People'); await page.waitForTimeout(1200); await shot('07-people')
    await page.locator('.person .btn', { hasText: 'Browse' }).first().click(); await page.locator('.tr:not(.th)').nth(3).waitFor(); await shot('08-browse')
  })
  await step('chat both ways', async () => {
    await nav('Chat'); ana.api.say({ room: '#lobby', text: 'anyone got the first Nightline tape? mine finally snapped' }); kit.api.say({ room: '#lobby', text: 'just put it up, 256k rip' })
    await page.locator('.msg').nth(1).waitFor(); await page.fill('.talk .prompt input:not([type=file])', 'grabbing it now, thank you <b>both</b>'); await page.press('.talk .prompt input:not([type=file])', 'Enter')
    await page.locator('.msg.me').waitFor(); await page.waitForTimeout(200); await shot('09-chat')
    assert.ok(ana.logs.data.rooms['#lobby'].some(m => m.text.includes('<b>both</b>')))
  })
  await step('chat: emoji, links, replies and pictures', async () => {
    const box = page.locator('.talk .prompt input:not([type=file])'); const says = t => page.locator('.msg', { hasText: t })
    await box.fill('nice  one'); await box.evaluate(i => i.setSelectionRange(5, 5)); await page.click('.emoji-key'); await page.locator('.emoji section button').nth(30).waitFor(); await page.waitForTimeout(200); await shot('09f-emoji')
    await page.keyboard.type('fire'); for (let i = 0; i < 3; i++) await page.locator('.emoji button[aria-label="fire"]').click(); assert.equal(await box.inputValue(), 'nice 🔥🔥🔥 one')
    await box.click(); await box.press('Enter'); await until(() => ana.logs.data.rooms['#lobby'].some(m => m.text === 'nice 🔥🔥🔥 one'))
    assert.equal(await page.locator('.emoji').count(), 1, 'the picker stays open'); await page.locator('.emoji button[aria-label="Close"]').click(); assert.equal(await page.locator('.emoji').count(), 0)
    await page.click('.emoji-key'); await box.press('Escape'); assert.equal(await page.locator('.emoji').count(), 0)

    await app.evaluate(({ shell }) => { globalThis.opened = []; shell.openExternal = async u => { globalThis.opened.push(u) } })
    await kit.api.say({ room: '#lobby', text: 'see http://example.com/a_(b), and (https://example.org/x?y=1&z=2). not javascript:alert(1)' })
    await says('see http').locator('a').nth(1).waitFor(); assert.equal(await says('see http').locator('a').count(), 2)
    for (const i of [0, 1]) await says('see http').locator('a').nth(i).click()
    assert.deepEqual(await app.evaluate(() => globalThis.opened), ['http://example.com/a_(b)', 'https://example.org/x?y=1&z=2']); assert.equal(page.url(), 'gw://app/')

    await says('anyone got').first().hover(); await says('anyone got').first().locator('.reply').click(); await page.locator('.pending', { hasText: 'crashtest' }).waitFor()
    await box.fill('dubbing you a copy'); await shot('09g-replying'); await box.press('Enter'); await says('dubbing').locator('.quote', { hasText: 'anyone got' }).waitFor()
    await until(() => ana.logs.data.rooms['#lobby'].some(m => m.text.startsWith('dubbing') && m.re)); assert.equal(await page.locator('.pending').count(), 0)
    await says('dubbing').locator('.quote').click(); await page.locator('.msg.flash', { hasText: 'anyone got' }).waitFor()

    // A photo with a location inside, pasted in: it arrives, smaller, without the location.
    await page.evaluate(async () => {
      const c = new OffscreenCanvas(3000, 1500); const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 3000, 1500); g.fillStyle = '#fd5'; g.fillRect(300, 300, 900, 900)
      const j = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer()); const note = new TextEncoder().encode('Exif\0\0SECRET-PLACE')
      const file = new File([j.slice(0, 2), new Uint8Array([0xff, 0xe1, 0, note.length + 2]), note, j.slice(2)], 'p.jpg', { type: 'image/jpeg' })
      const d = new DataTransfer(); d.items.add(file); document.querySelector('.talk .prompt input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))
    })
    await page.locator('.pending img').waitFor(); await box.press('Enter'); await page.locator('.msg.me .pic img').waitFor()
    const sent = await until2(() => ana.logs.data.rooms['#lobby'].find(m => m.img)); assert.deepEqual([sent.img.w, sent.img.h, sent.img.type], [2048, 1024, 'webp'])
    await ana.api.picture({ channel: '#lobby', id: sent.id }); assert.ok(!(await fs.readFile(ana.internal.picture(sent.img.root))).includes('SECRET-PLACE'))
    // One from a stranger waits for a click.
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x240:d=1:r=5', path.join(base, 'sleeve.gif')]); const data = new Uint8Array(await fs.readFile(path.join(base, 'sleeve.gif')))
    await kit.api.dm({ id: await page.evaluate(() => window.__gw.state.me.value), text: 'the sleeve', picture: data })
    await page.locator('.chan', { hasText: 'zerocool99' }).click(); await page.locator('.pic-off .btn').waitFor(); assert.equal(await page.locator('.pic').count(), 0); await shot('09h-picture-waiting')
    await page.locator('.pic-off .btn').click(); await page.waitForFunction(() => document.querySelector('.pic img')?.naturalWidth === 320); await page.click('.pic'); await page.locator('dialog .full').waitFor(); await page.waitForTimeout(200); await shot('09i-picture-open'); await page.keyboard.press('Escape'); await page.locator('dialog').waitFor({ state: 'detached' })
    await page.locator('.chan', { hasText: '#lobby' }).click()
  })
  await step('chat: mention someone, and be mentioned', async () => {
    const box = page.locator('.talk .prompt input:not([type=file])'); const mine = await page.evaluate(() => window.__gw.state.me.value)
    await box.fill(''); await box.pressSequentially('hey @'); await page.locator('.at-list [role=option]').nth(1).waitFor(); await shot('09j-mention-list')
    await box.press('ArrowDown'); await page.locator('.at-list [aria-selected=true]', { hasText: 'zerocool99' }).waitFor(); await box.press('Enter')
    assert.equal(await box.inputValue(), 'hey @zerocool99 '); await box.pressSequentially('and @cra'); await box.press('Tab'); await box.press('Enter')
    const m = await until2(() => ana.logs.data.rooms['#lobby'].find(x => x.text === 'hey @zerocool99 and @crashtest')); assert.deepEqual(m.at.map(p => p.id).sort(), [ana.id, kit.id].sort())
    assert.equal(await page.locator('.msg', { hasText: 'hey @zero' }).locator('.at').count(), 2)
    await page.locator('.chan', { hasText: 'zerocool99' }).click(); await kit.api.say({ room: '#lobby', text: 'nice find @acidburn', at: [{ id: mine, name: 'acidburn' }] })
    await page.locator('.chan b', { hasText: '@' }).waitFor(); await page.locator('.chan', { hasText: '#lobby' }).click(); await page.locator('.msg.ping .at.you').waitFor(); await shot('09k-mentioned'); assert.equal(await page.locator('.chan b').count(), 0)
  })
  await step('listening party: tune in, stay in sync on every tab, tune out', async () => {
    const song = [...ana.library.entries.values()].find(e => e.name === 'Dial Tone Heart.mp3') // the app has this one already
    ana.api.partyHost('#lobby'); ana.api.partyCast({ root: song.root, playing: true, pos: 2 })
    await page.locator('.party').waitFor(); await page.waitForTimeout(300); await shot('09b-party-offered')
    await page.locator('.deck .btn', { hasText: 'Tune in' }).click()
    const gap = () => page.evaluate(() => { const { party, player } = window.__gw; const p = party.tunedTo.value; return player.heard() - (p.pos + (Date.now() + window.__gw.state.party.value.tuned.offset - p.at) / 1000) })
    await page.waitForFunction(() => window.__gw.player.playing.value && window.__gw.player.position.value > 3); await page.waitForTimeout(3500)
    const near = await gap(); assert.ok(Math.abs(near) < 0.08, 'in sync: ' + near); await shot('09c-party-tuned')
    for (const v of ['Search', 'Transfers', 'Library', 'People', 'Settings', 'Chat']) { await nav(v); await page.waitForTimeout(250); assert.equal(await page.evaluate(() => window.__gw.player.playing.value), true, 'still playing on ' + v) }
    const later = await gap(); assert.ok(Math.abs(later) < 0.08, 'still in sync: ' + later); console.log(`   ${Math.round(near * 1000)}ms, then ${Math.round(later * 1000)}ms apart`)
    ana.api.partyCast({ root: song.root, playing: false, pos: 9 }); await page.waitForFunction(() => !window.__gw.player.playing.value)
    ana.api.partyCast({ root: song.root, playing: true, pos: 9 }); await page.waitForFunction(() => window.__gw.player.playing.value)
    await page.locator('.deck .btn', { hasText: 'Tune out' }).click(); await page.locator('.bay-empty').first().waitFor({ state: 'attached' }); assert.equal(await page.evaluate(() => window.__gw.player.playing.value), false); ana.api.partyEnd(); await page.locator('.party').waitFor({ state: 'detached' }); assert.equal(await page.locator('.toast', { hasText: 'over' }).count(), 0)
  })
  await step('album art, likes and playlists', async () => {
    await nav('Library'); const row = t => page.locator('.tr:not(.th)', { hasText: t })
    await row('Static Bloom').locator('.sleeve img').waitFor(); assert.equal(await page.locator('.sleeve.blank').count(), 4)
    await row('Handshake').locator('.love').click(); await row('Static Bloom').locator('.love').click(); await page.locator('.love.on').nth(1).waitFor(); await shot('16-library-art')
    await page.locator('.tabs button', { hasText: 'Liked' }).click(); await page.waitForFunction(() => document.querySelectorAll('.tr:not(.th)').length === 2); assert.match(await page.locator('.tr:not(.th)').first().textContent(), /Static Bloom/)
    await page.locator('.tabs button', { hasText: 'Music' }).click(); await row('Copper Rain').click({ button: 'right' }); await page.locator('.menu button', { hasText: 'Add to playlist' }).click(); await page.locator('.menu button', { hasText: 'New playlist' }).click()
    await page.fill('dialog input', 'Night drive'); await page.click('dialog button[type=submit]'); await page.locator('dialog').waitFor({ state: 'detached' })
    for (const t of ['Handshake', 'Checksum Love']) { await row(t).click(); await page.locator('.bar-acts .btn', { hasText: 'Add to playlist' }).click(); await page.locator('.menu button', { hasText: 'Night drive' }).click() }
    await page.locator('.tabs button', { hasText: 'Playlists' }).click(); const order = () => page.locator('.tr:not(.th) .name > span:last-child').allTextContents()
    await page.waitForFunction(() => document.querySelectorAll('.tr:not(.th)').length === 3); assert.deepEqual(await order(), ['Copper Rain', 'Handshake', 'Checksum Love'])
    await row('Checksum Love').click(); await page.locator('.bar-acts [aria-label="Move up"]').click(); await until(async () => (await order())[1] === 'Checksum Love'); await shot('17-playlist')
    await page.locator('.list-acts .btn.hot').click(); await page.waitForFunction(() => window.__gw.player.playing.value && window.__gw.player.queue.value.length === 3)
    assert.deepEqual(await page.evaluate(() => window.__gw.player.queue.value.map(t => t.title)), await order())
  })
  await step('lyrics follow the song', async () => {
    await fs.writeFile(path.join(base, 'dl', 'Static Bloom.lrc'), Array.from({ length: 16 }, (_, i) => `[00:${(i * 1.5).toFixed(2).padStart(5, '0')}]${['Static on the line', 'and the carrier starts to sing', 'I was dialing all night', 'just to hear the other end ring'][i % 4]}`).join('\n'))
    await page.locator('.tabs button', { hasText: 'Music' }).click(); await page.locator('.tr:not(.th)', { hasText: 'Static Bloom' }).locator('.btn').first().click()
    await page.locator('.deck [aria-label="Lyrics"]').click(); await page.locator('.synced button.on').waitFor(); await page.locator('.synced button').nth(8).click()
    await page.waitForFunction(() => window.__gw.player.position.value > 12 && document.querySelector('.synced .on') === document.querySelectorAll('.synced button')[8]); await page.waitForTimeout(500); await shot('18-lyrics')
    await page.evaluate(() => window.__gw.player.next()); await page.locator('.words .btn', { hasText: 'Look online' }).waitFor(); await shot('18b-no-lyrics')
    await page.locator('.deck [aria-label="Lyrics"]').click(); await page.locator('.library').waitFor()
  })
  await step('stream a video from someone, in the app', async () => {
    const film = (name, ...codec) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=960x540:r=24:d=40', '-f', 'lavfi', '-i', 'sine=f=330:d=40', ...codec, name])
    const h264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '3M', '-pix_fmt', 'yuv420p', '-c:a', 'aac']
    film(path.join(ana.config.downloadDir, 'Skyline Reel.mp4'), ...h264); await ana.library.rescan()
    await page.locator('.deck [aria-label="Pause"]').click(); await page.evaluate(() => window.__gw.player.eject()); await page.locator('.deck [aria-label="Screen"]').click(); await page.waitForFunction(() => document.querySelector('.off-air .testcard')?.naturalWidth > 0); await page.waitForTimeout(300); await shot('24-off-air')
    ana.api.setLimits({ down: 0, up: 1.5e6 })
    await page.evaluate(() => { new MutationObserver(() => { if (document.querySelector('.screen .testcard')) window.sawCard = true }).observe(document.querySelector('.screen'), { childList: true }) })
    await nav('Search'); await page.fill('#q', 'skyline'); await page.press('#q', 'Enter'); await page.locator('.tr:not(.th) [aria-label^="Play"]').click()
    await page.locator('.screen[data-mode=full]').waitFor(); await page.waitForFunction(() => window.__gw.player.playing.value && window.__gw.player.position.value > 1)
    const early = await page.evaluate(() => { const s = window.__gw.state.streams.value[0]; const v = document.querySelector('.film video'); return { part: s.received / s.size, w: v.videoWidth, state: s.state } })
    assert.deepEqual(await page.evaluate(() => [window.sawCard, document.querySelectorAll('.testcard').length]), [true, 0], 'the test card holds the screen until the picture arrives')
    assert.equal(early.w, 960); assert.ok(early.part < 0.8, 'playing before it all arrived: ' + JSON.stringify(early)); await page.hover('.film'); await page.waitForTimeout(250); await shot('19-video')
    await page.evaluate(() => window.__gw.player.seek(33)); await page.waitForFunction(() => window.__gw.player.position.value > 33.5); console.log(`   started with ${Math.round(early.part * 100)}% here`)
    await page.evaluate(() => window.__gw.player.seek(5)); await nav('Transfers'); await page.locator('.screen[data-mode=mini]').waitFor(); await page.waitForTimeout(700); assert.equal(await page.evaluate(() => window.__gw.player.playing.value), true, 'changing views does not stop it'); await shot('20-video-corner')
    await page.hover('.film'); await page.locator('.film-bar [aria-label="Full screen"]').click(); await page.waitForFunction(() => document.fullscreenElement); await page.waitForTimeout(600); await page.evaluate(() => document.exitFullscreen()); await page.waitForFunction(() => !document.fullscreenElement)
    await page.hover('.film'); await page.locator('.film-bar [aria-label="Close video"]').click(); await page.locator('.screen[data-mode=off]').waitFor({ state: 'attached' }); await until2(() => page.evaluate(() => !window.__gw.player.track.value))
    // Other containers, from the library.
    film(path.join(base, 'dl', 'Reel B.mkv'), ...h264); film(path.join(base, 'dl', 'Reel C.mov'), ...h264); film(path.join(base, 'dl', 'Reel D.webm'), '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '1M', '-c:a', 'libopus')
    await page.evaluate(() => window.gw.call('rescan')); await nav('Library'); await page.locator('.tabs button', { hasText: 'Videos' }).click(); await page.locator('.tr:not(.th)').nth(2).waitFor()
    for (const n of ['Reel B', 'Reel C', 'Reel D']) { await page.locator('.tr:not(.th)', { hasText: n }).locator('.btn').first().click(); await page.waitForFunction(n => window.__gw.player.track.value.title === n && window.__gw.player.position.value > 0.5 && document.querySelector('.film video').videoWidth === 960, n); await page.locator('.deck [aria-label="Video"]').click() }
    await shot('21-videos'); await page.evaluate(() => window.__gw.player.eject())
  })
  await step('watch party: a video, in sync, while it arrives', async () => {
    // Forget the copy that was streamed, so it has to come again.
    const song = [...ana.library.entries.values()].find(e => e.name === 'Skyline Reel.mp4'); await nav('Chat')
    ana.api.partyHost('#lobby'); ana.api.partyCast({ root: song.root, playing: true, pos: 2 }); await page.locator('.party').waitFor(); await page.locator('.deck .btn', { hasText: 'Tune in' }).click()
    await page.locator('.screen[data-mode=dock]').waitFor(); await page.waitForFunction(() => window.__gw.player.playing.value && !window.__gw.player.stalled.value && window.__gw.player.position.value > 3); await page.waitForTimeout(7000)
    const gap = await page.evaluate(() => { const { party, player } = window.__gw; const p = party.tunedTo.value; return { off: player.heard() - (p.pos + (Date.now() + window.__gw.state.party.value.tuned.offset - p.at) / 1000), part: window.__gw.state.party.value.tuned.progress } })
    assert.ok(Math.abs(gap.off) < 0.3, 'in sync: ' + JSON.stringify(gap)); console.log(`   ${Math.round(gap.off * 1000)}ms apart`); await shot('22-watch-party')
    ana.api.partyCast({ root: song.root, playing: false, pos: 20 }); await page.waitForFunction(() => !window.__gw.player.playing.value && Math.abs(window.__gw.player.position.value - 20) < 0.4)
    await page.locator('.deck .btn', { hasText: 'Tune out' }).click(); await page.locator('.screen[data-mode=off]').waitFor({ state: 'attached' }); ana.api.partyEnd(); await page.locator('.party').waitFor({ state: 'detached' }); ana.api.setLimits({ down: 0, up: 0 })
    await nav('Library'); await page.locator('.tabs button', { hasText: 'Music' }).click(); await nav('Chat')
  })
  await step('listening party: host one from the deck', async () => {
    await shot('09d-party-start'); await page.locator('.deck .btn', { hasText: 'Start a listening party' }).click(); await page.locator('.party').waitFor()
    await nav('Library'); await page.locator('.tr:not(.th) .btn').first().click(); await until(() => ana.party.view().list[0]?.song && ana.party.view().list[0].playing)
    ana.api.tuneIn(ana.party.view().list[0].id); await until(() => ana.party.view().tuned.ref); await page.waitForFunction(() => window.__gw.party.hosting.value.ears.length === 1)
    await nav('Chat'); await page.waitForTimeout(400); await shot('09e-party-hosting')
    await page.locator('.deck .btn', { hasText: 'End party' }).click(); await until(() => !ana.party.view().list.length)
    assert.equal(await page.evaluate(() => window.__gw.player.playing.value), true, 'ending a party leaves your own music on')
  })
  await step('skins and settings', async () => {
    await nav('Search'); if (await page.locator('.row .btn', { hasText: 'Clear' }).count()) await page.locator('.row .btn', { hasText: 'Clear' }).click()
    await nav('Settings'); await shot('10-holo-settings'); await page.locator('.skins button').nth(2).click(); await page.waitForTimeout(300); await shot('10-atomic-settings')
    await page.locator('.skins button').nth(3).click(); await nav('Library'); await page.waitForTimeout(300); await shot('11-beige-library')
    await nav('Settings'); await page.locator('.skins button').nth(1).click(); await nav('Search'); await page.waitForTimeout(600); await shot('12-blackice-home'); await nav('Settings'); 
    for (const skin of ['pocket', 'sport', 'sunset', 'red', 'zine']) {
      await nav('Settings'); await page.locator(`.skins button[data-skin=${skin}]`).click(); await page.waitForTimeout(150); if (skin === 'pocket') await shot('23-skins')
      for (const v of ['Search', 'Library', 'Chat']) { await nav(v); await page.waitForTimeout(v === 'Search' ? 600 : 250); await shot(`23-${skin}-${v.toLowerCase()}`) }
    }
    await nav('Settings'); await page.locator('.skins button').nth(0).click(); await nav('Search')
    await page.locator('.says').waitFor({ timeout: 25000 }); for (let i = 0; i < 14 && !(await page.locator('.says').textContent()).includes('Marcus'); i++) await page.click('.says')
    await page.waitForTimeout(400); await shot('15-home-playing')
  })
  await step('small window', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(980, 640)); await page.waitForTimeout(400); await shot('13-small')
    const over = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight); assert.equal(over, false)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1320, 860))
  })
  await step('cracktro', async () => { await page.click('.plate'); await page.waitForTimeout(2600); await shot('14-cracktro'); await page.keyboard.press('Escape'); await page.locator('.intro').waitFor({ state: 'detached' }) })
  await step('interface sounds are audible and never clip', async () => {
    const levels = await page.evaluate(async () => { const out = []; for (const n of window.__gw.soundNames) out.push(await window.__gw.measure(n)); return out })
    console.log('   ' + levels.map(l => `${l.name} ${l.peak}/${l.secs}s`).join('  '))
    for (const l of levels) assert.ok(l.peak > 0.03 && l.peak < 0.95, `${l.name} peak ${l.peak}`)
  })
  assert.deepEqual(errors, [])
} catch (err) { failed = err; await shot('failure' + (part ? '-' + part : '')).catch(() => {}); console.error('✖', err.message, errors) }
await step('clean quit', async () => { await app.close() })
await Promise.all([ana.stop(), kit.stop()])
}
if (!failed && reopen) {
  if (!walk) {
    env = { ...process.env, GHOSTWIRE_DATA: path.join(base, 'me'), GHOSTWIRE_DOWNLOADS: path.join(base, 'dl'), GHOSTWIRE_BOOTSTRAP: JSON.stringify(testnet.bootstrap), GHOSTWIRE_BACKGROUND: '1' }
    delete env.ELECTRON_RUN_AS_NODE
    // A profile left behind by 1.0, before the new look and its settings existed.
    await fs.mkdir(path.join(base, 'me', 'engine'), { recursive: true }); await fs.writeFile(path.join(base, 'me', 'engine', 'config.json'), JSON.stringify({ handle: 'acidburn', onboarded: true, downloadDir: path.join(base, 'dl'), shareDownloads: true, skin: 'blackice' }))
  }
  try {
    await step('opens again for a returning user, five times', async () => {
      for (let i = 0; i < 5; i++) {
        const next = await _electron.launch(bin ? { executablePath: bin, env } : { executablePath: require('electron'), args: ['.'], env })
        const w = await next.firstWindow({ timeout: 10000 })
        await w.locator('.keypad .cap').first().waitFor({ timeout: 10000 })
        assert.equal(await w.evaluate(() => document.documentElement.dataset.skin), 'holo')
        assert.equal(await next.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(x => x.isVisible()).length), 1)
        await next.close()
      }
    })
  } catch (err) { failed = err; console.error('✖ reopen:', err.message.split('\n')[0]) }
}
indexer.close(); indexer.closeAllConnections()
await testnet.destroy(); await fs.rm(base, { recursive: true, force: true })
console.log(failed ? 'UI TEST FAILED' : 'UI TEST PASSED')
process.exit(failed ? 1 : 0)
