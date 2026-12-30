// SoundCloud search through the official API, with the user's own API key.
// Their API terms forbid apps from saving tracks, even ones the artist lets people download,
// so Ghostwire finds the track and hands over to SoundCloud's own page for the download.
import { cleanText } from './util.js'

const API = 'https://api.soundcloud.com'
const AUTH = 'https://secure.soundcloud.com/oauth/token'
const LICENSE = { 'cc-by': 'CC BY', 'cc-by-sa': 'CC BY-SA', 'cc-by-nc': 'CC BY-NC', 'cc-by-nd': 'CC BY-ND', 'cc-by-nc-sa': 'CC BY-NC-SA', 'cc-by-nc-nd': 'CC BY-NC-ND', 'no-rights-reserved': 'Public domain' }
const https = u => { try { const v = new URL(u); return v.protocol === 'https:' ? v.href : null } catch { return null } }

export class SoundCloud {
  /** @param saved { id, secret, token, refresh, expires } kept in the config file */
  constructor (saved, save, { api = API, auth = AUTH } = {}) { this.saved = saved; this.save = save; this.api = api; this.auth = auth }

  get ready () { return !!(this.saved.id && this.saved.secret) }

  async connect ({ id, secret }) {
    const next = { id: String(id || '').trim().slice(0, 200), secret: String(secret || '').trim().slice(0, 200) }
    if (!next.id || !next.secret) throw new Error('Enter both the client ID and the client secret')
    const before = { ...this.saved }
    this._replace(next)
    try { await this._token() } catch (err) { this._replace(before); throw err }
  }

  disconnect () { this._replace({}) }

  _replace (v) { for (const k of Object.keys(this.saved)) delete this.saved[k]; Object.assign(this.saved, v); this.save() }

  /** Tokens are rationed (50 per 12 hours), so keep and refresh them. Calls share one request. */
  _token () {
    if (this.saved.token && this.saved.expires > Date.now() + 60000) return Promise.resolve(this.saved.token)
    this.pending ??= this._fetchToken().finally(() => { this.pending = null })
    return this.pending
  }

  async _fetchToken () {
    const s = this.saved; const { id, secret, refresh } = s
    const post = (body, headers) => fetch(this.auth, { method: 'POST', headers: { accept: 'application/json', ...headers }, body: new URLSearchParams(body), signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error('Could not reach SoundCloud') })
    let res = refresh ? await post({ grant_type: 'refresh_token', client_id: id, client_secret: secret, refresh_token: refresh }) : null
    if (!res?.ok) res = await post({ grant_type: 'client_credentials' }, { authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') })
    if (res.status === 400 || res.status === 401) throw new Error('SoundCloud did not accept that client ID and secret')
    if (res.status === 429) throw new Error('SoundCloud is limiting this API key. Try again later.')
    if (!res.ok) throw new Error(`SoundCloud error (HTTP ${res.status})`)
    const t = await res.json()
    if (s.id === id) { Object.assign(s, { token: t.access_token, refresh: t.refresh_token, expires: Date.now() + (t.expires_in || 3600) * 1000 }); this.save() }
    return t.access_token
  }

  async search (text) {
    if (!this.ready) throw new Error('Connect SoundCloud first')
    const u = new URL(this.api + '/tracks')
    u.searchParams.set('q', String(text || '').trim().slice(0, 200)); u.searchParams.set('limit', '100'); u.searchParams.set('access', 'playable,preview')
    const get = async () => fetch(u, { headers: { accept: 'application/json; charset=utf-8', authorization: 'OAuth ' + await this._token() }, signal: AbortSignal.timeout(20000) }).catch(err => { throw err.message.startsWith('SoundCloud') ? err : new Error('Could not reach SoundCloud') })
    let res = await get()
    if (res.status === 401) { this.saved.expires = 0; res = await get() }
    if (res.status === 429) throw new Error('SoundCloud is limiting this API key. Try again later.')
    if (!res.ok) throw new Error(`SoundCloud error (HTTP ${res.status})`)
    const r = await res.json()
    return (Array.isArray(r) ? r : r.collection || []).filter(t => https(t.permalink_url)).map(t => ({
      id: String(t.urn || t.id), title: cleanText(t.title, 200), user: cleanText(t.user?.username, 100) || 'Unknown', artist: cleanText(t.metadata_artist, 100) || null,
      secs: Math.round((t.duration || 0) / 1000), genre: cleanText(t.genre, 60), art: https(t.artwork_url || t.user?.avatar_url)?.replace('-large.', '-t300x300.') || null,
      page: https(t.permalink_url), free: !!t.downloadable, buy: https(t.purchase_url), license: LICENSE[t.license] || null
    }))
  }
}
