import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { world, until, got, linked } from './world.js'

test('search relays one hop past direct peers', async t => {
  const { make } = await world(t)
  const a = await make(0, { 'faraway tune.bin': crypto.randomBytes(500) })
  const b = await make(1); const c = await make(2)
  await Promise.all([linked(a, b), linked(b, c), linked(a, c)])
  a.net.peers.get(c.id) && a.net.peers.delete(c.id) // a and c no longer talk directly
  c.net.peers.delete(a.id)
  const { id } = c.api.search({ text: 'faraway' })
  const hit = await until(() => got(c, 'results').find(r => r.id === id)?.hits[0], 5000, 'relayed result')
  assert.equal(hit.owner, a.id)
})
