// Drives the real app with Playwright against two throwaway peers on a private local DHT.
// Usage: npm run test:ui [-- path/to/packaged/binary]
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import createTestnet from 'hyperdht/testnet.js'
import { Engine } from '../src/engine/engine.js'

const require = createRequire(import.meta.url)
const bin = process.argv[2]
const shots = path.resolve('test-output'); await fs.mkdir(shots, { recursive: true })
const base = await fs.mkdtemp(path.join(os.tmpdir(), 'gw-ui-'))
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log(`✔ ${name} (${Date.now() - t}ms)`) }
const TORRENT = { dht: false, lsd: false, natUpnp: false, natPmp: false, tracker: false }

const testnet = await createTestnet(3)
const SONGS = [['Nightline', 'Static Bloom', 'Low Orbit', 220], ['Nightline', 'Copper Rain', 'Low Orbit', 165], ['Vela Sato', 'Dial Tone Heart', 'Soft Carrier', 277], ['Vela Sato', 'Handshake', 'Soft Carrier', 330], ['The Parity Bits', 'Checksum Love', 'Even / Odd', 196]]
async function peer (name, songs, status) {
  const dl = path.join(base, name, 'Music')
  for (const [artist, title, album, f] of songs) {
    const dir = path.join(dl, `${artist} - ${album.replace('/', '-')}`); await fs.mkdir(dir, { recursive: true })
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `aevalsrc='0.25*sin(2*PI*${f}*t)*(0.5+0.5*sin(2*PI*2*t))+0.15*sin(2*PI*${f * 3}*t)*abs(sin(2*PI*4*t))+0.05*random(0)':d=24`, '-metadata', `artist=${artist}`, '-metadata', `title=${title}`, '-metadata', `album=${album}`, '-b:a', '256k', path.join(dir, `${title}.mp3`)])
  }
  const e = new Engine({ dir: path.join(base, name, 'data'), defaultDownloads: dl, bootstrap: testnet.bootstrap, torrentOpts: TORRENT })
  e.config.status = status
  await e.api.onboard({ handle: name, shareDownloads: true })
  return e
}
const [ana, kit] = await Promise.all([peer('crashtest', SONGS.slice(0, 4), 'digitizing the tape shelf'), peer('zerocool99', SONGS.slice(1), 'seeding all night')])

const env = { ...process.env, GHOSTWIRE_DATA: path.join(base, 'me'), GHOSTWIRE_DOWNLOADS: path.join(base, 'dl'), GHOSTWIRE_BOOTSTRAP: JSON.stringify(testnet.bootstrap), GHOSTWIRE_BACKGROUND: '1' }
delete env.ELECTRON_RUN_AS_NODE
const app = await _electron.launch(bin ? { executablePath: bin, env } : { executablePath: require('electron'), args: ['.'], env })
const page = await app.firstWindow()
page.setDefaultTimeout(12000)
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error' && !/archive\.org|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()) })
const shot = name => page.screenshot({ path: path.join(shots, name + '.png') })
const nav = name => page.locator('.keypad .cap', { hasText: name }).click()
let failed
try {
  await step('boot screen', async () => { await page.locator('.boot pre').waitFor(); await page.waitForTimeout(900); await shot('01-boot') })
  await step('nothing connects before setup', async () => { await page.locator('.onboard h1').waitFor(); await page.waitForTimeout(500); assert.equal(ana.net.peers.has(await page.evaluate(() => window.__gw.state.me.value)), false); await shot('02-setup') })
  await step('setup and connect', async () => {
    await page.fill('.onboard input[maxlength="24"]', 'acidburn'); await page.click('text=Jack in')
    await page.waitForFunction(() => window.__gw.state.peers.value.length === 2); await page.waitForTimeout(700); await shot('03-home')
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
    await page.locator('.msg').nth(1).waitFor(); await page.fill('.talk .prompt input', 'grabbing it now, thank you <b>both</b>'); await page.press('.talk .prompt input', 'Enter')
    await page.locator('.msg.me').waitFor(); await page.waitForTimeout(200); await shot('09-chat')
    assert.ok(ana.logs.data.rooms['#lobby'].some(m => m.text.includes('<b>both</b>')))
  })
  await step('skins and settings', async () => {
    await nav('Settings'); await page.locator('.skins button').nth(1).click(); await page.waitForTimeout(300); await shot('10-atomic-settings')
    await page.locator('.skins button').nth(2).click(); await nav('Library'); await page.waitForTimeout(300); await shot('11-beige-library')
    await nav('Settings'); await page.locator('.skins button').nth(1).click(); await nav('Search'); await page.click('text=Clear'); await page.waitForTimeout(600); await shot('12-atomic-home')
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
} catch (err) { failed = err; await shot('failure').catch(() => {}); console.error('✖', err.message, errors) }
await step('clean quit', async () => { await app.close() })
if (!failed) {
  try {
    await step('opens again for a returning user, five times', async () => {
      for (let i = 0; i < 5; i++) {
        const next = await _electron.launch(bin ? { executablePath: bin, env } : { executablePath: require('electron'), args: ['.'], env })
        const w = await next.firstWindow({ timeout: 10000 })
        await w.locator('.keypad .cap').first().waitFor({ timeout: 10000 })
        assert.equal(await next.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(x => x.isVisible()).length), 1)
        await next.close()
      }
    })
  } catch (err) { failed = err; console.error('✖ reopen:', err.message.split('\n')[0]) }
}
await Promise.all([ana.stop(), kit.stop()]); await testnet.destroy(); await fs.rm(base, { recursive: true, force: true })
console.log(failed ? 'UI TEST FAILED' : 'UI TEST PASSED')
process.exit(failed ? 1 : 0)
