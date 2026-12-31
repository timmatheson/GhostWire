import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { promisify } from 'node:util'
import { newer } from '../shell/versions.js'
import { UPDATE_KEY } from './update-key.js'

const LATEST = 'https://api.github.com/repos/timmatheson/GhostWire/releases/latest'
export const DOWNLOADS = 'https://github.com/timmatheson/GhostWire/releases/latest'
const MAX = 30 * 1024 * 1024
const gunzip = promisify(zlib.gunzip)

/** The signed description of an update, or null if it isn't genuine. */
export function readManifest (text, key) {
  try {
    const { manifest, sig } = JSON.parse(text)
    const pub = crypto.createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' })
    if (!crypto.verify(null, Buffer.from(manifest), pub, Buffer.from(sig, 'base64'))) return null
    return JSON.parse(manifest)
  } catch { return null }
}

/** Finds, checks and saves new versions. Nothing is installed unless someone presses the button. */
export class Updater {
  constructor ({ versions, version, fetch, onChange = () => {}, key = UPDATE_KEY, latest = LATEST }) {
    Object.assign(this, { versions, version, fetch, onChange, key, latest })
    // A version that didn't open is still listed, but not offered again.
    this.state = { version, found: null, checking: false, installing: false, checked: 0, error: '', failed: versions.state.failed || '' }
  }

  _set (patch) { this.state = { ...this.state, ...patch }; this.onChange(this.state) }

  async _get (url, max) {
    const r = await this.fetch(url, { headers: { accept: url === this.latest ? 'application/vnd.github+json' : 'application/octet-stream', 'user-agent': 'Ghostwire' }, signal: AbortSignal.timeout(120000) })
    if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'GitHub is busy. Try again in an hour.' : 'Could not reach GitHub')
    const parts = []; let size = 0
    for await (const p of r.body) { size += p.length; if (size > max) throw new Error('That update is too big to be right'); parts.push(p) }
    return Buffer.concat(parts)
  }

  async check () {
    if (this.state.checking || this.state.installing) return
    this._set({ checking: true, error: '' })
    try {
      const r = JSON.parse(await this._get(this.latest, 1024 * 1024))
      const version = String(r.tag_name).replace(/^v/, '')
      let found = null; this.update = null
      if (newer(version, this.version)) {
        const asset = name => r.assets?.find(a => a.name === name)?.browser_download_url
        const info = this.key && asset('update.json') && asset('Ghostwire-update.gz')
        const m = info && readManifest(await this._get(asset('update.json'), 64 * 1024), this.key)
        // Anything the installed app can't take on its own needs the full installer.
        const easy = !!m && m.version === version && m.shell === this.versions.built.shell && version !== this.versions.state.failed
        if (easy) this.update = { ...m, url: asset('Ghostwire-update.gz') }
        found = { version, notes: String(r.body || '').slice(0, 20000), date: r.published_at, easy, size: easy ? m.size : 0 }
      }
      this._set({ checking: false, found, checked: Date.now() })
    } catch (err) { this._set({ checking: false, error: /GitHub/.test(err.message) ? err.message : 'Could not check for updates. Are you online?' }) }
  }

  /** Download, verify and save. True means a restart will run the new version. */
  async install () {
    const u = this.update
    if (!u || this.state.installing) return false
    this._set({ installing: true, error: '' })
    try {
      const packed = await this._get(u.url, MAX)
      if (crypto.createHash('sha256').update(packed).digest('hex') !== u.sha256) throw new Error('The update arrived damaged. Try again.')
      const files = JSON.parse(await gunzip(packed, { maxOutputLength: MAX * 4 }))
      this.versions.install(u, files)
      return true
    } catch (err) { this._set({ installing: false, error: err.message }); return false }
  }
}
