import fsp from 'node:fs/promises'
import path from 'node:path'
import { parseFile } from 'music-metadata'
import { cleanText, isHex } from './util.js'

const MAX = 256 * 1024
const LRCLIB = 'https://lrclib.net/api'

/** Timed lyrics, one [mm:ss.xx] per line. Returns [{ at, text }] in order, or null if nothing is timed. */
export function parseLrc (text) {
  const out = []; let shift = 0
  for (const line of String(text).slice(0, MAX).split(/\r?\n/)) {
    const offset = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(line)
    if (offset) { shift = Number(offset[1]) / 1000; continue }
    const tags = /^\s*((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/.exec(line)
    if (!tags) continue
    // Some files also time each word, as <mm:ss.xx>.
    const words = cleanText(tags[2].replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>\s?/g, ''), 500).trim()
    for (const [, m, s, f] of tags[1].matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)) out.push({ at: m * 60 + Number(s) + (f ? Number('0.' + f) : 0), text: words })
  }
  // A positive offset means the words should come sooner.
  return out.length ? out.map(l => ({ ...l, at: Math.max(0, l.at - shift) })).sort((a, b) => a.at - b.at) : null
}

const shape = (text, from) => {
  const synced = parseLrc(text)
  const plain = synced ? '' : cleanText(String(text).replace(/\r\n?/g, '\n'), MAX).trim()
  return synced || plain ? { synced, plain, from } : null
}

/** Words for a song: from a file beside it, from inside it, or, only when asked, from lrclib.net. */
export class Lyrics {
  constructor ({ dir, base = LRCLIB }) { this.dir = path.join(dir, 'lyrics'); this.base = base }

  async get ({ file, root, artist, title, album, secs }, online) {
    const local = file && (await beside(file) || await inside(file))
    if (local) return local
    const saved = isHex(root) && path.join(this.dir, root + '.json')
    if (saved) try { return JSON.parse(await fsp.readFile(saved, 'utf8')) } catch {}
    if (!online) return null
    const found = await this._lookUp({ artist, title, album, secs })
    if (found && saved) {
      await fsp.mkdir(this.dir, { recursive: true })
      await fsp.writeFile(saved, JSON.stringify(found))
    }
    return found
  }

  async _lookUp ({ artist, title, album, secs }) {
    if (!artist || !title) throw new Error('This file doesn’t say who it’s by, so there’s nothing to look up')
    const about = { artist_name: String(artist).slice(0, 200), track_name: String(title).slice(0, 200) }
    const exact = await this._ask('/get', { ...about, ...(album && { album_name: String(album).slice(0, 200) }), ...(secs > 0 && { duration: String(Math.round(secs)) }) })
    if (exact) return words(exact)
    const list = await this._ask('/search', about)
    // Another recording's timing would drift, so the length has to be close.
    const near = (Array.isArray(list) ? list : []).filter(x => x && (!(secs > 0) || Math.abs(x.duration - secs) <= 4))
    return words(near.find(x => x.syncedLyrics) || near.find(x => x.plainLyrics || x.instrumental))
  }

  async _ask (where, query) {
    const res = await fetch(`${this.base}${where}?${new URLSearchParams(query)}`, { headers: { 'user-agent': 'Ghostwire' }, signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error('Could not reach lrclib.net') })
    if (res.status === 404) { await res.body?.cancel(); return null }
    if (!res.ok) { await res.body?.cancel(); throw new Error(`lrclib.net had a problem (HTTP ${res.status})`) }
    return res.json().catch(() => { throw new Error('lrclib.net sent something odd') })
  }
}

const words = x => !x ? null : x.instrumental ? { synced: null, plain: '', instrumental: true, from: 'lrclib.net' } : shape(x.syncedLyrics || x.plainLyrics || '', 'lrclib.net')

async function beside (file) {
  const lrc = file.slice(0, file.length - path.extname(file).length) + '.lrc'
  try { if ((await fsp.stat(lrc)).size <= MAX) return shape(await fsp.readFile(lrc, 'utf8'), 'the .lrc file beside it') } catch {}
  return null
}

async function inside (file) {
  let tags
  try { tags = (await parseFile(file, { skipCovers: true, duration: false })).common.lyrics || [] } catch { return null }
  const timed = tags.find(t => t.syncText?.length && t.syncText.some(l => l.timestamp > 0))
  if (timed) return { synced: timed.syncText.map(l => ({ at: (l.timestamp || 0) / 1000, text: cleanText(l.text, 500).trim() })).sort((a, b) => a.at - b.at), plain: '', from: 'the file itself' }
  const text = tags.map(t => t.text || t.syncText?.map(l => l.text).join('\n')).find(s => s?.trim())
  return text ? shape(text, 'the file itself') : null
}
