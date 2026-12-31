// Turning untrusted text into something safe to put on a terminal.
//
// Names, handles and messages come from strangers. The engine strips C0 controls and bidi
// overrides, but not C1 controls (U+0080-U+009F), and some terminals treat U+009B as "ESC [".
// Everything shown on screen must go through show().

/* eslint-disable no-control-regex */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g
const INVISIBLE = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\u{e0000}-\u{e0fff}]/gu

let utf8 = false
export const setUtf8 = on => { utf8 = !!on }

const FOLD = { '‘': "'", '’': "'", '‚': "'", '“': '"', '”': '"', '„': '"', '–': '-', '—': '-', '−': '-', '…': '...', '•': '*', '·': '.', '×': 'x', 'ß': 'ss', 'æ': 'ae', 'Æ': 'AE', 'ø': 'o', 'Ø': 'O', 'œ': 'oe', 'Œ': 'OE', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ð': 'd', 'þ': 'th', '«': '<<', '»': '>>', '©': '(c)', '®': '(r)', '⁄': '/' }

export const strip = s => String(s ?? '').replace(CONTROL, ' ').replace(INVISIBLE, '')

/** Safe to print. Plain ASCII unless UTF-8 output was asked for. */
export function show (s) {
  s = strip(s)
  if (utf8) return s.normalize('NFC')
  if (/^[\x20-\x7e]*$/.test(s)) return s
  return s.normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^\x20-\x7e]/gu, c => FOLD[c] ?? '?')
}

const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}|[\u{20000}-\u{3fffd}]/u
const charWidth = c => c <= '~' ? 1 : /^\p{M}/u.test(c) ? 0 : WIDE.test(c) ? 2 : 1
export const width = s => { let n = 0; for (const c of s) n += charWidth(c); return n }

export function cut (s, w) {
  let n = 0; let out = ''
  for (const c of s) { const k = charWidth(c); if (n + k > w) break; out += c; n += k }
  return out
}
/** Exactly w columns. Text that doesn't fit ends in "~". */
export function fit (s, w, right = false) {
  if (w <= 0) return ''
  if (width(s) > w) s = cut(s, w - 1) + '~'
  const pad = ' '.repeat(Math.max(0, w - width(s)))
  return right ? pad + s : s + pad
}
export function wrap (s, w) {
  w = Math.max(4, w)
  const out = []; let line = ''
  for (let word of s.split(' ')) {
    if (line && width(line) + 1 + width(word) <= w) { line += ' ' + word; continue }
    if (line) { out.push(line); line = '' }
    while (width(word) > w) { const head = cut(word, w); out.push(head); word = word.slice(head.length) }
    line = word
  }
  if (line || !out.length) out.push(line)
  return out
}

export const bytes = n => {
  if (!n) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  const v = n / 1024 ** i
  return (v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)) + ' ' + u[i]
}
export const speed = n => bytes(n > 50 ? n : 0) + '/s'
export const clock = s => Number.isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}` : ''
export const eta = s => !Number.isFinite(s) || s <= 0 ? '' : s < 60 ? Math.ceil(s) + 's' : s < 3600 ? Math.ceil(s / 60) + 'm' : s < 172800 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd'
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`
export const hhmm = ts => { const d = new Date(ts); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }
export const meter = (p, w) => { p = Math.min(1, Math.max(0, p || 0)); const n = Math.floor(p * w); return '[' + '#'.repeat(n) + '.'.repeat(w - n) + ']' }
/** A message in words, since a terminal can't show the picture that may come with it. */
export const said = m => [m.text, m.img && `[picture, ${m.img.w}x${m.img.h}, ${bytes(m.img.size)}]`].filter(Boolean).join(' ')
export const fileLink = f => `ghostwire://file/${f.root}?n=${encodeURIComponent(f.name)}&s=${f.size}${(f.owners || [f.owner]).filter(Boolean).slice(0, 4).map(o => '&o=' + o).join('')}`
