import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Versions, newer, shellId } from '../src/shell/versions.js'
import { Updater } from '../src/main/updater.js'
import { pack, publicKey } from '../scripts/update-package.mjs'

const temp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-update-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d }
const FILES = { 'package.json': Buffer.from('{}').toString('base64'), 'assets/tray@2x.png': '' }
const built = { version: '1.0.0', shell: 'abc' }

test('update: version order', () => {
  assert.ok(newer('1.10.0', '1.9.9') && newer('2.0.0', '1.99.99'))
  for (const [a, b] of [['1.0.0', '1.0.0'], ['1.0.0', '1.0.1'], ['x', '1.0.0'], ['../../x', '1.0.0'], ['1.2', '1.0.0']]) assert.equal(newer(a, b), false)
})

test('update: a version that never opens is undone, one that works is kept', t => {
  const dir = temp(t); const boot = (b = built) => { const v = new Versions(dir, b); return [v, v.choose()] }
  let [v, at] = boot(); assert.equal(at, null)
  v.install({ version: '1.0.1', shell: 'abc' }, FILES)
  ;[v, at] = boot(); assert.equal(at, path.join(dir, '1.0.1')); v.confirm()
  v.install({ version: '1.0.2', shell: 'abc' }, FILES)
  boot(); boot(); [v, at] = boot() // two silent failures
  assert.equal(at, path.join(dir, '1.0.1')); assert.equal(v.state.failed, '1.0.2'); assert.ok(!fs.existsSync(path.join(dir, '1.0.2')))
  assert.throws(() => v.install({ version: '1.0.1', shell: 'abc' }, FILES)); assert.throws(() => v.install({ version: '1.0.3', shell: 'other' }, FILES))
  for (const bad of ['../x.js', 'src/../../x', '/etc/x', 'src/.x', 'node_modules/a.js']) assert.throws(() => v.install({ version: '1.0.3', shell: 'abc' }, { ...FILES, [bad]: '' }), /odd file/)
  // A newer installer wins over an older update, and is not held against it.
  ;[v, at] = boot({ version: '1.1.0', shell: 'def' }); assert.equal(at, null); assert.equal(fs.existsSync(path.join(dir, '1.0.1')), false)
})

test('update: only a genuine, matching package is installed', async t => {
  const dir = temp(t); const out = temp(t); const key = path.join(out, 'key.pem'); const other = path.join(out, 'other.pem')
  for (const f of [key, other]) fs.writeFileSync(f, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }))
  const root = path.resolve('.'); const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
  if (!fs.existsSync('dist-ui')) { fs.mkdirSync('dist-ui'); t.after(() => fs.rmSync('dist-ui', { recursive: true })) }
  pack(root, out, key)
  const served = {}; for (const f of ['update.json', 'Ghostwire-update.gz']) served[f] = fs.readFileSync(path.join(out, f))
  const latest = () => JSON.stringify({ tag_name: 'v' + version, body: '### New\n- things', assets: Object.keys(served).map(name => ({ name, browser_download_url: name })) })
  const make = (over = {}) => new Updater({ versions: new Versions(dir, { version: '0.0.1', shell: shellId(root) }), version: '0.0.1', latest: 'latest', key: publicKey(key), fetch: async u => new Response(u === 'latest' ? latest() : served[u]), ...over })

  let u = make({ key: publicKey(other) }); await u.check(); assert.equal(u.state.found.easy, false); assert.equal(await u.install(), false)
  u = make({ key: '' }); await u.check(); assert.equal(u.state.found.easy, false)
  u = make({ versions: new Versions(dir, { version: '0.0.1', shell: 'older' }) }); await u.check(); assert.equal(u.state.found.easy, false, 'needs the installer')
  u = make({ version }); await u.check(); assert.equal(u.state.found, null)
  u = make({ fetch: async () => new Response('', { status: 403 }) }); await u.check(); assert.match(u.state.error, /busy/)

  u = make(); await u.check(); assert.equal(u.state.found.easy, true); assert.match(u.state.found.notes, /things/)
  const good = served['Ghostwire-update.gz']; served['Ghostwire-update.gz'] = Buffer.concat([good.subarray(0, -1), Buffer.from([1])])
  assert.equal(await u.install(), false); assert.match(u.state.error, /damaged/); assert.equal(fs.existsSync(path.join(dir, version)), false)
  served['Ghostwire-update.gz'] = good; assert.equal(await u.install(), true); assert.ok(fs.existsSync(path.join(dir, version, 'src/engine/index.js')))
})
