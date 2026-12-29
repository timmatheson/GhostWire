import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { world, until } from './world.js'

test('torrent create, add, pause, resume', async t => {
  const { make } = await world(t)
  const data = crypto.randomBytes(3 * 1024 * 1024)
  const a = await make(0, { 'set/one.bin': data, 'set/two.bin': data.subarray(0, 700000) })
  const b = await make(1)
  const { hash } = await a.api.createTorrent(path.join(a.dl, 'set'))
  await b.api.addTorrent(await fs.readFile(a.torrents._file(hash)))
  const live = await until(() => b.torrents.live.get(hash), 5000)
  live.addPeer('127.0.0.1:' + a.torrents.client.torrentPort)
  await until(() => b.torrents.list()[0].state === 'seeding', 20000, 'torrent')
  assert.ok((await fs.readFile(path.join(b.dl, 'set/one.bin'))).equals(data))
  await b.api.torrent({ hash, act: 'pause' })
  assert.equal(b.torrents.list()[0].state, 'paused')
  await b.api.torrent({ hash, act: 'resume' })
  await until(() => b.torrents.list()[0].state === 'seeding', 10000, 'recheck')
  assert.equal(b.pushes.filter(p => p[0] === 'done').length, 1, 'finish announced once')
  await b.api.torrent({ hash, act: 'remove' })
  await fs.access(path.join(b.dl, 'set/one.bin'))
})
