import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import crypto from 'node:crypto'
import { Client } from '../src/client.js'
import { world, until, screen, type, press, enter, sound } from './world.js'

test('talks to the desktop engine both ways: search, download, serve, browse, chat', async t => {
  const make = await world(t)
  const song = crypto.randomBytes(3 * 1024 * 1024 + 77); const mine = crypto.randomBytes(700 * 1024)
  const tim = await make('tim', { 'Album/Ghost Song.bin': song, 'Album/Two.txt': 'two', 'evil.exe': 'MZ' })
  const engine = await make('tty', { 'Sheer/Organ.bin': mine })
  const c = new Client(engine)
  await until(() => engine.net.peers.get(tim.id)?.profile && tim.net.peers.get(engine.id)?.profile, 'link')
  sound(c)

  // search and download by keyboard
  enter(c, 'ghost song')
  await until(() => c.search.hits.size === 1, 'hit')
  assert.match(screen(c), /Ghost Song\.bin/); sound(c)
  enter(c)
  const done = await until(() => engine.transfers.items.find(x => x.state === 'done'), 'download')
  assert.ok((await fs.readFile(done.path)).equals(song))
  enter(c, '/transfers'); await until(() => /Finished/.test(screen(c)), 'finished row'); sound(c)

  // the other side finds and downloads from us
  const q = tim.api.search({ text: 'organ' })
  const hit = (await until(() => tim.got.find(([n, d]) => n === 'results' && d.id === q.id), 'reply'))[1].hits[0]
  tim.api.download({ ...hit, owners: [hit.owner] })
  const theirs = await until(() => tim.transfers.items.find(x => x.state === 'done'), 'their download')
  assert.ok((await fs.readFile(theirs.path)).equals(mine))
  await until(() => /Last sent: Organ\.bin to tim#/.test(screen(c)), 'upload note')

  // browse, filter, mark, whole folder
  enter(c, '/browse tim')
  await until(() => c.browsing && !c.browsing.loading, 'browse')
  assert.equal(c.browsing.items.length, 3 + (c.browsing.items.some(i => i.name === 'Organ.bin') ? 1 : 0))
  type(c, 'two'); assert.equal(c.list().items.length, 1); sound(c)
  enter(c, '')
  await until(() => engine.transfers.items.find(x => x.name === 'Two.txt' && x.state === 'done'), 'two')
  assert.equal(await fs.readFile(engine.transfers.items.find(x => x.name === 'Two.txt').path, 'utf8'), 'two')
  press(c, 'escape'); type(c, 'evil'); enter(c)
  assert.match(screen(c), /can be harmful.*\(y\/n\)/s)
  c.key('n', { name: 'n' }); assert.ok(!engine.transfers.items.some(x => x.name === 'evil.exe'))
  press(c, 'escape')

  // rooms, private rooms, direct messages
  enter(c, '/chat'); enter(c, 'hello wire')
  await until(() => tim.got.some(([n, d]) => n === 'room' && d.text === 'hello wire' && d.from === engine.id), 'our room message')
  tim.api.say({ room: '#lobby', text: 'hi from the desktop' })
  await until(() => /<tim#\w{4}> hi from the desktop/.test(screen(c)), 'their room message'); sound(c)
  enter(c, '/join crew k1'); tim.api.joinRoom({ name: 'crew', secret: 'k1' })
  await until(() => engine.net.list().find(p => p.id === tim.id)?.rooms.includes('#crew') && tim.net.list().find(p => p.id === engine.id)?.rooms.includes('#crew'), 'crew')
  enter(c, 'secret')
  await until(() => tim.got.some(([n, d]) => n === 'room' && d.room === '#crew' && d.text === 'secret'), 'crew message')
  enter(c, '/msg tim psst //not a command')
  await until(() => tim.got.some(([n, d]) => n === 'dm' && d.text === 'psst //not a command'), 'dm')
  enter(c, '/library')
  tim.api.dm({ id: engine.id, text: 'got it' })
  await until(() => /Message from tim#\w{4}: got it/.test(screen(c)), 'dm notice')
  assert.match(screen(c), /Chat\(1\)/)

  // replies, mentions and pictures
  enter(c, '/chat'); c.openChannel('#lobby')
  const asked = tim.logs.data.rooms['#lobby'].find(m => m.text === 'hello wire')
  tim.api.say({ room: '#lobby', text: 'hello back', re: asked.id })
  await until(() => /<tim#\w{4}> \[re tty#\w{4}\] hello back/.test(screen(c)), 'their reply')
  const gif = Buffer.alloc(2048); gif.write('GIF89a', 'latin1'); gif.writeUInt16LE(320, 6); gif.writeUInt16LE(200, 8)
  tim.api.say({ room: '#lobby', text: '', picture: gif })
  await until(() => /<tim#\w{4}> \[picture, 320x200, 2\.0 KB\]/.test(screen(c)), 'their picture'); sound(c)
  enter(c, '/library'); let bells = 0; c.bell = () => bells++
  tim.api.say({ room: '#lobby', text: 'look at this', at: [{ id: engine.id, name: 'someone' }] })
  await until(() => bells === 1, 'mention')

  // hiding one file really stops serving it
  type(c, 'organ'); c.setInput(''); c.cursors.library = { key: null, index: c.list().items.findIndex(f => f.name === 'Organ.bin'), top: 0 }
  enter(c, '/unshare')
  assert.equal(await tim.net.peers.get(engine.id).request({ t: 'have', root: hit.root }), false)
  for (const v of ['/people', '/setup', '/help']) { enter(c, v); sound(c) }
  press(c, 'escape')

  // a message to someone who has gone is an error, and what you typed comes back
  await tim.stop()
  await until(() => !engine.net.peers.has(tim.id), 'tim to leave')
  c.openChannel(tim.id); enter(c, 'still there?')
  await until(() => /That user is offline/.test(screen(c)), 'offline error')
  assert.equal(c.input.join(''), 'still there?')
})

