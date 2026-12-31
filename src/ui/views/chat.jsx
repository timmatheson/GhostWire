import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { chat, channel, config, peers, unread, openChannel, call, attempt, me, modal, pinged, answering, attached, attach, pictures, toast } from '../state.js'
import { Button, openMenu, Empty } from '../parts.jsx'
import { Icon, Sigil } from '../icons.jsx'
import { time, count, bytes } from '../format.js'
import { Text, Picture, Quote, snippet } from '../message.jsx'
import { mentioned, typing } from '../mentions.js'
import { EmojiPicker } from '../emoji.jsx'
import { personMenu } from './people.jsx'
import { PartyStrip, partiesIn } from '../party.jsx'
import { sfx } from '../audio.js'

export function ChatView () {
  const key = channel.value; const isRoom = key.startsWith('#')
  const c = config.value; const all = chat.value
  const log = (isRoom ? all.rooms : all.dms)[key] || []
  const on = new Map(peers.value.map(p => [p.id, p]))
  const names = new Map([...c.friends.map(f => [f.key, f.handle]), ...Object.entries(all.dms).map(([k, l]) => [k, l.findLast(m => m.from === k)?.handle]).filter(e => e[1]), ...peers.value.map(p => [p.id, p.handle])])
  const dms = [...new Set([...(isRoom ? [] : [key]), ...Object.keys(all.dms)])]
  const rooms = ['#lobby', ...c.rooms.map(r => r.name)]
  const here = isRoom ? peers.value.filter(p => p.rooms.includes(key)) : []
  const title = isRoom ? key : names.get(key) || key.slice(0, 8)
  const box = useRef(); const input = useRef(); const stick = useRef(true); const sending = useRef(false)
  useLayoutEffect(() => { if (stick.current) box.current.scrollTop = box.current.scrollHeight }, [log.length, key])
  const file = useRef(); const [emoji, setEmoji] = useState(false)
  const re = answering.value; const pic = attached.value; const byId = new Map(log.filter(m => m.id).map(m => [m.id, m]))
  // Opening the reply or picture strip shrinks the log; stay at the newest message.
  useLayoutEffect(() => { if (stick.current) box.current.scrollTop = box.current.scrollHeight }, [re, pic])
  // Before anything can be typed in the new conversation, or it would undo the start of it.
  useLayoutEffect(() => { stick.current = true; setEmoji(false); setAt(null); picked.current.clear(); input.current?.focus(); openChannel(key) }, [key])
  const people = isRoom ? here : peers.value.filter(p => p.id === key)
  const [at, setAt] = useState(null); const picked = useRef(new Map())
  const found = at ? people.filter(p => p.handle.toLowerCase().includes(at.word)).sort((a, b) => b.handle.toLowerCase().startsWith(at.word) - a.handle.toLowerCase().startsWith(at.word) || a.handle.localeCompare(b.handle)).slice(0, 8) : []
  const sel = Math.min(at?.i || 0, found.length - 1)
  const look = () => { const i = input.current; const t = typing(i.value, i.selectionStart); setAt(t && { ...t, i: 0 }) }
  const mention = p => { picked.current.set(p.handle, p.id); input.current.setRangeText(`@${p.handle} `, at.from, at.to, 'end'); setAt(null); input.current.focus() }
  const keys = e => {
    if (found.length && !e.isComposing) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return setAt({ ...at, i: (sel + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length }) }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return mention(found[sel]) }
      if (e.key === 'Escape') { e.preventDefault(); return setAt(null) }
    }
    if (e.key === 'Escape' && emoji) return setEmoji(false)
    if (e.key === 'Escape' && (re || pic)) { answering.value = null; attached.value = null }
  }
  const reply = m => { answering.value = m; input.current?.focus() }
  const jump = id => {
    const el = box.current.querySelector(`[data-id="${id}"]`)
    if (!el) return
    el.scrollIntoView({ block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash')
  }
  const insert = e => { const i = input.current; i.setRangeText(e, i.selectionStart, i.selectionEnd, 'end') }
  const paste = e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) { e.preventDefault(); attach(f) } }
  const msgMenu = (e, m) => {
    // Leave the system's own behavior for selected text alone.
    if (!getSelection().isCollapsed) return
    openMenu(e, [m.id && ['Reply', () => reply(m)], m.text && ['Copy text', () => { window.gw.copy(m.text); toast('Message copied') }], m.img && pictures.value.has(m.img.root) && ['Show picture in folder', () => attempt(() => window.gw.reveal({ kind: 'picture', id: m.img.root }))]])
  }
  const send = e => {
    e.preventDefault()
    const text = input.current.value.trim()
    if ((!text && !pic) || sending.current) return
    sending.current = true
    stick.current = true
    sfx('tap')
    // Keep the draft if sending fails, so nothing typed is lost.
    const more = { text, re: re?.id, at: mentioned(text, people, picked.current), picture: pic?.data }
    attempt(() => window.gw.call(isRoom ? 'say' : 'dm', isRoom ? { room: key, ...more } : { id: key, ...more }).then(() => {
      if (channel.value !== key) return
      if (input.current?.value.trim() === text) input.current.value = ''
      if (answering.value === re) answering.value = null
      if (attached.value === pic) attached.value = null
    })).finally(() => { sending.current = false })
  }
  const Tab = ({ k, label, dot }) => <button type="button" class={'chan' + (k === key ? ' on' : '')} onClick={() => { sfx('tap'); openChannel(k) }}>{dot !== undefined && <i class={dot ? 'live' : ''} />}<span>{label}</span>{k.startsWith('#') && partiesIn(k).length > 0 && <Icon name="phones" />}{unread.value[k] > 0 && <b>{pinged.value[k] ? '@ ' : ''}{unread.value[k]}</b>}</button>
  return (
    <section class="view chat">
      <nav class="chans" aria-label="Conversations">
        <h2>Rooms <Button icon="plus" aria-label="Join or create a room" title="Join or create a room" onClick={() => { modal.value = 'room' }} /></h2>
        {rooms.map(r => <Tab key={r} k={r} label={r} />)}
        {dms.length > 0 && <h2>Direct</h2>}
        {dms.map(d => <Tab key={d} k={d} label={names.get(d) || d.slice(0, 8)} dot={on.has(d)} />)}
      </nav>
      <div class="talk">
        <header class="head"><h1>{title}</h1><span class="dim">{isRoom ? count(here.length + 1, 'person', 'people') : on.has(key) ? 'Online, encrypted end to end' : 'Offline'}</span>
          <div class="acts">{isRoom ? key !== '#lobby' && <Button onClick={() => { call('leaveRoom', key); openChannel('#lobby') }}>Leave room</Button> : on.has(key) && <Button onClick={e => openMenu(e, personMenu(on.get(key)))}>Options</Button>}</div></header>
        {isRoom && <PartyStrip room={key} />}
        <div class="log" ref={box} role="log" onScroll={e => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40 }}>
          {!log.length && <Empty title={isRoom ? 'Quiet in here' : 'Say hello'}>{isRoom ? 'Messages only reach people who are online now. Nothing is stored on a server.' : 'Only the two of you can read this.'}</Empty>}
          {log.map((m, i) => {
            const cont = !m.re && log[i - 1]?.from === m.from && m.ts - log[i - 1].ts < 300000
            return <div key={m.id || m.ts + m.from + i} data-id={m.id} onContextMenu={e => msgMenu(e, m)} class={'msg' + (m.from === me.value ? ' me' : '') + (cont ? ' cont' : '') + (m.at?.some(p => p.id === me.value) ? ' ping' : '')}>{cont ? <time>{time(m.ts)}</time> : <Sigil id={m.from} size={28} />}<div>{!cont && <h3>{m.handle}<time>{time(m.ts)}</time></h3>}{m.re && <Quote of={byId.get(m.re)} onJump={() => jump(m.re)} />}{m.text && <Text text={m.text} at={m.at} />}{m.img && <Picture m={m} channel={key} />}</div>{m.id && <button type="button" class="reply" aria-label={`Reply to ${m.handle}`} onClick={() => reply(m)}>Reply</button>}</div>
          })}
        </div>
        {(re || pic) && <div class="pending">
          {re && <div><p><b>Replying to {re.from === me.value ? 'yourself' : re.handle}</b> {snippet(re)}</p><Button icon="close" aria-label="Cancel reply" onClick={() => { answering.value = null; input.current.focus() }} /></div>}
          {pic && <div><img src={pic.thumb} alt="Picture to send" /><p>{bytes(pic.size)}</p><Button icon="close" aria-label="Remove picture" onClick={() => { attached.value = null; input.current.focus() }} /></div>}
        </div>}
        {found.length > 0 && <div class="at-list" id="at-list" role="listbox" aria-label="People to mention">{found.map((p, i) => <div key={p.id} id={'at-' + i} role="option" aria-selected={i === sel} onPointerDown={e => { e.preventDefault(); mention(p) }}><Sigil id={p.id} size={18} /><span>{p.handle}</span><small>{p.id.slice(0, 8)}</small></div>)}</div>}
        {emoji && <EmojiPicker onPick={insert} onClose={() => { setEmoji(false); input.current?.focus() }} />}
        <form class="prompt" onSubmit={send}><span aria-hidden="true">&gt;</span><input ref={input} placeholder={`Message ${title}`} aria-label={`Message ${title}`} maxLength={2000} autocomplete="off" onPaste={paste} onInput={look} onBlur={() => setAt(null)} onKeyDown={keys} aria-expanded={found.length > 0} aria-controls="at-list" aria-activedescendant={found.length ? 'at-' + sel : undefined} />
          <input ref={file} type="file" accept="image/*" hidden onChange={e => { const f = e.currentTarget.files[0]; e.currentTarget.value = ''; if (f) attach(f) }} />
          <Button icon="smile" class="btn square emoji-key" aria-label="Add an emoji" title="Add an emoji" aria-expanded={emoji} onClick={() => setEmoji(!emoji)} /><Button icon="image" aria-label="Send a picture" title="Send a picture" onClick={() => file.current.click()} />
          <button class="btn hot" type="submit"><span>Send</span></button></form>
      </div>
      {isRoom && <aside class="here"><h2>Here now</h2><div class="who"><Sigil id={me.value} size={18} />{c.handle}</div>{here.map(p => <button type="button" class="who" key={p.id} onClick={e => openMenu(e, personMenu(p))}><Sigil id={p.id} size={18} />{p.handle}</button>)}</aside>}
    </section>
  )
}
