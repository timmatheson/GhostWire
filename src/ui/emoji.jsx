import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { Button } from './parts.jsx'

let loading
const load = () => (loading ??= fetch('/emoji.json').then(r => r.json()).catch(err => { loading = null; throw err }))
const RECENT = 'recent-emoji'
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || [] } catch { return [] } }
const remember = e => { try { localStorage.setItem(RECENT, JSON.stringify([e, ...recent().filter(x => x[0] !== e[0])].slice(0, 18))) } catch {} }

/** Drawn with the system's own emoji, so they look the way people expect. */
export function EmojiPicker ({ onPick, onClose }) {
  const [groups, setGroups] = useState([]); const [q, setQ] = useState(''); const [failed, setFailed] = useState(false)
  const box = useRef(); const list = useRef()
  useEffect(() => {
    let live = true
    load().then(g => { if (live) setGroups(g) }, () => { if (live) setFailed(true) })
    const away = e => { if (!box.current?.contains(e.target) && !e.target.closest?.('.emoji-key')) onClose() }
    addEventListener('pointerdown', away)
    return () => { live = false; removeEventListener('pointerdown', away) }
  }, [])
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length) return [['Results', groups.flatMap(g => g[1]).filter(e => words.every(w => e[1].includes(w))).slice(0, 120)]]
    const r = recent()
    return r.length ? [['Recent', r], ...groups] : groups
  }, [q, groups])
  const pick = e => { remember(e); onPick(e[0]) }
  const key = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return onClose() }
    const all = [...list.current.querySelectorAll('button')]; const i = all.indexOf(document.activeElement)
    if (e.key === 'Enter' && i < 0) { e.preventDefault(); all[0]?.click(); return }
    if (i < 0) { if (e.key === 'ArrowDown') { e.preventDefault(); all[0]?.focus() } return }
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 9, ArrowUp: -9 }[e.key]
    if (!step) return
    e.preventDefault()
    if (i + step < 0) box.current.querySelector('input').focus(); else all[Math.min(all.length - 1, i + step)].focus()
  }
  return (
    <div class="emoji" ref={box} role="dialog" aria-label="Emoji" onKeyDown={key}>
      <div class="emoji-top"><input autofocus ref={el => { if (el && !el.dataset.ready) { el.dataset.ready = 1; el.focus() } }} value={q} placeholder="Find an emoji" aria-label="Find an emoji" onInput={e => { setQ(e.currentTarget.value); list.current.scrollTop = 0 }} /><Button icon="close" aria-label="Close" onClick={onClose} /></div>
      <div class="emoji-list" ref={list}>
        {shown.map(([name, items]) => <section key={name}><h3>{name}</h3><div>{items.map(e => <button type="button" key={e[0]} title={e[1]} aria-label={e[1]} onClick={() => pick(e)}>{e[0]}</button>)}</div></section>)}
        {failed && <p class="dim">The emoji list didn’t load.</p>}
        {q.trim() && groups.length > 0 && !shown[0][1].length && <p class="dim">No emoji called that.</p>}
      </div>
    </div>
  )
}
