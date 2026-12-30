import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { chat, channel, config, peers, unread, openChannel, call, attempt, me, modal } from '../state.js'
import { Button, openMenu, Empty } from '../parts.jsx'
import { Icon, Sigil } from '../icons.jsx'
import { time, count } from '../format.js'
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
  const box = useRef(); const input = useRef(); const stick = useRef(true)
  useLayoutEffect(() => { if (stick.current) box.current.scrollTop = box.current.scrollHeight }, [log.length, key])
  useEffect(() => { stick.current = true; input.current?.focus(); openChannel(key) }, [key])
  const send = e => {
    e.preventDefault()
    const text = input.current.value.trim()
    if (!text) return
    stick.current = true
    sfx('tap')
    // Keep the draft if sending fails, so nothing typed is lost.
    attempt(() => window.gw.call(isRoom ? 'say' : 'dm', isRoom ? { room: key, text } : { id: key, text }).then(() => { if (input.current) input.current.value = '' }))
  }
  const Tab = ({ k, label, dot }) => <button type="button" class={'chan' + (k === key ? ' on' : '')} onClick={() => { sfx('tap'); openChannel(k) }}>{dot !== undefined && <i class={dot ? 'live' : ''} />}<span>{label}</span>{k.startsWith('#') && partiesIn(k).length > 0 && <Icon name="phones" />}{unread.value[k] > 0 && <b>{unread.value[k]}</b>}</button>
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
            const cont = log[i - 1]?.from === m.from && m.ts - log[i - 1].ts < 300000
            return <div key={m.ts + m.from + i} class={'msg' + (m.from === me.value ? ' me' : '') + (cont ? ' cont' : '')}>{cont ? <time>{time(m.ts)}</time> : <Sigil id={m.from} size={28} />}<div>{!cont && <h3>{m.handle}<time>{time(m.ts)}</time></h3>}<p>{m.text}</p></div></div>
          })}
        </div>
        <form class="prompt" onSubmit={send}><span aria-hidden="true">&gt;</span><input ref={input} placeholder={`Message ${title}`} aria-label={`Message ${title}`} maxLength={2000} autocomplete="off" onInput={() => sfx('type')} /><button class="btn hot" type="submit"><span>Send</span></button></form>
      </div>
      {isRoom && <aside class="here"><h2>Here now</h2><div class="who"><Sigil id={me.value} size={18} />{c.handle}</div>{here.map(p => <button type="button" class="who" key={p.id} onClick={e => openMenu(e, personMenu(p))}><Sigil id={p.id} size={18} />{p.handle}</button>)}</aside>}
    </section>
  )
}
