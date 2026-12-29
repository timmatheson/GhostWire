import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import { Engine } from '../src/engine/engine.js'

export const until = async (fn, ms = 20000, what = 'condition') => {
  const end = Date.now() + ms
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise(resolve => setTimeout(resolve, 50)) }
  throw new Error('timed out waiting for ' + what)
}
const TORRENT = { dht: false, lsd: false, natUpnp: false, natPmp: false, tracker: false }

export async function world (t, n) {
  const testnet = await createTestnet(3)
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'gw-test-'))
  const nodes = []
  const make = async (i, files = {}) => {
    const dl = path.join(base, `dl${i}`)
    await fs.mkdir(dl, { recursive: true })
    for (const [k, v] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dl, k)), { recursive: true }); await fs.writeFile(path.join(dl, k), v) }
    const e = new Engine({ dir: path.join(base, `data${i}`), defaultDownloads: dl, bootstrap: testnet.bootstrap, torrentOpts: TORRENT })
    e.pushes = []
    e.on('push', (name, data) => e.pushes.push([name, data]))
    e.dl = dl
    nodes.push(e)
    if (!e.config.onboarded) await e.api.onboard({ handle: 'node' + i, shareDownloads: true }); else await e.start()
    await until(() => !e.library.running, 20000, 'scan')
    return e
  }
  t.after(async () => {
    const t0 = Date.now()
    await Promise.all(nodes.map(e => e.stop()))
    const t1 = Date.now()
    await testnet.destroy()
    if (process.env.GW_TIMING) console.log('engines stopped in', t1 - t0, 'ms; testnet in', Date.now() - t1, 'ms')
    await fs.rm(base, { recursive: true, force: true })
  })
  return { make, base, nodes }
}
export const got = (e, name) => e.pushes.filter(p => p[0] === name).map(p => p[1])
export const linked = (a, b) => until(() => a.net.peers.get(b.id)?.profile, 20000, 'link')

