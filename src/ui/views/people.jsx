import { useEffect, useMemo, useRef } from 'preact/hooks'
import { peers, config, call, browsing, browse, openChannel, modal, me, toast, download, myRoots, rates, online } from '../state.js'
import { Button, Table, Empty, NameCell, openMenu } from '../parts.jsx'
import { bytes, clock, quality, titleOf, fileLink, count, playable } from '../format.js'
import { playFrom } from '../player.js'
import { netScene } from '../scene.js'
import { Sigil } from '../icons.jsx'

export const personMenu = p => {
  const friend = config.value.friends.some(f => f.key === p.id)
  return [
    ['Browse files', () => browse(p.id, p.handle)],
    ['Send a message', () => openChannel(p.id)],
    friend ? ['Remove friend', () => call('unfriend', p.id)] : ['Add friend', () => call('friend', p)],
    ['Copy ID', () => { window.gw.copy(p.id); toast('ID copied') }],
    ['Block', () => { call('block', p); toast(`Blocked ${p.handle}`) }, true]
  ]
}

export const PeopleView = () => browsing.value ? <Browse b={browsing.value} /> : <Roster />

function Roster () {
  const canvas = useRef(); const labels = useRef(); const net = useRef()
  const c = config.value; const list = peers.value
  useEffect(() => {
    net.current = netScene(canvas.current, labels.current, { motion: c.motion, onPick: p => p && browse(p.id, p.handle) })
    net.current.set(peers.value, rates.value.swarm)
    return () => net.current.stop()
  }, [c.skin, c.motion])
  useEffect(() => { net.current?.set(list, rates.value.swarm) }, [list])
  const on = new Set(list.map(p => p.id)); const fr = new Set(c.friends.map(f => f.key))
  const rows = [...list.map(p => ({ ...p, on: true })), ...c.friends.filter(f => !on.has(f.key)).map(f => ({ id: f.key, handle: f.handle, on: false }))].sort((a, b) => b.on - a.on || fr.has(b.id) - fr.has(a.id) || a.handle.localeCompare(b.handle))
  return (
    <section class="view people">
      <header class="head">
        <h1>People</h1>
        <div class="acts"><Button icon="plus" kind="hot" onClick={() => { modal.value = 'friend' }}>Add friend</Button><Button onClick={() => { window.gw.copy(me.value); toast('Your ID is copied. Send it to a friend.') }}>Copy my ID</Button></div>
      </header>
      <div class="people-grid">
        <div class="map panel"><canvas ref={canvas} aria-hidden="true" /><div ref={labels} class="labels" /><p class="map-note">{list.length ? `${count(list.length, 'direct connection')}` : online.value ? 'Listening for others' : 'Connecting'}{rates.value.swarm > 0 && `, ${count(rates.value.swarm, 'torrent peer')}`}</p></div>
        <div class="panel fill"><div class="scroll roster">
          {!rows.length && <Empty title="Just you so far">Copy your ID and send it to a friend. You’ll find each other from anywhere.</Empty>}
          {rows.map(p => (
            <article key={p.id} class={'person' + (p.on ? '' : ' off')} onContextMenu={e => openMenu(e, personMenu(p))}>
              <Sigil id={p.id} size={34} />
              <div><h3>{p.handle}{fr.has(p.id) && <span class="tag">Friend</span>}</h3><p>{p.on ? (p.status || `${count(p.files, 'file')}, ${bytes(p.bytes)}`) : 'Offline'}</p></div>
              {p.on && <Button onClick={() => browse(p.id, p.handle)}>Browse</Button>}
              <Button icon="more" aria-label={`More actions for ${p.handle}`} onClick={e => openMenu(e, personMenu(p))} />
            </article>
          ))}
        </div></div>
      </div>
    </section>
  )
}

function Browse ({ b }) {
  const have = myRoots.value
  const into = f => ({ ...f, into: f.dir })
  const cols = useMemo(() => [
    { id: 'p', label: '', width: '30px', fixed: true, get: () => '', render: f => playable(f) && <Button icon="play" aria-label={`Play ${titleOf(f)}`} title="Play without downloading" onClick={() => playFrom(f, have.has(f.root))} /> },
    { id: 'name', label: 'Name', width: 'minmax(180px, 3fr)', get: titleOf, render: f => <NameCell f={f} main={titleOf(f)} sub={have.has(f.root) ? 'You have this' : f.kind === 'app' ? 'Program: can be harmful' : null} /> },
    { id: 'artist', label: 'Artist', width: 'minmax(80px, 1.3fr)', get: f => f.meta?.artist || '' },
    { id: 'dir', label: 'Folder', width: 'minmax(100px, 2fr)', get: f => f.dir, sort: f => f.dir + '/' + f.name },
    { id: 'q', label: 'Format', width: '118px', get: quality },
    { id: 'len', label: 'Length', width: '66px', cls: 'num', get: f => clock(f.meta?.secs), sort: f => f.meta?.secs },
    { id: 'size', label: 'Size', width: '82px', cls: 'num', get: f => bytes(f.size), sort: f => f.size, desc: true },
    { id: 'get', label: '', width: '44px', fixed: true, get: () => '', render: f => <Button icon="down" aria-label={`Download ${f.name}`} title="Download" quiet onClick={() => download(f)} /> }
  ], [have])
  return (
    <section class="view">
      <header class="head"><Button onClick={() => { browsing.value = null }}>Back</Button><h1>{b.handle}’s files</h1><div class="acts"><Button onClick={() => openChannel(b.id)}>Message</Button></div></header>
      <div class="panel fill"><Table label={`${b.handle}'s files`} rows={b.items} cols={cols} rowKey={f => f.root + f.dir + f.name} initialSort={{ id: 'dir', dir: 1 }} onOpen={l => download(l.map(into))}
        empty={b.loading ? <Empty mood="search" title="Opening their share">Asking {b.handle} for a file list.</Empty> : b.error ? <Empty mood="lost" title="Couldn't get their files">{b.error}</Empty> : <Empty title="Nothing shared">{b.handle} isn't sharing any files right now.</Empty>}
        onMenu={l => [
          l.length === 1 && playable(l[0]) && ['Play', () => playFrom(l[0], have.has(l[0].root))],
          [l.length > 1 ? `Download ${l.length} files` : 'Download', () => download(l.map(into))],
          l.length === 1 && ['Download whole folder', () => download(b.items.filter(f => f.dir === l[0].dir).map(into))],
          l.length === 1 && ['Copy link', () => { window.gw.copy(fileLink(l[0])); toast('Link copied') }]]}
        bar={(sel, all) => <><span>{count(all.length, 'file')}, {bytes(all.reduce((n, f) => n + f.size, 0))}</span><Button kind="hot" icon="down" quiet disabled={!sel.length} onClick={() => download(sel.map(into))}>{sel.length > 1 ? `Download ${sel.length}` : 'Download'}</Button></>} /></div>
    </section>
  )
}
