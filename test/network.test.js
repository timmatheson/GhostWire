import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import crypto from 'node:crypto'
import { world, until, got, linked } from './world.js'

test('search, browse, multi-source download, chat', async t => {
  const { make } = await world(t)
  const song = crypto.randomBytes(6 * 1024 * 1024 + 123)
  const a = await make(0, { 'Album/Ghost Song.bin': song })
  const b = await make(1, { 'copy.bin': song })
  const c = await make(2)
  await Promise.all([linked(c, a), linked(c, b), linked(a, b)])

  const { id } = c.api.search({ text: 'ghost song' })
  const hit = await until(() => got(c, 'results').find(r => r.id === id)?.hits[0], 5000, 'results')
  assert.equal(hit.name, 'Ghost Song.bin')
  assert.ok(!JSON.stringify(hit).includes(a.dl), 'local paths must not leak')
  assert.equal((await c.api.browse(a.id)).items.length, 1)

  c.api.download({ ...hit, owners: [hit.owner] })
  const done = await until(() => c.transfers.items.find(x => x.state === 'done'), 20000, 'download')
  assert.ok((await fs.readFile(done.path)).equals(song))
  assert.equal(done.owners.length, 2, 'both holders used')

  a.api.say({ room: '#lobby', text: 'hello wire' })
  await until(() => got(c, 'room').some(m => m.text === 'hello wire' && m.from === a.id), 5000, 'room message')
  assert.equal(got(c, 'room').length, 1, 'gossip is de-duplicated')
  a.api.dm({ id: b.id, text: 'psst' })
  await until(() => got(b, 'dm').some(m => m.text === 'psst'), 5000, 'dm')

  a.api.joinRoom({ name: 'crew', secret: 'k1' })
  b.api.joinRoom({ name: 'crew', secret: 'k1' })
  c.api.joinRoom({ name: 'crew', secret: 'wrong' })
  await until(() => a.net.list().find(p => p.id === b.id)?.rooms.includes('#crew'), 8000, 'crew')
  a.api.say({ room: '#crew', text: 'secret' })
  await until(() => got(b, 'room').some(m => m.text === 'secret'), 5000, 'crew message')
  assert.ok(!got(c, 'room').some(m => m.text === 'secret'), 'wrong key sees nothing')
})
