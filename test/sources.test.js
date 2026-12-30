import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { world, until } from './world.js'
import { parseFeed, parseSource } from '../src/engine/torznab.js'
import { SoundCloud } from '../src/engine/soundcloud.js'

const HASH = 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a'
const serve = (t, fn) => new Promise(resolve => { const s = http.createServer(fn).listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${s.address().port}`)); t.after(() => { s.closeAllConnections(); s.close() }) })
const feed = base => `<?xml version="1.0"?><rss xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel>
<item><title>Night &amp; Day &#x2013; Live</title><guid>1</guid><pubDate>Tue, 22 Jun 2026 06:54:22 +0100</pubDate><size>1048576</size><link>${base}/dl?apikey=sekrit&amp;id=1</link><torznab:attr name="category" value="3000"/><torznab:attr name="category" value="3040"/><torznab:attr name="seeders" value="12"/><torznab:attr name="peers" value="15"/><torznab:attr name="infohash" value="${HASH.toUpperCase()}"/></item>
<item><title><![CDATA[<b>CDATA</b> title]]></title><enclosure url="magnet:?xt=urn:btih:${HASH}&amp;dn=x" length="77" type="application/x-bittorrent"/></item>
<item><title>Bad link</title><link>file:///etc/passwd</link></item></channel></rss>`

test('torznab: add a source, search it, and grab through a redirect to a magnet', async t => {
  const { make } = await world(t)
  const seen = []
  const base = await serve(t, (req, res) => {
    const u = new URL(req.url, 'http://x'); seen.push(u)
    if (u.pathname === '/dl') return res.writeHead(302, { location: `magnet:?xt=urn:btih:${HASH}&dn=Night` }).end()
    if (u.pathname === '/html') return res.end('<html>log in</html>')
    if (u.searchParams.get('apikey') !== 'sekrit') return res.end('<?xml version="1.0"?><error code="100" description="Invalid API Key"/>')
    res.end(u.searchParams.get('t') === 'caps' ? '<caps><server title="x"/></caps>' : feed(base))
  })
  const e = await make(0)
  await assert.rejects(e.api.addSource({ name: 'Mine', url: base + '/api', key: 'wrong' }), /Invalid API Key/)
  await assert.rejects(e.api.addSource({ name: 'Mine', url: base + '/html' }), /did not answer/)
  await assert.rejects(e.api.addSource({ url: 'ftp://x' }), /http/)
  assert.equal(e.config.sources.length, 0)
  await e.api.addSource({ name: 'Mine', url: base + '/api?apikey=sekrit&t=search' })
  await assert.rejects(e.api.addSource({ url: base + '/api', key: 'sekrit' }), /already/)
  const [src] = e.publicConfig().sources
  const hits = await e.api.torrentSearch({ id: src.id, text: 'night', kind: 'audio' })
  assert.equal(seen.at(-1).searchParams.get('cat'), '3000')
  assert.deepEqual(hits.map(h => [h.title, h.size, h.seeds, h.leechers, h.kind, h.hash]), [['Night & Day – Live', 1048576, 12, 3, 'audio', HASH], ['<b>CDATA</b> title', 77, null, null, 'other', HASH]])
  assert.ok(!JSON.stringify([hits, e.publicConfig(), e.pushes]).includes('sekrit'), 'the key never reaches the interface')
  assert.equal(await e.api.grab(hits[0].id), HASH)
  assert.deepEqual([e.torrents.list()[0].hash, e.torrents.list()[0].name], [HASH, 'Night'])
  await assert.rejects(e.api.grab('nope'), /Search again/)
  e.api.removeSource(src.id); assert.equal(e.publicConfig().sources.length, 0)
})

test('torznab: odd feeds are handled', () => {
  assert.deepEqual(parseFeed('<rss><channel></channel></rss>'), [])
  assert.equal(parseFeed('<item><title>a&#0;&#x110000;b</title><link>http://x/y</link></item>')[0].title, 'ab')
  assert.equal(parseSource({ url: 'http://127.0.0.1:9117/api/v2.0/indexers/all/results/torznab/' }).url, 'http://127.0.0.1:9117/api/v2.0/indexers/all/results/torznab/api')
})

test('soundcloud: search with one reused token, and it never saves tracks', async t => {
  let tokens = 0; let valid = 'tok1'; const auths = []
  const base = await serve(t, (req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/oauth/token') { auths.push(req.headers.authorization); if (req.headers.authorization !== 'Basic ' + Buffer.from('cid:sec').toString('base64')) return res.writeHead(401).end('{}'); valid = 'tok' + ++tokens; return res.end(JSON.stringify({ access_token: valid, expires_in: 3600 })) }
    if (req.headers.authorization !== 'OAuth ' + valid) return res.writeHead(401).end('{}')
    res.end(JSON.stringify([{ urn: 'soundcloud:tracks:1', title: 'Song', user: { username: 'vela' }, duration: 61000, permalink_url: 'https://soundcloud.com/vela/song', downloadable: true, download_url: 'https://x/secret', license: 'cc-by' }, { id: 2, title: 'bad', permalink_url: 'javascript:alert(1)' }]))
  })
  const saved = {}
  const sc = new SoundCloud(saved, () => {}, { api: base, auth: base + '/oauth/token' })
  await assert.rejects(sc.search('x'), /Connect/)
  await assert.rejects(sc.connect({ id: 'cid', secret: 'no' }), /did not accept/)
  assert.equal(sc.ready, false)
  await sc.connect({ id: 'cid', secret: 'sec' })
  const [[hit, ...rest]] = await Promise.all([sc.search('a'), sc.search('b')])
  assert.equal(tokens, 1); assert.equal(rest.length, 0)
  assert.deepEqual([hit.title, hit.user, hit.secs, hit.free, hit.license, hit.page], ['Song', 'vela', 61, true, 'CC BY', 'https://soundcloud.com/vela/song'])
  assert.ok(!JSON.stringify(hit).includes('x/secret'))
  valid = 'revoked'; await sc.search('c'); assert.equal(tokens, 2, 'a rejected token is replaced once')
  sc.disconnect(); assert.deepEqual(saved, {})
})

test('single files can be kept private and shared again', async t => {
  const { make } = await world(t)
  const a = await make(0, { 'one.txt': 'first file', 'two.txt': 'second file' })
  const one = a.libraryInfo().items.find(i => i.name === 'one.txt')
  a.api.shareFiles({ roots: [one.root], shared: false })
  assert.equal(a.library.shared(one.root), null)
  assert.deepEqual(a.library.sharedList().map(e => e.name), ['two.txt'])
  await a.library.rescan()
  assert.equal(a.library.shared(one.root), null, 'still private after a rescan')
  a.api.shareFiles({ roots: [one.root], shared: true })
  assert.ok(a.library.shared(one.root))
})

test('torrents can stop when they finish', async t => {
  const { make } = await world(t)
  const a = await make(0, { 'set/one.bin': Buffer.alloc(300000, 7) }); const b = await make(1)
  b.api.set({ seedAfter: false })
  const { hash } = await a.api.createTorrent(path.join(a.dl, 'set'))
  await b.api.addTorrent(await fs.readFile(a.torrents._file(hash)))
  const live = await until(() => b.torrents.live.get(hash), 5000)
  live.addPeer('127.0.0.1:' + a.torrents.client.torrentPort)
  const row = await until(() => b.torrents.list().find(r => r.state === 'paused'), 20000, 'stop after finishing')
  assert.equal(row.progress, 1)
})
