// The terminal client on one side, the engine alone (what the desktop app runs) on the other,
// on a private network that never leaves this machine.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import { Engine } from '../../../src/engine/engine.js'
import { paint } from '../src/term.js'
import { width } from '../src/text.js'

const QUIET = { dht: false, lsd: false, natUpnp: false, natPmp: false, tracker: false }
export const until = async (fn, what, ms = 10000) => {
  const end = Date.now() + ms
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise(resolve => setTimeout(resolve, 40)) }
  throw new Error('timed out waiting for ' + what)
}
export const screen = (c, cols = 100, rows = 30) => c.render(cols, rows).lines.map(l => l.map(s => s[0]).join('')).join('\n')
export const type = (c, s) => { for (const ch of s) c.key(ch, { name: ch === ' ' ? 'space' : ch.toLowerCase() }) }
export const press = (c, name, more = {}) => c.key(undefined, { name, ...more })
export const enter = (c, s = '') => { type(c, s); c.key('\r', { name: 'return' }) }
export function sound (c) {
  for (const [w, h] of [[80, 24], [120, 40], [60, 15], [40, 10], [200, 60], [20, 5]]) {
    const { lines } = c.render(w, h)
    assert.equal(lines.length, h, `${w}x${h} height`)
    // Look at the real output: only our own color codes, then plain ASCII, exactly as wide as the window.
    for (const l of lines) { const s = paint(l, w).replace(/\x1b\[[0-9;]+m/g, ''); assert.match(s, /^[\x20-\x7e]*$/); assert.equal(width(s), w) }
  }
}

export async function world (t) {
  const net = await createTestnet(3); const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'gwtty-'))); const all = []
  t.after(async () => { await Promise.all(all.map(e => e.stop())); await net.destroy(); await fs.rm(base, { recursive: true, force: true }) })
  return async (handle, files = {}) => {
    const dl = path.join(base, handle, 'dl')
    await fs.mkdir(dl, { recursive: true })
    for (const [k, v] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dl, k)), { recursive: true }); await fs.writeFile(path.join(dl, k), v) }
    const e = new Engine({ dir: path.join(base, handle, 'data'), defaultDownloads: dl, bootstrap: net.bootstrap, torrentOpts: QUIET })
    all.push(e); e.dl = dl; e.base = base; e.got = []
    e.on('push', (n, d) => e.got.push([n, d]))
    await e.api.onboard({ handle, shareDownloads: true })
    await until(() => !e.library.running, 'scan')
    return e
  }
}

