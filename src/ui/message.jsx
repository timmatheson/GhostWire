import { useState } from 'preact/hooks'
import { pictures, openLink, modal, me, toast } from './state.js'
import { openMenu } from './parts.jsx'
import { bytes } from './format.js'
import { finder } from './mentions.js'

const LINK = /\b(?:https?:\/\/|ghostwire:\/\/file\/|magnet:\?)[^\s<>"]+/gi

/** Split text into plain strings and { href, text }. What you see is always where it goes. */
export function parts (text) {
  const out = []; let at = 0
  for (const m of text.matchAll(LINK)) {
    let s = m[0].replace(/[.,!?;:'*_~]+$/, '')
    // A closing bracket belongs to the sentence unless the link opened one itself, as Wikipedia's do.
    while (/[)\]}]$/.test(s)) {
      const close = s.at(-1); const open = { ')': '(', ']': '[', '}': '{' }[close]
      if (s.split(open).length >= s.split(close).length) break
      s = s.slice(0, -1).replace(/[.,!?;:'*_~]+$/, '')
    }
    let href
    try { href = new URL(s).href } catch { continue }
    if (m.index > at) out.push(text.slice(at, m.index))
    out.push({ href, text: s })
    at = m.index + s.length
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}

const follow = href => /^https?:/i.test(href) ? window.gw.web(href) : openLink(href)
const copy = href => { window.gw.copy(href); toast('Link copied') }
const Link = ({ href, text }) => <a href={href} title={href} draggable={false} onClick={e => { e.preventDefault(); follow(href) }} onContextMenu={e => openMenu(e, [['Open link', () => follow(href)], ['Copy link', () => copy(href)]])}>{text}</a>

const JUMBO = /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?(?:\u200d\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?)*|\s){1,8}$/u
function names (text, at) {
  const re = finder((at || []).map(p => p.name)); const out = []; let last = 0
  if (!re) return text
  for (const m of text.matchAll(re)) {
    const who = at.filter(p => p.name.toLowerCase() === m[1].toLowerCase())
    out.push(text.slice(last, m.index), <b class={'at' + (who.some(p => p.id === me.value) ? ' you' : '')} title={who.map(p => p.id.slice(0, 16)).join(', ')}>{m[0]}</b>)
    last = m.index + m[0].length
  }
  return [...out, text.slice(last)]
}
export const Text = ({ text, at }) => <p class={JUMBO.test(text) ? 'jumbo' : ''}>{parts(text).map((x, i) => typeof x === 'string' ? names(x, at) : <Link key={i} {...x} />)}</p>

export const pictureUrl = img => '/picture/' + img.root
export function Picture ({ m, channel }) {
  const [wait, setWait] = useState(false); const [err, setErr] = useState('')
  const { img } = m
  // Reserve the final size, so the conversation doesn't jump when a picture arrives.
  const scale = Math.min(1, 360 / img.w, 280 / img.h); const size = { width: Math.max(48, Math.round(img.w * scale)) + 'px', aspectRatio: `${img.w} / ${img.h}` }
  if (pictures.value.has(img.root)) return <button type="button" class="pic" style={size} aria-label={`Open picture from ${m.handle}`} onClick={() => { modal.value = { picture: img } }}><img src={pictureUrl(img)} alt={`Picture from ${m.handle}`} draggable={false} /></button>
  const load = async () => { setWait(true); setErr(''); try { await window.gw.call('picture', { channel, id: m.id }) } catch (x) { setErr(x.message) } setWait(false) }
  return <div class="pic-off"><button type="button" class="btn" disabled={wait} onClick={load}><span>{wait ? 'Loading picture' : `Show picture (${bytes(img.size)})`}</span></button>{err && <small role="alert">{err}</small>}</div>
}

/** One line of the message being answered. It comes from your own log, so nobody can put words in someone's mouth. */
export const Quote = ({ of, onJump }) => of
  ? <button type="button" class={'quote' + (of.from === me.value ? ' mine' : '')} onClick={onJump}><b>{of.handle}</b> {snippet(of)}</button>
  : <span class="quote gone">Reply to a message you don’t have</span>
export const snippet = m => m.text.replace(/\s+/g, ' ').slice(0, 200) || 'Picture'
