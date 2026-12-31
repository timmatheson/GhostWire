import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Client } from '../src/client.js'
import { world, until, screen, enter, sound } from './world.js'

test('hostile text cannot reach the terminal', async t => {
  const make = await world(t)
  const engine = await make('tty'); const c = new Client(engine)
  const nasty = 'a\x1b]0;pwn\x07b\u009b31mc\u009d52;c;x\u009cd\u202ee\nf\u{1f47b}é'
  const id = 'ab'.repeat(32)
  const hit = { root: 'cd'.repeat(32), name: nasty, dir: nasty, size: 5, kind: 'other', ext: nasty, owner: id, handle: nasty, meta: { title: nasty, artist: nasty } }
  c.search = { ...c.search, text: nasty, id: 'x', asked: 1 }
  c.onPush('results', { id: 'x', hits: [hit] }); sound(c)
  c.tick = { ...c.tick, peers: [{ id, handle: nasty, status: nasty, files: 1, bytes: 1, rooms: ['#lobby'], down: 0, up: 0 }], transfers: [{ id: '1', root: hit.root, name: nasty, size: 5, received: 1, state: 'error', error: nasty, added: 1, speed: 0, sources: 0 }] }
  engine._log('rooms', '#lobby', { room: '#lobby', from: id, handle: nasty, ts: Date.now(), text: nasty + ' ' + 'x'.repeat(500) })
  engine._log('dms', id, { with: id, from: id, handle: nasty, ts: Date.now(), text: nasty })
  engine.emit('push', 'notice', { level: 'error', text: nasty }); engine.emit('push', 'done', { name: nasty })
  c.browsing = { id, handle: nasty, items: [hit] }
  for (const v of ['search', 'people', 'chat', 'transfers', 'library', 'setup']) { c.go(v); sound(c) }
  c.browsing = null; c.go('people'); sound(c)
  await c.command('whois', id); sound(c); c.modal = null
  c.go('search'); await c.command('link'); sound(c); c.modal = null
  c.paste(nasty); sound(c); assert.doesNotMatch(c.input.join(''), /[\x00-\x1f\x7f-\x9f]/)
})

test('names cannot be used to impersonate, and risky folders are refused', async t => {
  const make = await world(t)
  const engine = await make('tty'); const c = new Client(engine)
  c.tick = { ...c.tick, peers: ['aa11', 'bb22'].map(p => ({ id: p.repeat(16), handle: 'tim', files: 0, bytes: 0, rooms: [] })) }
  await assert.rejects(c.command('msg', 'tim hi'), /More than one/)
  assert.equal(c.who('tim#aa11').id, 'aa11'.repeat(16)); assert.equal(c.who('bb22').id, 'bb22'.repeat(16))
  await assert.rejects(c.command('share', os.homedir()), /home folder/)
  const link = path.join(engine.base, 'innocent'); await fs.symlink('/', link)
  await assert.rejects(c.command('share', link), /entire drive/)
  await fs.mkdir(path.join(engine.base, '.ssh')); await fs.symlink(path.join(engine.base, '.ssh'), path.join(engine.base, 'notes'))
  await assert.rejects(c.command('share', path.join(engine.base, 'notes')), /Hidden folders/)
  // a failed command stays on the line so it can be fixed
  enter(c, '/browse nobody'); await until(() => /No one here/.test(screen(c)), 'error'); assert.equal(c.input.join(''), '/browse nobody')
})
