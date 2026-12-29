import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

/** Atomic JSON persistence: write to a temp file, then rename over the original. */
export class JsonStore {
  constructor (file, defaults) {
    this.file = file
    this.timer = null
    this.writing = Promise.resolve()
    this.data = structuredClone(defaults)
    try {
      Object.assign(this.data, JSON.parse(fs.readFileSync(file, 'utf8')))
    } catch (err) {
      // Keep a damaged file for recovery instead of silently overwriting it.
      if (err.code !== 'ENOENT') { try { fs.renameSync(file, file + '.corrupt') } catch {} }
    }
  }

  save (delay = 400) {
    if (this.timer) return
    this.timer = setTimeout(() => { this.flush().catch(() => {}) }, delay)
    this.timer.unref?.()
  }

  flush () {
    clearTimeout(this.timer)
    this.timer = null
    const body = JSON.stringify(this.data)
    this.writing = this.writing.catch(() => {}).then(async () => {
      const tmp = this.file + '.tmp'
      await fsp.writeFile(tmp, body, { mode: 0o600 })
      await fsp.rename(tmp, this.file)
    })
    return this.writing
  }
}

export class TokenBucket {
  constructor (rate, burst = rate) { this.rate = rate; this.burst = burst; this.tokens = burst; this.at = Date.now() }
  take (n = 1) {
    const now = Date.now()
    this.tokens = Math.min(this.burst, this.tokens + (now - this.at) / 1000 * this.rate)
    this.at = now
    if (this.tokens < n) return false
    this.tokens -= n
    return true
  }
}

/** Byte-rate limiter; rate 0 means unlimited. Debt is allowed so big chunks still flow. */
export class RateLimiter {
  constructor (rate = 0) { this.rate = rate; this.next = 0 }
  async wait (bytes) {
    if (!this.rate) return
    const now = Date.now()
    const start = Math.max(now, this.next)
    this.next = start + bytes / this.rate * 1000
    if (start > now) await sleep(start - now)
  }
}

/** Rolling ~4s transfer speed. */
export class Speed {
  constructor () { this.samples = [] }
  add (n) { this.samples.push([Date.now(), n]) }
  get () {
    const cut = Date.now() - 4000
    while (this.samples.length && this.samples[0][0] < cut) this.samples.shift()
    if (!this.samples.length) return 0
    const span = Math.max(1000, Date.now() - this.samples[0][0])
    return this.samples.reduce((a, s) => a + s[1], 0) / span * 1000
  }
}

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i

/** Make a remote-supplied file name safe on every OS. Never returns a path separator or "..". */
export function safeName (name, fallback = 'unnamed') {
  let s = String(name ?? '').normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  if (RESERVED.test(s)) s = '_' + s
  if (Buffer.byteLength(s) > 200) {
    const ext = path.extname(s).slice(0, 12)
    let stem = s.slice(0, s.length - path.extname(s).length)
    while (Buffer.byteLength(stem + ext) > 200) stem = stem.slice(0, -1)
    s = stem + ext
  }
  return s || fallback
}

export function safeRelDir (dir) {
  return String(dir ?? '').split(/[\\/]/).filter(p => p && p !== '.' && p !== '..').slice(0, 8).map(p => safeName(p)).join(path.sep)
}

export async function uniquePath (file) {
  const ext = path.extname(file)
  const stem = file.slice(0, file.length - ext.length)
  for (let i = 0; ; i++) {
    const p = i ? `${stem} (${i})${ext}` : file
    try { await fsp.access(p) } catch { return p }
  }
}

/** Refuse to share locations that would expose someone's whole machine. */
export function shareProblem (dir) {
  const p = path.resolve(dir)
  const home = os.homedir()
  if (p === path.parse(p).root) return "That's an entire drive. Pick a specific folder."
  if (p === home || home.startsWith(p + path.sep)) return "That's your whole home folder. Pick a specific folder."
  if (p.split(path.sep).some(s => s.startsWith('.') && s.length > 1)) return 'Hidden folders often hold keys and settings, so they cannot be shared.'
  if (p === path.join(home, 'Library') || /[\\/]AppData([\\/]|$)/i.test(p) || p.startsWith(path.join(home, 'Library') + path.sep)) return 'That folder holds app data and passwords, so it cannot be shared.'
  return null
}

const KINDS = {
  audio: 'mp3 flac wav ogg oga opus m4a aac aiff aif alac ape wma wv mid mod xm s3m it',
  video: 'mp4 mkv avi mov webm m4v mpg mpeg wmv ts',
  image: 'jpg jpeg png gif webp bmp svg tiff psd',
  text: 'txt nfo pdf epub mobi md doc docx rtf cbz cbr diz',
  archive: 'zip rar 7z tar gz bz2 xz iso dmg',
  app: 'exe msi app apk deb rpm appimage bat cmd ps1 sh jar scr com vbs lnk pkg'
}
const KIND_BY_EXT = Object.fromEntries(Object.entries(KINDS).flatMap(([k, v]) => v.split(' ').map(e => [e, k])))
export const extOf = name => path.extname(name).slice(1).toLowerCase()
export const kindOf = name => KIND_BY_EXT[extOf(name)] || 'other'

export const isHex = (s, bytes = 32) => typeof s === 'string' && s.length === bytes * 2 && /^[0-9a-f]+$/.test(s)
export const cleanText = (s, max) => String(s ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max) // eslint-disable-line no-control-regex
