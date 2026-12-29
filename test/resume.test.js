import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import crypto from 'node:crypto'
import { world, until, linked } from './world.js'

test('downloads resume after pause without refetching', async t => {
  const { make } = await world(t)
  const data = crypto.randomBytes(8 * 1024 * 1024)
  const a = await make(0, { 'big.bin': data })
  const b = await make(1)
  a.api.setLimits({ up: 4 * 1024 * 1024, down: 0 })
  await linked(b, a)
  const root = [...a.library.byRoot.keys()][0]
  b.api.download({ root, name: 'big.bin', size: data.length, owners: [a.id] })
  const item = await until(() => b.transfers.items[0], 1000)
  await until(() => item.received > 2e6, 10000, 'progress')
  await b.api.transfer({ id: item.id, act: 'pause' })
  await until(() => !b.transfers.live.size, 10000, 'stop')
  const before = b.session.down
  a.api.setLimits({ up: 0, down: 0 })
  await b.api.transfer({ id: item.id, act: 'resume' })
  await until(() => item.state === 'done', 20000, 'finish')
  assert.ok((await fs.readFile(item.path)).equals(data))
  assert.ok(b.session.down - before < data.length - 1e6, 'kept earlier chunks')
})
