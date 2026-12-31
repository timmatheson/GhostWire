// Packs the parts of the app an update can replace, and signs them.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { shellId } from '../src/shell/versions.js'

export const KEY_FILE = process.env.GHOSTWIRE_UPDATE_KEY || path.join(os.homedir(), '.config', 'ghostwire', 'update-key.pem')
export const publicKey = file => crypto.createPublicKey(fs.readFileSync(file)).export({ type: 'spki', format: 'der' }).toString('base64')

export function pack (root, out, keyFile = KEY_FILE) {
  const { name, version, type } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const files = { 'package.json': Buffer.from(JSON.stringify({ name, version, type })).toString('base64') }
  const add = (dir, ok = () => true) => { for (const d of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) { const p = dir + '/' + d.name; if (d.name.startsWith('.')) continue; if (d.isDirectory()) add(p, ok); else if (ok(d.name)) files[p] = fs.readFileSync(path.join(root, p)).toString('base64') } }
  add('src/main'); add('src/engine'); add('src/shell'); add('dist-ui'); add('assets', f => f.endsWith('.png'))
  const data = zlib.gzipSync(JSON.stringify(files), { level: 9 })
  const manifest = JSON.stringify({ version, shell: shellId(root), size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') })
  const sig = crypto.sign(null, Buffer.from(manifest), fs.readFileSync(keyFile)).toString('base64')
  fs.writeFileSync(path.join(out, 'Ghostwire-update.gz'), data)
  fs.writeFileSync(path.join(out, 'update.json'), JSON.stringify({ manifest, sig }))
  return data.length
}

// `npm run update-key`: make the signing key once, and put its public half in the app.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(KEY_FILE)) {
    fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true, mode: 0o700 })
    fs.writeFileSync(KEY_FILE, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
    console.log('Made a new signing key: ' + KEY_FILE)
  } else console.log('Using the signing key you already have: ' + KEY_FILE)
  const to = 'src/main/update-key.js'
  fs.writeFileSync(to, fs.readFileSync(to, 'utf8').replace(/UPDATE_KEY = '.*'/, `UPDATE_KEY = '${publicKey(KEY_FILE)}'`))
  console.log(`Its public half is now in ${to}. Commit that file.\nBack up the private key somewhere safe and never share it: without it you can't update people's apps, and anyone who has it can.`)
}
