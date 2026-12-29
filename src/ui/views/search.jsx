import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { search, runSearch, download, addTorrent, browse, myRoots, peers, online, config, torrents } from '../state.js'
import { Button, Tabs, Table, Empty, NameCell } from '../parts.jsx'
import { bytes, clock, quality, titleOf, fileLink, count } from '../format.js'
import { ghostScene } from '../scene.js'
import { sfx } from '../audio.js'
import { Icon } from '../icons.jsx'

const KINDS = [['any', 'Everything'], ['audio', 'Music'], ['video', 'Video'], ['image', 'Images'], ['text', 'Text'], ['archive', 'Archives'], ['app', 'Programs']]

export function SearchView () {
  const s = search.value
  const input = useRef()
  useEffect(() => { input.current?.focus() }, [])
  const kind = k => { search.value = { ...search.value, kind: k }; if (search.value.at) runSearch() }
  return (
    <section class="view search">
      <form class="prompt" onSubmit={e => { e.preventDefault(); runSearch(input.current.value) }}>
        <span aria-hidden="true">&gt;</span>
        <input ref={input} id="q" value={s.text} placeholder="Artist, album, song or file" aria-label="Search" spellcheck={false} autocomplete="off" maxLength={200} onInput={e => { sfx('type'); search.value = { ...search.value, text: e.currentTarget.value } }} />
        <select value={s.kind} aria-label="File type" onChange={e => kind(e.currentTarget.value)}>{KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <button class="btn hot" type="submit"><Icon name="search" /><span>Search</span></button>
      </form>
      {s.at ? <Results /> : <Idle />}
    </section>
  )
}

function Results () {
  const s = search.value
  const waiting = Date.now() - s.at < 6000
  const [, bump] = useState(0)
  useEffect(() => { const t = setTimeout(() => bump(n => n + 1), 6100); return () => clearTimeout(t) }, [s.at])
  const setTab = tab => { search.value = { ...search.value, tab, picked: true } }
  return <>
    <div class="row">
      <Tabs label="Results from" value={s.tab} onChange={setTab} items={[['people', 'People', s.hits.length], ['archive', 'Free archive', s.archive.loading ? '…' : s.archive.total.toLocaleString()]]} />
      <Button onClick={() => { search.value = { ...search.value, at: 0, id: null, text: '', hits: [] } }}>Clear</Button>
    </div>
    {s.tab === 'people' ? <Hits hits={s.hits} waiting={waiting} /> : <Archive data={s.archive} />}
  </>
}

function Hits ({ hits, waiting }) {
  const have = myRoots.value
  const cols = useMemo(() => [
    { id: 'name', label: 'Name', width: 'minmax(200px, 3fr)', get: titleOf, render: f => <NameCell f={f} main={titleOf(f)} sub={have.has(f.root) ? 'You have this' : f.kind === 'app' ? 'Program: can be harmful' : null} /> },
    { id: 'artist', label: 'Artist', width: 'minmax(90px, 1.6fr)', get: f => f.meta?.artist || '' },
    { id: 'q', label: 'Format', width: '118px', get: quality, sort: f => f.meta?.lossless ? 9999 : f.meta?.kbps || 0, desc: true },
    { id: 'len', label: 'Length', width: '66px', cls: 'num', get: f => clock(f.meta?.secs), sort: f => f.meta?.secs },
    { id: 'size', label: 'Size', width: '82px', cls: 'num', get: f => bytes(f.size), sort: f => f.size, desc: true },
    { id: 'src', label: 'Sources', width: '76px', cls: 'num', get: f => f.owners.length, desc: true },
    { id: 'user', label: 'User', width: 'minmax(80px, 1fr)', get: f => f.handle || '', render: f => <button type="button" class="link" onClick={() => browse(f.owner, f.handle)}>{f.handle || 'anon'}</button> },
    { id: 'get', label: '', width: '44px', fixed: true, get: () => '', render: f => <Button icon="down" aria-label={`Download ${f.name}`} title="Download" quiet onClick={() => download(f)} /> }
  ], [have])
  const text = waiting ? <Empty title="Listening for answers">Asking everyone you're connected to.</Empty>
    : peers.value.length ? <Empty title="Nobody online has that">Try fewer words, or check the free archive tab.</Empty>
      : <Empty title="No one else is online yet">Invite friends to Ghostwire, or try the free archive tab. It works on its own.</Empty>
  return <Table label="Search results" rows={hits} cols={cols} rowKey={f => f.root} initialSort={{ id: 'src', dir: -1 }} onOpen={l => download(l)} empty={text}
    onMenu={l => [[l.length > 1 ? `Download ${l.length} files` : 'Download', () => download(l)], l.length === 1 && [`Browse ${l[0].handle || 'this user'}'s files`, () => browse(l[0].owner, l[0].handle)], l.length === 1 && ['Copy link', () => window.gw.copy(fileLink(l[0]))]]}
    bar={(sel, all) => <><span>{count(all.length, 'result')}</span><Button kind="hot" icon="down" quiet disabled={!sel.length} onClick={() => download(sel)}>{sel.length > 1 ? `Download ${sel.length}` : 'Download'}</Button></>} />
}

export function Archive ({ data }) {
  const live = new Set(torrents.value.map(t => t.name))
  if (data.loading) return <Empty title="Checking the archive">Looking through free releases and live shows.</Empty>
  if (data.error) return <Empty title="The archive didn't answer">{data.error}. Your peer search still works.</Empty>
  if (!data.items.length) return <Empty title="Nothing free matches that">The archive covers netlabels and concerts taped with permission. Try a genre, like dub or chiptune.</Empty>
  return (
    <div class="cards">
      {data.items.map(a => (
        <article class="card" key={a.id}>
          <div class="cover"><img src={a.art} alt="" loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden' }} /></div>
          <h3 title={a.title}>{a.title}</h3>
          <p>{a.creator}</p>
          <p class="dim">{[a.type, a.license, bytes(a.size)].filter(Boolean).join(', ')}</p>
          <div class="card-act">
            {live.has(a.id) ? <span class="got">In transfers</span> : <Button kind="hot" icon="down" quiet onClick={() => addTorrent(a.torrent, a.title)}>Get it</Button>}
            <Button onClick={() => window.gw.web('https://archive.org/details/' + a.id)}>Details</Button>
          </div>
        </article>
      ))}
    </div>
  )
}

const TRY = ['chiptune', 'ambient', 'dub techno', 'breakcore', 'jazz', 'lo-fi']
function Idle () {
  const canvas = useRef()
  const c = config.value
  useEffect(() => ghostScene(canvas.current, { motion: c.motion }), [c.skin, c.motion])
  const n = peers.value.length
  return (
    <div class="idle">
      <canvas ref={canvas} aria-hidden="true" />
      <div class="idle-text">
        <h1>{n ? `${count(n, 'person', 'people')} on the wire` : online.value ? 'You’re on the wire' : 'Connecting to the wire'}</h1>
        <p>{n ? 'Search their shared files, or pull something free from the archive.' : 'No one else is around yet. The free archive has thousands of albums to start with.'}</p>
        <div class="chips">{TRY.map(t => <button type="button" key={t} class="chip" onClick={() => runSearch(t)}>{t}</button>)}</div>
      </div>
    </div>
  )
}
