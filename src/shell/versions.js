import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// The part of the app that only an installer can replace. It picks which version of the rest to run:
// the one it came with, or a newer one the update button saved.

const numbers = v => /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v) ? v.split('.').map(Number) : null
/** True if a is a later version than b. */
export function newer (a, b) {
  const x = numbers(a); const y = numbers(b)
  if (!x || !y) return false
  const i = x.findIndex((n, k) => n !== y[k])
  return i >= 0 && x[i] > y[i]
}

const TRIES = 2 // launches a new version gets to prove itself

export class Versions {
  /** built: { version, shell } of the installed app; dir: where updates are kept. */
  constructor (dir, built) {
    this.dir = dir
    this.built = built
    this.file = path.join(dir, 'state.json')
    try { this.state = JSON.parse(fs.readFileSync(this.file, 'utf8')) } catch {}
    if (!this.state || typeof this.state !== 'object') this.state = {}
    this.running = null
  }

  _save () {
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.state))
    fs.renameSync(this.file + '.tmp', this.file)
  }

  _usable (v) { return !!v && v.shell === this.built.shell && newer(v.version, this.built.version) && fs.existsSync(path.join(this.dir, v.version, 'package.json')) }

  /** Folder to run from, or null for the installed version. Counts launches of a version not yet known to work. */
  choose () {
    const s = this.state
    if (s.next && (!this._usable(s.next) || s.next.tries >= TRIES)) this._reject()
    if (s.next) { s.next.tries++; this._save(); return this._run(s.next) }
    if (s.good && !this._usable(s.good)) { delete s.good; this._save() }
    this._clean()
    return s.good ? this._run(s.good) : null
  }

  _run (v) { this.running = v.version; return path.join(this.dir, v.version) }

  _reject () {
    // Outgrown by a newer installer is not the same as broken.
    if (this._usable(this.state.next)) this.state.failed = this.state.next.version
    delete this.state.next
    this._save()
  }

  /** The running version could not start. */
  fail () { if (this.state.next) this._reject(); else if (this.running) { this.state.failed = this.running; delete this.state.good; this._save() } }

  /** The running version opened and works, so it is the one to go back to from now on. */
  confirm () {
    const { next } = this.state
    if (!next || next.version !== this.running) return
    this.state.good = { version: next.version, shell: next.shell }
    delete this.state.next; delete this.state.failed
    this._save()
    this._clean()
  }

  /** Save a checked update, to run at the next launch. */
  install ({ version, shell }, files) {
    if (shell !== this.built.shell || !newer(version, this.running || this.built.version)) throw new Error('That update doesn’t fit this version')
    const to = path.join(this.dir, version); const tmp = to + '.tmp'
    fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(to, { recursive: true, force: true })
    for (const [name, data] of Object.entries(files)) {
      if (!/^(package\.json|(src|dist-ui|assets)(\/[\w-][\w.@-]*)+)$/.test(name)) throw new Error('That update has an odd file in it')
      const p = path.join(tmp, name)
      fs.mkdirSync(path.dirname(p), { recursive: true })
      fs.writeFileSync(p, Buffer.from(data, 'base64'))
    }
    fs.renameSync(tmp, to)
    this.state.next = { version, shell, tries: 0 }
    this._save()
  }

  _clean () {
    const keep = new Set([this.state.good?.version, this.state.next?.version, this.running])
    let list = []
    try { list = fs.readdirSync(this.dir, { withFileTypes: true }) } catch {}
    for (const d of list) if (d.isDirectory() && !keep.has(d.name)) fs.rmSync(path.join(this.dir, d.name), { recursive: true, force: true })
  }
}

/** Names everything an update can't replace. Two versions with the same id can run each other's code. */
export function shellId (root) {
  const h = crypto.createHash('sha256')
  const { packages } = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
  for (const [name, p] of Object.entries(packages).sort(([a], [b]) => a < b ? -1 : 1)) if (name && (name === 'node_modules/electron' || !p.dev)) h.update(`${name} ${p.version} ${p.integrity || ''}\n`)
  const add = dir => { for (const f of fs.readdirSync(path.join(root, dir)).sort()) { const p = dir + '/' + f; if (fs.statSync(path.join(root, p)).isDirectory()) add(p); else h.update(p + '\n' + fs.readFileSync(path.join(root, p), 'utf8').replaceAll('\r\n', '\n')) } }
  add('src/shell'); add('vendor')
  return h.digest('hex').slice(0, 32)
}
