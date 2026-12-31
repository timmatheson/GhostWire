// Builds every installer on this Mac, tries the one it can run, and uploads them all as a draft release.
// Usage: npm run release [-- --build-only]
import { spawn, execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pack, publicKey, KEY_FILE } from './update-package.mjs'
import { UPDATE_KEY } from '../src/main/update-key.js'

const buildOnly = process.argv.includes('--build-only')
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const tag = 'v' + version
const work = path.resolve('release', tag)
const out = path.join(work, 'upload')
const quiet = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const stop = why => { console.error('✖ ' + why); process.exit(1) }
const step = async (name, fn) => { const t = Date.now(); console.log('… ' + name); const v = await fn(); console.log(`✔ ${name} (${Math.round((Date.now() - t) / 1000)}s)`); return v }
/** Run a command, keeping its output in a log and showing the end of it only if it fails. */
const run = (name, cmd, args) => new Promise((resolve, reject) => {
  const log = path.join(work, name + '.log')
  const file = fs.openSync(log, 'w')
  spawn(cmd, args, { stdio: ['ignore', file, file] }).on('error', reject).on('exit', code => {
    fs.closeSync(file)
    if (!code) return resolve()
    console.error(fs.readFileSync(log, 'utf8').split('\n').slice(-30).join('\n'))
    reject(new Error(`${name} failed. The full log is ${log}`))
  })
})

if (process.platform !== 'darwin') stop('Mac installers can only be built on a Mac.')
// People's apps only accept updates signed by the key they already know.
const signed = fs.existsSync(KEY_FILE) && publicKey(KEY_FILE) === UPDATE_KEY
if (!signed && !buildOnly) stop('The update key is missing or doesn’t match src/main/update-key.js. Run npm run update-key once, or restore your backup.')
let head
if (!buildOnly) {
  if (quiet('git', ['status', '--porcelain'])) stop('There are uncommitted changes. A release has to match a commit.')
  head = quiet('git', ['rev-parse', 'HEAD'])
  quiet('git', ['fetch', '--tags', 'origin'])
  try { quiet('git', ['merge-base', '--is-ancestor', head, 'origin/main']) } catch { stop('This commit is not on origin/main yet. Push it first.') }
  let tagged
  try { tagged = quiet('git', ['rev-parse', tag + '^{commit}']) } catch {}
  if (tagged && tagged !== head) stop(`${tag} already names another commit. Raise the version in package.json first.`)
  let exists = false
  try { quiet('gh', ['release', 'view', tag]); exists = true } catch (err) { if (!/release not found/i.test(err.stderr)) stop('Could not ask GitHub about releases: ' + err.stderr) }
  if (exists) stop(`A ${tag} release already exists. Delete that draft, or raise the version.`)
}

fs.rmSync(work, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
try {
  // Tests go first and alone: some of them measure time, and a busy machine would throw them off.
  await step('tests', () => run('test', process.execPath, ['test/run.mjs']))
  await step('interface', () => run('ui', process.execPath, ['scripts/build-ui.mjs']))
  await step('installers for Mac, Windows and Linux', async () => {
    const done = await Promise.allSettled(['mac', 'win', 'linux'].map(os => run(os, process.execPath, ['node_modules/electron-builder/cli.js', '--publish', 'never', '--' + os, '-c.directories.output=' + path.join(work, os)])))
    const bad = done.find(d => d.reason); if (bad) throw bad.reason
  })
  // Rosetta or not, the Mac we are on can run its own build.
  const app = path.join(work, 'mac', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'Ghostwire.app')
  await step('the packaged app opens, five times', async () => {
    quiet('codesign', ['--verify', '--deep', '--strict', app])
    await run('open', process.execPath, ['test/ui.mjs', path.join(app, 'Contents/MacOS/Ghostwire'), '--reopen'])
  })

  // The website links to these names.
  const names = [['mac', '-arm64.dmg', 'mac-apple-silicon.dmg'], ['mac', '-x64.dmg', 'mac-intel.dmg'], ['win', '.exe', 'windows.exe'], ['linux', '.deb', 'linux.deb'], ['linux', '.AppImage', 'linux.AppImage']]
  const sums = names.map(([os, end, name]) => {
    const found = fs.readdirSync(path.join(work, os)).filter(f => f.startsWith('Ghostwire-') && f.endsWith(end))
    if (found.length !== 1) throw new Error(`Expected one ${end} file, found ${found.length}`)
    const file = path.join(out, 'Ghostwire-' + name)
    fs.renameSync(path.join(work, os, found[0]), file)
    return `${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}  Ghostwire-${name}`
  })
  if (signed) console.log(`Update for people who already have the app: ${(pack('.', out) / 1e6).toFixed(1)} MB`)
  fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), sums.join('\n') + '\n')
  console.log(sums.join('\n'))
  if (buildOnly) { console.log('Built, not uploaded: ' + out); process.exit(0) }

  await step('upload the draft', () => run('upload', 'gh', ['release', 'create', tag, ...fs.readdirSync(out).map(f => path.join(out, f)), '--draft', '--target', head, '--title', 'Ghostwire ' + version, '--notes', 'Draft']))
} catch (err) { stop(err.message) }
try {
  quiet('gh', ['workflow', 'run', 'check-release.yml', '--ref', 'main', '-f', 'tag=' + tag])
  console.log('GitHub is now opening the installers this Mac can’t run. Follow along with: gh run list -w check-release.yml')
} catch (err) { console.error('! The draft is up, but the check on other systems did not start: ' + err.stderr) }
console.log(`${tag} is a draft. Write its notes, which the app shows beside the update button, and publish it: gh release view ${tag} --web`)
