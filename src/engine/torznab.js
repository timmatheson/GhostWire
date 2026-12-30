// Torrent search through Torznab, the open standard spoken by Jackett, Prowlarr and many
// indexers. Ghostwire ships with no torrent sites: each user picks and adds their own.
import crypto from 'node:crypto'
import { cleanText } from './util.js'

const CATS = { audio: '3000', video: '2000,5000', app: '4000', text: '7000' }
const MAX_BODY = 8 * 1024 * 1024
const MAX_LINKS = 4000

/** Turn whatever address someone pastes into the endpoint, without its key. */
export function parseSource ({ name, url, key }) {
  let u
  try { u = new URL(String(url || '').trim()) } catch { throw new Error('That is not a web address') }
  if (!/^https?:$/.test(u.protocol)) throw new Error('The address must start with http:// or https://')
  key = String(key || '').trim() || u.searchParams.get('apikey') || ''
  for (const p of ['apikey', 't', 'q', 'cat', 'limit', 'offset', 'extended']) u.searchParams.delete(p)
  u.hash = ''
  if (/\/results\/torznab\/?$/i.test(u.pathname)) u.pathname = u.pathname.replace(/\/?$/, '/api')
  return { id: crypto.randomBytes(6).toString('hex'), name: cleanText(name, 40).trim() || u.hostname, url: u.href, key: key.slice(0, 200), on: true }
}

export class Torznab {
  constructor () { this.links = new Map() } // result id -> { link, name }. Links can hold API keys, so they stay in the engine.

  async test (source) {
    const xml = await ask(source, { t: 'caps' })
    if (!/<caps[\s>]/i.test(xml)) throw new Error('That address answered, but not with Torznab. Copy the Torznab feed address, not the site address.')
    // Many servers answer caps without a key, so prove that searching works too.
    await ask(source, { t: 'search', q: '', limit: 1 })
  }

  async search (source, { text, kind }) {
    const q = String(text || '').trim().slice(0, 200)
    const cat = kind && kind !== 'any' ? CATS[kind] : null
    if (!q || (kind && kind !== 'any' && !cat)) return []
    const items = parseFeed(await ask(source, { t: 'search', q, limit: 100, extended: 1, ...(cat && { cat }) }))
    return items.map(({ link, ...r }) => {
      const id = crypto.randomBytes(9).toString('hex')
      this.links.set(id, { link, name: r.title })
      if (this.links.size > MAX_LINKS) this.links.delete(this.links.keys().next().value)
      return { ...r, id, source: source.name }
    })
  }

  link (id) {
    const l = this.links.get(id)
    if (!l) throw new Error('Those results are too old. Search again.')
    return l
  }
}

async function ask (source, params) {
  const u = new URL(source.url)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  if (source.key) u.searchParams.set('apikey', source.key)
  // Jackett and Prowlarr wait on every site they cover, so allow plenty of time.
  const res = await fetch(u, { signal: AbortSignal.timeout(45000) }).catch(err => { throw new Error(err.name === 'TimeoutError' ? `${source.name} took too long to answer` : `Could not reach ${source.name}. Is it running?`) })
  if (res.status === 401 || res.status === 403) throw new Error(`${source.name} did not accept the API key`)
  if (!res.ok) throw new Error(`${source.name} answered with an error (HTTP ${res.status})`)
  const parts = []; let n = 0
  try {
    for await (const c of res.body) { n += c.length; if (n > MAX_BODY) throw new Error('too big'); parts.push(c) }
  } catch { throw new Error(`${source.name} sent an answer Ghostwire could not read`) }
  const xml = Buffer.concat(parts).toString('utf8')
  const bad = /<error\b[^>]*>/i.exec(xml)
  if (bad) { const m = attrs(bad[0]).description; throw new Error(`${source.name}: ${cleanText(m, 160) || 'search failed'}`) }
  // A login page means the key is wrong.
  if (!/<(rss|caps|feed)[\s>]/i.test(xml)) throw new Error(`${source.name} did not answer with search results. Check the address and API key.`)
  return xml
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = s => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w+));/gi, (all, d, h, n) => {
  if (n) return NAMED[n.toLowerCase()] ?? all
  const c = d ? Number(d) : parseInt(h, 16)
  return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''
})
const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(m => [m[1], decode(m[2] ?? m[3])]))
function text (xml, tag) {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(xml)
  if (!m) return ''
  const c = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(m[1])
  return (c ? c[1] : decode(m[1])).trim()
}
const whole = v => { const n = Number(v); return v !== undefined && v !== '' && Number.isSafeInteger(n) && n >= 0 ? n : null }
const kindFor = cats => { const t = cats.map(c => Math.floor(c / 1000)); return t.includes(3) ? 'audio' : t.includes(2) || t.includes(5) ? 'video' : t.includes(4) || t.includes(1) ? 'app' : t.includes(7) ? 'text' : 'other' }

export function parseFeed (xml) {
  const out = []
  for (const [, item] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const a = {}; const cats = []
    for (const [tag] of item.matchAll(/<(?:torznab|newznab):attr\b[^>]*>/gi)) { const { name, value } = attrs(tag); if (name === 'category') cats.push(Number(value)); else if (name) a[name.toLowerCase()] ??= value }
    const enc = attrs(/<enclosure\b[^>]*>/i.exec(item)?.[0] || '')
    const hash = /^[0-9a-f]{40}$/i.test(a.infohash || '') ? a.infohash.toLowerCase() : null
    const link = [a.magneturl, enc.url, text(item, 'link'), hash && `magnet:?xt=urn:btih:${hash}`].find(l => /^(magnet:\?|https?:\/\/)/i.test(l || ''))
    const title = cleanText(text(item, 'title'), 300)
    if (!link || !title) continue
    const seeds = whole(a.seeders); const peers = whole(a.peers)
    const date = Date.parse(text(item, 'pubDate'))
    out.push({
      title, link, hash: hash || /urn:btih:([0-9a-f]{40})/i.exec(link)?.[1].toLowerCase() || null,
      size: whole(a.size) ?? whole(text(item, 'size')) ?? whole(enc.length) ?? 0,
      seeds, leechers: whole(a.leechers) ?? (seeds !== null && peers !== null ? Math.max(0, peers - seeds) : null),
      kind: kindFor(cats), date: Number.isFinite(date) ? date : null, site: cleanText(text(item, 'jackettindexer') || text(item, 'prowlarrindexer'), 40) || null
    })
  }
  return out
}
