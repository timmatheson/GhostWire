import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs/promises'
import { world, until, linked } from './world.js'

const MB = 1024 * 1024
const rootOf = (e, name) => [...e.library.entries.values()].find(x => x.name === name).root
/** Read a range the way the app's player does. */
async function readAll (e, ref, start, end) {
  const out = []
  for (let at = start; at <= end;) { const b = await e.internal.piece({ ref, start: at, end }); assert.ok(b.length); out.push(b); at += b.length }
  return Buffer.concat(out)
}

test('streaming: any part of a file can be played before the rest has arrived', async t => {
  const { make } = await world(t)
  const film = crypto.randomBytes(6 * MB + 12345)
  const a = await make(0, { 'film.mp4': film, 'other.mp4': crypto.randomBytes(5 * MB), 'tool.exe': Buffer.from('MZ') })
  const b = await make(1)
  await Promise.all([linked(a, b), linked(b, a)])
  a.api.setLimits({ down: 0, up: MB })
  const root = rootOf(a, 'film.mp4'); const file = { root, name: 'film.mp4', size: film.length, owners: [a.id] }
  const ref = b.api.stream(file)
  assert.equal(ref, 's/' + root)
  assert.deepEqual(b.internal.source(ref), { size: film.length, name: 'film.mp4' })

  // Players look at the end of a film first, then jump around.
  const tail = film.length - 1000
  assert.ok((await readAll(b, ref, tail, film.length - 1)).equals(film.subarray(tail)))
  assert.ok((await readAll(b, ref, 3 * MB + 7, 3 * MB + 400000)).equals(film.subarray(3 * MB + 7, 3 * MB + 400001)))
  assert.ok(b.streams.view()[0].received < film.length, 'played before it had all arrived')

  // Another film takes over the line, and coming back carries on.
  const other = b.api.stream({ root: rootOf(a, 'other.mp4'), name: 'other.mp4', size: 5 * MB, owners: [a.id] })
  assert.equal(b.streams.cache.items.find(x => x.root === root).state, 'paused')
  await assert.rejects(b.internal.piece({ ref, start: MB, end: MB + 10 }).then(() => b.internal.piece({ ref, start: 5 * MB, end: 5 * MB + 10 })), /stopped arriving/)
  assert.equal((await readAll(b, other, 0, 99)).length, 100)
  a.api.setLimits({ down: 0, up: 0 })
  b.api.stream(file)
  const done = await until(() => b.internal.media(ref), 15000, 'the whole film')
  assert.ok((await fs.readFile(done)).equals(film))
  assert.ok((await readAll(b, ref, 100, 2 * MB)).equals(film.subarray(100, 2 * MB + 1)))
  assert.ok(!done.startsWith(b.dl)); assert.equal(b.library.totals().files, 0, 'streams are not kept or shared on')

  assert.throws(() => b.api.stream({ root: rootOf(a, 'tool.exe'), name: 'tool.exe', size: 2, owners: [a.id] }), /Only music and videos/)
  assert.equal(b.internal.source('s/' + 'a'.repeat(64)), null)
  assert.throws(() => b.internal.piece({ ref: 's/' + 'a'.repeat(64), start: 0, end: 1 }), /not arriving/)
})

test('streaming: bytes that fail their check never reach the player', async t => {
  const { make } = await world(t)
  const film = crypto.randomBytes(MB)
  const a = await make(0, { 'film.mp4': film }); const b = await make(1)
  await Promise.all([linked(a, b), linked(b, a)])
  a.net._readChunk = async () => crypto.randomBytes(256 * 1024)
  const ref = b.api.stream({ root: rootOf(a, 'film.mp4'), name: 'film.mp4', size: film.length, owners: [a.id] })
  const item = b.streams.arriving(ref.slice(2))
  await assert.rejects(b.streams.cache.read(item.id, 0, 99, 1500), /stopped arriving/)
  await until(() => b.pushes.some(p => p[0] === 'notice' && /bad data/.test(p[1].text)), 3000, 'warning')
})

test('listening party: a video starts before it has all arrived', async t => {
  const { make } = await world(t)
  const film = crypto.randomBytes(5 * MB)
  const host = await make(0, { 'film.mp4': film }); const ear = await make(1)
  await Promise.all([linked(host, ear), linked(ear, host)])
  host.api.setLimits({ down: 0, up: MB })
  host.api.partyHost('#lobby'); host.api.partyCast({ root: rootOf(host, 'film.mp4'), playing: true, pos: 0 })
  const p = await until(() => ear.party.view().list.find(x => x.song), 5000, 'party')
  assert.equal(p.song.kind, 'video')
  ear.api.tuneIn(p.id)
  const { ref } = await until(() => { const v = ear.party.view().tuned; return v?.ref && v }, 5000, 'something to play')
  assert.equal(ref[0], 'p')
  assert.ok((await readAll(ear, ref, 4 * MB, 4 * MB + 999)).equals(film.subarray(4 * MB, 4 * MB + 1000)))
  assert.ok(ear.party.view().tuned.progress < 1)
  assert.equal(ear.internal.media(ref), null)
  host.api.setLimits({ down: 0, up: 0 })
  await until(() => ear.internal.media(ref), 15000, 'the rest')
  assert.equal(ear.party.view().tuned.ref, ref, 'the address stays the same when it finishes')
  assert.equal(ear.library.totals().files, 0)
})

test('streaming: a torrent plays while it downloads', async t => {
  const { make } = await world(t)
  const film = crypto.randomBytes(4 * MB)
  const a = await make(0, { 'set/film.mp4': film, 'set/notes.txt': Buffer.from('hello') }); const b = await make(1)
  const { hash } = await a.api.createTorrent(path.join(a.dl, 'set'))
  b.api.setLimits({ down: MB, up: 0 })
  await b.api.addTorrent(await fs.readFile(a.torrents._file(hash)))
  const live = await until(() => b.torrents.live.get(hash)?.ready && b.torrents.live.get(hash), 8000, 'torrent')
  const i = live.files.findIndex(f => f.name === 'film.mp4'); const ref = `t/${hash}/${i}`
  assert.deepEqual(b.internal.source(ref), { size: film.length, name: 'film.mp4' })
  live.addPeer('127.0.0.1:' + a.torrents.client.torrentPort)
  assert.ok((await readAll(b, ref, 3 * MB + 5, 3 * MB + 300000)).equals(film.subarray(3 * MB + 5, 3 * MB + 300001)))
  assert.equal((await readAll(b, ref, 0, 0)).length, 1)
})
