// Free, openly shared music from the Internet Archive. Every item there comes with
// a torrent, so it works even when no other Ghostwire user is online.
const COLLECTIONS = { netlabels: 'Netlabel', etree: 'Live show', librivoxaudio: 'Audiobook' }

export async function searchArchive (text, { collection, page = 1 } = {}) {
  const words = String(text || '').replace(/[^\p{L}\p{N}\s'-]/gu, ' ').trim().slice(0, 200)
  const cols = COLLECTIONS[collection] ? [collection] : ['netlabels', 'etree']
  // Stream-only shows have no public torrent, so leave them out.
  const q = `${words ? `(${words}) AND ` : ''}mediatype:audio AND collection:(${cols.join(' OR ')}) AND NOT collection:stream_only AND NOT access-restricted-item:true`
  const u = new URL('https://archive.org/advancedsearch.php')
  u.searchParams.set('q', q)
  for (const f of ['identifier', 'title', 'creator', 'item_size', 'downloads', 'licenseurl', 'year', 'collection']) u.searchParams.append('fl[]', f)
  u.searchParams.set('rows', '40')
  u.searchParams.set('page', String(page))
  u.searchParams.append('sort[]', 'downloads desc')
  u.searchParams.set('output', 'json')
  const res = await fetch(u, { signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error('Could not reach the Internet Archive') })
  if (!res.ok) throw new Error(`Internet Archive error (HTTP ${res.status})`)
  const { response } = await res.json()
  const one = v => Array.isArray(v) ? v[0] : v
  return {
    total: response.numFound,
    items: response.docs.filter(d => /^[\w.-]+$/.test(d.identifier)).map(d => ({
      id: d.identifier,
      title: String(one(d.title) || d.identifier),
      creator: String(one(d.creator) || 'Unknown artist'),
      size: d.item_size || 0,
      downloads: d.downloads || 0,
      year: one(d.year),
      type: COLLECTIONS[[].concat(d.collection || []).find(c => COLLECTIONS[c])] || 'Audio',
      license: licenseName(one(d.licenseurl)),
      art: `https://archive.org/services/img/${d.identifier}`,
      torrent: `https://archive.org/download/${d.identifier}/${d.identifier}_archive.torrent`
    }))
  }
}

function licenseName (url) {
  const m = /creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)/.exec(url || '')
  return m ? (m[1] === 'publicdomain' ? 'Public domain' : 'CC ' + m[2].toUpperCase()) : null
}
