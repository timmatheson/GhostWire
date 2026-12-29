import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { world } from './world.js'
import { Engine } from '../src/engine/engine.js'

const opts = (base, i, e) => ({ dir: path.join(base, `data${i}`), defaultDownloads: path.join(base, `dl${i}`), bootstrap: e.bootstrap, torrentOpts: e.torrentOpts })

test('a returning user can boot while the engine is still starting', async t => {
  const { make, base, nodes } = await world(t)
  const first = await make(0)
  await first.stop()
  nodes.length = 0
  const again = new Engine(opts(base, 0, first))
  nodes.push(again)
  const starting = again.start()
  assert.equal(again.api.boot().config.onboarded, true) // threw before 1.0.1, so no window ever opened
  await starting
  assert.ok(again.api.boot().tick)
})

test('a missing download drive does not stop the engine', async t => {
  const { make, base, nodes } = await world(t)
  const first = await make(0)
  first.config.downloadDir = path.join(base, 'data0', 'config.json', 'gone') // can never be created
  await first.stop()
  nodes.length = 0
  const again = new Engine(opts(base, 0, first))
  nodes.push(again)
  await again.start()
  assert.ok(again.api.boot().tick)
})
