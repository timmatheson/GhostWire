import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { world, got } from './world.js'
import { Shelf } from '../src/engine/shelf.js'
import { Lyrics, parseLrc } from '../src/engine/lyrics.js'

const temp = async t => { const d = await fs.mkdtemp(path.join(os.tmpdir(), 'gw-shelf-')); t.after(() => fs.rm(d, { recursive: true, force: true })); return d }
const [A, B, C] = ['a', 'b', 'c'].map(x => x.repeat(64))

test('likes and playlists survive a restart', async t => {
  const dir = await temp(t); const s = new Shelf({ dir })
  s.like([A, B, 'junk', '../../x'], true); s.like(A, false); s.like(C, true)
  assert.deepEqual(s.view().liked, [C, B])
  const id = s.create('  Night drive ', [A, A, B]); const two = s.create('Morning')
  assert.equal(s.add(id, [B, C]), 1)
  s.move(id, C, A); assert.deepEqual(s.view().playlists[0].tracks, [C, A, B])
  s.move(id, C, B); assert.deepEqual(s.view().playlists[0].tracks, [A, B, C])
  s.drop(id, [B])
  assert.throws(() => s.create('night DRIVE'), /already have/); assert.throws(() => s.rename(two, ' '), /name/); assert.throws(() => s.add('nope', [A]), /gone/)
  s.rename(id, 'NIGHT DRIVE'); s.remove(two)
  await s.close()
  assert.deepEqual(new Shelf({ dir }).view(), { liked: [C, B], playlists: [{ id, name: 'NIGHT DRIVE', tracks: [A, C] }] })
})

test('the interface hears about shelf changes', async t => {
  const { make } = await world(t); const e = await make(0, { 'x.mp3': crypto.randomBytes(500) })
  e.api.like({ roots: [A], on: true }); const id = e.api.newPlaylist({ name: 'Mix' }); e.api.addToPlaylist({ id, roots: [B] })
  assert.deepEqual(got(e, 'shelf').at(-1).playlists[0].tracks, [B]); assert.deepEqual(e.api.boot().shelf.liked, [A])
})

test('timed lyrics', () => {
  assert.deepEqual(parseLrc('[ar:Someone]\n[00:12.50]Second\n[00:01.2][01:00]Chorus\n[00:20.00] <00:20.10> Word <00:20.90> by word\nnot timed'), [
    { at: 1.2, text: 'Chorus' }, { at: 12.5, text: 'Second' }, { at: 20, text: 'Word by word' }, { at: 60, text: 'Chorus' }])
  assert.equal(parseLrc('[offset:+500]\n[00:02.00]Hi')[0].at, 1.5)
  assert.equal(parseLrc('just\nwords'), null)
})

test('lyrics: local first, online only when asked, then remembered', async t => {
  const dir = await temp(t); const asked = []
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); asked.push(u.pathname + '?' + u.searchParams.get('track_name'))
    if (u.pathname === '/get') return u.searchParams.get('track_name') === 'Exact' ? res.end(JSON.stringify({ duration: 100, syncedLyrics: '[00:01.00]La', plainLyrics: 'La' })) : res.writeHead(404).end('{}')
    res.end(JSON.stringify([{ duration: 300, syncedLyrics: '[00:01.00]Wrong cut' }, { duration: 101, plainLyrics: 'Close enough' }]))
  }).listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve)); t.after(() => { server.close(); server.closeAllConnections() })
  const l = new Lyrics({ dir, base: 'http://127.0.0.1:' + server.address().port })
  const file = path.join(dir, 'song.mp3'); await fs.writeFile(file, crypto.randomBytes(200)); await fs.writeFile(path.join(dir, 'song.lrc'), '[00:03.00]Beside')

  assert.equal((await l.get({ file, root: A, artist: 'X', title: 'Exact' }, true)).synced[0].text, 'Beside'); assert.equal(asked.length, 0)
  assert.equal(await l.get({ root: B, artist: 'X', title: 'Exact' }, false), null); assert.equal(asked.length, 0, 'nothing is sent without asking')
  assert.equal((await l.get({ root: B, artist: 'X', title: 'Exact', secs: 100 }, true)).synced[0].text, 'La')
  assert.equal((await l.get({ root: B, artist: 'X', title: 'Exact' }, false)).synced[0].text, 'La'); assert.equal(asked.length, 1, 'found once, kept')
  assert.equal((await l.get({ root: C, artist: 'X', title: 'Loose', secs: 100 }, true)).plain, 'Close enough')
  await assert.rejects(l.get({ title: 'No artist' }, true), /who it’s by/)
})
