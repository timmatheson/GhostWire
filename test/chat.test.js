import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import b4a from 'b4a'
import hcrypto from 'hypercore-crypto'
import { blake } from '../src/engine/hash.js'
import { sniff, cleanPicture } from '../src/engine/pictures.js'
import { mentioned, typing } from '../src/ui/mentions.js'
import { world, until, linked, got } from './world.js'

/** Enough of a GIF to pass for one: a real header, then noise. */
const gif = (w = 40, h = 30, bytes = 600 * 1024) => { const b = crypto.randomBytes(bytes); b.write('GIF89a', 'latin1'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return new Uint8Array(b) }
const lobby = e => e.logs.data.rooms['#lobby'] || []
const says = (e, text) => until(() => lobby(e).find(m => m.text === text), 5000, text)

test('chat: replies point at the same message for everyone', async t => {
  const { make } = await world(t)
  const a = await make(0); const b = await make(1); await Promise.all([linked(a, b), linked(b, a)])
  await a.api.say({ room: '#lobby', text: 'which tape?' })
  const q = await says(b, 'which tape?')
  assert.equal(q.id, lobby(a)[0].id)
  await b.api.say({ room: '#lobby', text: 'the blue one', re: q.id })
  assert.equal((await says(a, 'the blue one')).re, q.id)

  await a.api.dm({ id: b.id, text: 'psst' })
  const d = await until(() => b.logs.data.dms[a.id]?.[0], 5000, 'dm')
  assert.equal(d.id, a.logs.data.dms[b.id][0].id)
  await b.api.dm({ id: a.id, text: 'what', re: d.id })
  assert.equal((await until(() => a.logs.data.dms[b.id][1], 5000, 'dm reply')).re, d.id)
})

test('chat: pictures reach the people they were sent to and nobody else', async t => {
  const { make } = await world(t)
  const a = await make(0); const b = await make(1); const c = await make(2)
  await Promise.all([linked(a, b), linked(b, a), linked(c, a), linked(c, b)])
  const data = gif()
  await a.api.dm({ id: b.id, text: '', picture: data })
  const m = await until(() => b.logs.data.dms[a.id]?.[0], 5000, 'picture message')
  assert.deepEqual([m.text, m.img.w, m.img.h, m.img.size], ['', 40, 30, data.length])
  assert.equal(b.internal.picture(m.img.root), null, 'a stranger’s picture waits to be asked for')
  await b.api.picture({ channel: a.id, id: m.id })
  assert.ok((await fs.readFile(b.internal.picture(m.img.root))).equals(Buffer.from(data)))
  assert.deepEqual(got(b, 'picture'), [m.img.root])

  await assert.rejects(c.net.peers.get(a.id).request({ t: 'manifest', root: m.img.root }), /not shared/)
  await assert.rejects(c.net.peers.get(a.id).request({ t: 'get', root: m.img.root, i: 0 }), /not shared/)
  await assert.rejects(c.net.peers.get(b.id).request({ t: 'get', root: m.img.root, i: 0 }), /not shared/, 'people who receive one do not pass it on')
  assert.equal(a.library.totals().files, 0)

  b.api.friend({ id: a.id, handle: 'a' })
  await a.api.say({ room: '#lobby', text: 'look', picture: gif(8, 8, 2000) })
  const l = await says(b, 'look')
  await until(() => b.internal.picture(l.img.root), 5000, 'a friend’s picture to load by itself')
  assert.equal(c.internal.picture((await says(c, 'look')).img.root), null)
  await assert.rejects(a.api.say({ room: '#lobby', text: 'x', picture: new Uint8Array(500) }), /can’t be sent/)
})

test('chat: older versions still read messages, and may strip what they pass on', async t => {
  const { make } = await world(t)
  const a = await make(0); const b = await make(1); await Promise.all([linked(a, b), linked(b, a)])
  const wire = []; const peer = a.net.peers.get(b.id); const send = peer.send.bind(peer)
  peer.send = m => { if (m.t === 'msg') { wire.push(m); return true } return send(m) }
  await a.api.say({ room: '#lobby', text: '', re: 'ab'.repeat(16), picture: gif(8, 8, 2000) })
  const m = wire[0]
  // What 1.1 checks: this digest, this signature, some text.
  const digest = blake(b4a.from(JSON.stringify(['ghostwire-msg', m.room, m.from, m.handle, m.ts, m.text])))
  assert.ok(hcrypto.verify(digest, b4a.from(m.sig, 'hex'), a.keyPair.publicKey)); assert.match(m.text, /Update Ghostwire/)

  const { x, xsig, ...stripped } = m
  send(stripped); await until(() => lobby(b).length === 1, 5000, 'stripped copy')
  assert.equal(lobby(b)[0].img, undefined)
  send({ ...m, x: x.replace('abab', 'cdcd') }); send(m)
  await until(() => lobby(b)[0].img, 5000, 'the rest'); send(m)
  assert.equal(lobby(b).length, 1); assert.equal(lobby(b)[0].text, ''); assert.equal(lobby(b)[0].re, 'ab'.repeat(16), 'a changed copy is ignored')
  assert.equal(got(b, 'edit').length, 1)
})

test('chat: only sane pictures are accepted', () => {
  assert.deepEqual(sniff(gif(5, 6)), { type: 'gif', w: 5, h: 6 })
  assert.equal(sniff(gif(5000, 6)), null)
  assert.equal(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')), null)
  const ok = { root: 'a'.repeat(64), type: 'webp', size: 10, w: 5, h: 5 }
  assert.deepEqual(cleanPicture({ ...ok, path: '/etc' }), ok)
  for (const bad of [{ root: '../x' }, { type: 'svg' }, { size: 9e9 }, { w: 0 }, { h: 1.5 }]) assert.equal(cleanPicture({ ...ok, ...bad }), null)
})

test('chat: a mention names one person, even when handles match', async t => {
  const one = { id: '1'.repeat(64), handle: 'acidburn' }; const two = { id: '2'.repeat(64), handle: 'acidburn' }; const dot = { id: '3'.repeat(64), handle: 'a.b (x)' }
  const ids = (text, picked) => mentioned(text, [one, two, dot], picked).map(p => p.id[0]).join('')
  assert.equal(ids('hey @AcidBurn!'), '12'); assert.equal(ids('hey @acidburn', new Map([['acidburn', two.id]])), '2')
  assert.equal(ids('me@acidburn.com @acidburner @aXb (x)'), ''); assert.equal(ids('(@a.b (x))'), '3')
  assert.deepEqual(typing('hi @ac', 6), { word: 'ac', from: 3, to: 6 }); assert.equal(typing('me@ac', 5), null)

  const { make } = await world(t)
  const a = await make(0); const b = await make(1); await Promise.all([linked(a, b), linked(b, a)])
  await a.api.say({ room: '#lobby', text: 'yo @node1', at: [{ id: b.id, name: 'node1', junk: 1 }, { id: 'nope', name: 'x' }] })
  assert.deepEqual((await says(b, 'yo @node1')).at, [{ id: b.id, name: 'node1' }])
})
