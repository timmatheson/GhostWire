import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { world, until, got, linked } from './world.js'

test('corrupt sources are dropped and good ones finish the file', async t => {
  const { make } = await world(t)
  const data = crypto.randomBytes(5 * 1024 * 1024)
  const good = await make(0, { 'x.bin': data })
  const evil = await make(1, { 'x.bin': data })
  const c = await make(2)
  const read = evil.net._readChunk.bind(evil.net)
  evil.net._readChunk = async (e, i) => { const b = Buffer.from(await read(e, i)); b[0] ^= 1; return b }
  await Promise.all([linked(c, good), linked(c, evil)])
  const root = [...good.library.byRoot.keys()][0]
  c.api.download({ root, name: '../../../evil.bin', dir: '../../up', size: data.length, owners: [evil.id] })
  const done = await until(() => c.transfers.items.find(x => x.state === 'done'), 20000, 'download')
  assert.ok((await fs.readFile(done.path)).equals(data))
  assert.ok(done.path.startsWith(c.dl + path.sep), 'stays inside the download folder')
  assert.ok(got(c, 'notice').length >= 1)
})
