import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import { world, until, linked } from './world.js'

const rootOf = (e, name) => [...e.library.entries.values()].find(x => x.name === name).root
const inRoom = (a, b, room) => until(() => a.net.list().find(p => p.id === b.id)?.rooms.includes(room), 8000, 'room')

test('listening party: one deck, everyone hears the same moment', async t => {
  const { make } = await world(t)
  const one = crypto.randomBytes(900 * 1024); const two = crypto.randomBytes(400 * 1024)
  const host = await make(0, { 'one.mp3': one, 'two.mp3': two, 'secret.mp3': crypto.randomBytes(2000) })
  const ear = await make(1); const outsider = await make(2)
  await Promise.all([linked(host, ear), linked(ear, outsider), linked(host, outsider)])
  host.api.joinRoom({ name: 'crew', secret: 'k1' }); ear.api.joinRoom({ name: 'crew', secret: 'k1' }); outsider.api.joinRoom({ name: 'crew', secret: 'wrong' })
  await Promise.all([inRoom(host, ear, '#crew'), inRoom(ear, host, '#crew')])

  // The host's clock runs five seconds fast, as real computers' clocks do.
  host.party.now = () => Date.now() + 5000
  host.api.partyHost('#crew')
  host.api.partyCast({ root: rootOf(host, 'one.mp3'), next: rootOf(host, 'two.mp3'), playing: true, pos: 30 })
  const p = await until(() => ear.party.view().list.find(x => x.song), 5000, 'party')
  assert.equal(p.song.name, 'one.mp3')
  assert.ok(!JSON.stringify(p).includes(host.dl), 'local paths must not leak')

  ear.api.tuneIn(p.id)
  const tuned = await until(() => { const v = ear.party.view().tuned; return v?.ref && v.offset !== null && v }, 10000, 'song and clock')
  assert.ok(Math.abs(tuned.offset - 5000) < 50, 'clock offset found: ' + tuned.offset)
  const spot = x => x.pos + (Date.now() + 5000 - x.at) / 1000
  assert.ok(Math.abs(spot(ear.party.view().list[0]) - spot(host.party.view().list[0])) < 0.05, 'both are at the same moment')

  const file = ear.internal.media(tuned.ref)
  assert.ok((await fs.readFile(file)).equals(one))
  assert.ok(!file.startsWith(ear.dl), 'party songs stay out of the download folder')
  await until(() => ear.party.media(rootOf(host, 'two.mp3')), 10000, 'the next song is fetched early')
  assert.equal(ear.library.totals().files, 0, 'party songs are not shared on')
  await until(() => host.party.view().list[0].ears.includes(ear.id), 5000, 'listener shows up')

  host.api.shareFiles({ roots: [rootOf(host, 'secret.mp3')], shared: false })
  host.api.partyCast({ root: rootOf(host, 'secret.mp3'), playing: true, pos: 0 })
  assert.equal(host.party.view().list[0].hidden, true)
  await until(() => ear.party.view().list[0].song === null, 5000, 'private song is not announced')

  assert.equal(outsider.party.view().list.length, 0, 'wrong key hears nothing')
  host.api.partyEnd()
  await until(() => !ear.party.view().list.length && !ear.party.view().tuned, 5000, 'party ends for everyone')
})

test('listening party: odd messages are ignored', async t => {
  const { make } = await world(t)
  const a = await make(0); const b = await make(1)
  await Promise.all([linked(a, b), linked(b, a)])
  const good = { id: 'a'.repeat(32), handle: 'x', ts: Date.now(), on: true, song: null, next: null, playing: true, pos: 1, at: Date.now(), ears: ['nope'] }
  for (const bad of [{ id: 'zz' }, { pos: -1 }, { pos: '9' }, { at: null }, { ts: Date.now() - 3600000 }, { handle: 'x'.repeat(9000) }]) a.net.cast('#lobby', { ...good, ...bad })
  a.net.cast('#lobby', { ...good, ts: good.ts + 1, song: { root: 'b'.repeat(64), name: 'virus.exe', size: 10, kind: 'audio' } })
  const p = await until(() => b.party.view().list[0], 5000, 'party')
  assert.equal(p.song, null, 'only audio can be played')
  assert.deepEqual(p.ears, [])
  a.net.cast('#lobby', { ...good, handle: 'stale' })
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(b.party.view().list[0].handle, 'x', 'older news does not win')
  b.party.live.get(a.id).got -= 20000
  b.party._sweep()
  assert.equal(b.party.view().list.length, 0, 'a silent host is dropped')
})
