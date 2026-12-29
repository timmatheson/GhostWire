import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { world, until, linked } from './world.js'

test('unshared files are invisible and cannot be fetched', async t => {
  const { make } = await world(t)
  const a = await make(0, { 'private.bin': crypto.randomBytes(1000) })
  const b = await make(1)
  const root = [...a.library.byRoot.keys()][0]
  a.api.setShareDownloads(false)
  await until(() => a.library.totals().files === 0 && !a.library.running, 5000, 'unshare')
  await linked(b, a)
  const peer = b.net.peers.get(a.id)
  assert.equal(await peer.request({ t: 'have', root }), false)
  await assert.rejects(peer.request({ t: 'get', root, i: 0 }), /not shared/)
  await assert.rejects(peer.request({ t: 'manifest', root }), /not shared/)
  assert.equal((await b.api.browse(a.id)).items.length, 0)
})
