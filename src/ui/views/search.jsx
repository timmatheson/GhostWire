import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { search, runSearch, clearSearch, download, addTorrent, grab, browse, myRoots, peers, online, config, torrents, transfers, modal, me, toast } from '../state.js'
import { Button, Tabs, Table, Empty, NameCell, Meter, Switch } from '../parts.jsx'
import { bytes, clock, quality, titleOf, fileLink, count, speed, playable } from '../format.js'
import { playFrom } from '../player.js'
import { Ghost, Chamber, holo, mood } from '../ghost.jsx'
import { GhostSays } from '../ghost-says.jsx'
import { Gauges } from '../gauges.jsx'
import { Icon, Sigil } from '../icons.jsx'

const KINDS = [['any', 'Everything'], ['audio', 'Music'], ['video', 'Video'], ['image', 'Images'], ['text', 'Text'], ['archive', 'Archives'], ['app', 'Programs']]

export function SearchView () {
  const s = search.value
  const input = useRef()
  useEffect(() => { input.current?.focus() }, [])
  const kind = k => { search.value = { ...search.value, kind: k }; if (search.value.at) runSearch() }
  return (
    <section class={'view search' + (s.at ? '' : ' home')}>
      <form class="prompt" onSubmit={e => { e.preventDefault(); runSearch(input.current.value) }}>
        <span aria-hidden="true">&gt;</span>
        <input ref={input} id="q" value={s.text} placeholder="Artist, album, song or file" aria-label="Search" spellcheck={false} autocomplete="off" maxLength={200} onInput={e => { search.value = { ...search.value, text: e.currentTarget.value } }} />
        <select value={s.kind} aria-label="File type" onChange={e => kind(e.currentTarget.value)}>{KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <button class="btn hot" type="submit"><Icon name="search" /><span>Search</span></button>
      </form>
      {s.at ? <Results /> : holo.value ? <HoloHome /> : <Idle />}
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
      <Tabs label="Results from" value={s.tab} onChange={setTab} items={[['people', 'People', s.hits.length], ['web', 'Torrents', s.web.items.length || (s.web.waiting.length ? '…' : config.value.sources.length ? 0 : undefined)], ['cloud', 'SoundCloud', s.cloud.loading ? '…' : config.value.soundcloud ? s.cloud.items.length : undefined], ['archive', 'Free archive', s.archive.loading ? '…' : s.archive.total.toLocaleString()]]} />
      <Button onClick={clearSearch}>Clear</Button>
    </div>
    <div class="panel fill">{s.tab === 'people' ? <Hits hits={s.hits} waiting={waiting} /> : s.tab === 'web' ? <Web data={s.web} /> : s.tab === 'cloud' ? <Cloud data={s.cloud} /> : <Archive data={s.archive} />}</div>
  </>
}

function Hits ({ hits, waiting }) {
  const have = myRoots.value
  const cols = useMemo(() => [
    { id: 'p', label: '', width: '30px', fixed: true, get: () => '', render: f => playable(f) && <Button icon="play" aria-label={`Play ${titleOf(f)}`} title="Play without downloading" onClick={() => playFrom(f, have.has(f.root))} /> },
    { id: 'name', label: 'Name', width: 'minmax(180px, 3fr)', get: titleOf, render: f => <NameCell f={f} main={titleOf(f)} sub={have.has(f.root) ? 'You have this' : f.kind === 'app' ? 'Program: can be harmful' : null} /> },
    { id: 'artist', label: 'Artist', width: 'minmax(90px, 1.6fr)', get: f => f.meta?.artist || '' },
    { id: 'q', label: 'Format', width: '118px', get: quality, sort: f => f.meta?.lossless ? 9999 : f.meta?.kbps || 0, desc: true },
    { id: 'len', label: 'Length', width: '66px', cls: 'num', get: f => clock(f.meta?.secs), sort: f => f.meta?.secs },
    { id: 'size', label: 'Size', width: '82px', cls: 'num', get: f => bytes(f.size), sort: f => f.size, desc: true },
    { id: 'src', label: 'Sources', width: '76px', cls: 'num', get: f => f.owners.length, desc: true },
    { id: 'user', label: 'User', width: 'minmax(80px, 1fr)', get: f => f.handle || '', render: f => <button type="button" class="link" onClick={() => browse(f.owner, f.handle)}>{f.handle || 'anon'}</button> },
    { id: 'get', label: '', width: '44px', fixed: true, get: () => '', render: f => <Button icon="down" aria-label={`Download ${f.name}`} title="Download" quiet onClick={() => download(f)} /> }
  ], [have])
  const text = waiting ? <Empty mood="search" title="Listening for answers">Asking everyone you're connected to.</Empty>
    : peers.value.length ? <Empty mood="lost" title="Nobody online has that">Try fewer words, or check the other tabs.</Empty>
      : <Empty title="No one else is online yet">Invite friends to Ghostwire, or try the free archive tab. It works on its own.</Empty>
  return <Table label="Search results" rows={hits} cols={cols} rowKey={f => f.root} initialSort={{ id: 'src', dir: -1 }} onOpen={l => download(l)} empty={text}
    onMenu={l => [l.length === 1 && playable(l[0]) && ['Play', () => playFrom(l[0], have.has(l[0].root))], [l.length > 1 ? `Download ${l.length} files` : 'Download', () => download(l)], l.length === 1 && [`Browse ${l[0].handle || 'this user'}'s files`, () => browse(l[0].owner, l[0].handle)], l.length === 1 && ['Copy link', () => window.gw.copy(fileLink(l[0]))]]}
    bar={(sel, all) => <><span>{count(all.length, 'result')}</span><Button kind="hot" icon="down" quiet disabled={!sel.length} onClick={() => download(sel)}>{sel.length > 1 ? `Download ${sel.length}` : 'Download'}</Button></>} />
}

const age = ts => { const d = ts ? Math.floor((Date.now() - ts) / 864e5) : -1; return d < 0 ? '' : d < 1 ? 'Today' : d < 60 ? `${d}d` : d < 730 ? `${Math.round(d / 30)}mo` : `${Math.round(d / 365)}y` }

function Web ({ data }) {
  const live = new Set(torrents.value.map(t => t.hash)); const key = [...live].join()
  const cols = useMemo(() => [
    { id: 'name', label: 'Name', width: 'minmax(220px, 4fr)', get: r => r.title, render: r => <NameCell f={{ kind: r.kind, name: r.title }} main={r.title} sub={live.has(r.hash) ? 'In transfers' : r.kind === 'app' ? 'Program: can be harmful' : null} /> },
    { id: 'size', label: 'Size', width: '82px', cls: 'num', get: r => r.size ? bytes(r.size) : '', sort: r => r.size, desc: true },
    { id: 'seeds', label: 'Seeds', width: '64px', cls: 'num', get: r => r.seeds?.toLocaleString() ?? '', sort: r => r.seeds, desc: true },
    { id: 'leech', label: 'Peers', width: '64px', cls: 'num', get: r => r.leechers?.toLocaleString() ?? '', sort: r => r.leechers, desc: true },
    { id: 'age', label: 'Age', width: '60px', cls: 'num', get: r => age(r.date), sort: r => r.date, desc: true },
    { id: 'src', label: 'Source', width: 'minmax(80px, 1fr)', get: r => r.site || r.source },
    { id: 'get', label: '', width: '44px', fixed: true, get: () => '', render: r => <Button icon="down" aria-label={`Download ${r.title}`} title="Download" quiet disabled={live.has(r.hash)} onClick={() => grab(r)} /> }
  ], [key])
  if (!config.value.sources.length) return <Empty title="Search torrent sites from here"><p>Add the sites you trust, and every search checks them all at once.</p><Button kind="hot" icon="plus" onClick={() => { modal.value = 'source' }}>Add a torrent source</Button></Empty>
  const note = data.waiting.length ? `Waiting for ${data.waiting.join(', ')}` : data.errors.join('. ')
  return <Table label="Torrent results" rows={data.items} cols={cols} rowKey={r => r.id} initialSort={{ id: 'seeds', dir: -1 }} onOpen={l => l.forEach(grab)}
    onMenu={l => [[l.length > 1 ? `Download ${l.length} torrents` : 'Download', () => l.forEach(grab)]]}
    empty={data.waiting.length ? <Empty mood="search" title="Asking your sources">This can take a little while if they cover a lot of sites.</Empty> : data.errors.length ? <Empty mood="lost" title="No answer from your sources">{data.errors.join('. ')}</Empty> : <Empty mood="lost" title="No torrents match that">Try fewer words, or a different file type.</Empty>}
    bar={(sel, all) => <><span class="scan">{count(all.length, 'torrent')}{note && all.length > 0 && `. ${note}`}</span><Button kind="hot" icon="down" quiet disabled={!sel.length} onClick={() => sel.forEach(grab)}>{sel.length > 1 ? `Download ${sel.length}` : 'Download'}</Button></>} />
}

function Cloud ({ data }) {
  const [free, setFree] = useState(false)
  if (!config.value.soundcloud) return <Empty title="Search SoundCloud from here"><p>Connect it once with your own API key from SoundCloud.</p><Button kind="hot" onClick={() => { modal.value = 'soundcloud' }}>Connect SoundCloud</Button></Empty>
  if (data.loading) return <Empty mood="search" title="Asking SoundCloud">Looking for tracks.</Empty>
  if (data.error) return <Empty mood="lost" title="SoundCloud didn't answer">{data.error}</Empty>
  const list = data.items.filter(t => !free || t.free)
  return <>
    <div class="row cloud-bar"><Switch on={free} label="Only free downloads" onChange={setFree} /><p class="dim">Tracks open on SoundCloud. If the artist allows it, you can download there.</p></div>
    {!list.length ? <Empty mood="lost" title="No tracks match that">{free && data.items.length ? 'None of these artists turned downloads on. Try showing everything.' : 'Try fewer words.'}</Empty> : (
      <div class="cards">
        {list.map(t => (
          <article class="card" key={t.id}>
            <div class="cover square">{t.art && <img src={t.art} alt="" loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden' }} />}</div>
            <h3 title={t.title}>{t.title}</h3>
            <p>{t.user}</p>
            <p class="dim">{[clock(t.secs), t.license, 'SoundCloud'].filter(Boolean).join(', ')}</p>
            <div class="card-act">{t.free ? <Button kind="hot" onClick={() => window.gw.web(t.page)}>Get on SoundCloud</Button> : <Button onClick={() => window.gw.web(t.page)}>Listen</Button>}{t.buy && <Button onClick={() => window.gw.web(t.buy)}>Buy</Button>}</div>
          </article>
        ))}
      </div>)}
  </>
}

export function Archive ({ data }) {
  const live = new Set(torrents.value.map(t => t.name))
  if (data.loading) return <Empty mood="search" title="Checking the archive">Looking through free music, films, books and software.</Empty>
  if (data.error) return <Empty mood="lost" title="The archive didn't answer">{data.error}. Your peer search still works.</Empty>
  if (!data.items.length) return <Empty mood="lost" title="Nothing free matches that">The archive has netlabel albums, taped concerts, old films, books and shareware. Try a genre, like dub or chiptune.</Empty>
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
const Chips = () => <div class="chips">{TRY.map(t => <button type="button" key={t} class="chip" onClick={() => runSearch(t)}>{t}</button>)}</div>
const headline = n => n ? `${count(n, 'person', 'people')} on the wire` : online.value ? 'You’re on the wire' : 'Connecting to the wire'

function Idle () {
  const n = peers.value.length
  return (
    <div class="idle">
      <Ghost />
      <GhostSays />
      <div class="idle-text">
        <h1>{headline(n)}</h1>
        <p>{n ? 'Search their shared files, or pull something free from the archive.' : 'No one else is around yet. The free archive has thousands of albums to start with.'}</p>
        <Chips />
      </div>
    </div>
  )
}

const MOVING = ['active', 'queued', 'metadata']
function HoloHome () {
  const list = peers.value
  const moving = [
    ...transfers.value.map(t => ({ key: t.id, name: t.name, p: t.received / t.size, state: t.state, speed: t.speed })),
    ...torrents.value.map(t => ({ key: t.hash, name: t.name, p: t.progress, state: t.state, speed: t.down }))
  ].filter(t => MOVING.includes(t.state))
  return <>
    <Chamber mood={mood.value} label="The Ghostwire ghost, floating in a hologram" />
    <div class="home-grid">
      <div class="home-left"><aside class="panel deck-stats"><h2>Your deck</h2><Gauges shared /></aside><GhostSays /></div>
      <div data-stage />
      <aside class="home-side">
        <div class="panel" data-plug={online.value ? (moving.length ? 'busy' : 'idle') : 'off'} data-speed="0.3">
          <h2>On the wire</h2>
          {!list.length && <><p class="dim">{online.value ? 'Just you so far. Send a friend your ID and you’ll find each other from anywhere.' : 'Looking for the network.'}</p><Button onClick={() => { window.gw.copy(me.value); toast('Your ID is copied. Send it to a friend.') }}>Copy my ID</Button></>}
          {list.slice(0, 4).map(p => <div class="person" key={p.id}><Sigil id={p.id} size={34} /><div><h3>{p.handle}</h3><p>{p.status || count(p.files, 'file')}</p></div><Button onClick={() => browse(p.id, p.handle)}>Browse</Button></div>)}
        </div>
        {moving.length > 0 && <div class="panel"><h2>Coming down</h2>{moving.slice(0, 2).map(t => <div class="mini" key={t.key}><div><b>{t.name}</b><span>{Math.floor((t.p || 0) * 100)}%</span></div><Meter value={t.p || 0} state={t.state} /><p>{speed(t.speed) || (t.state === 'metadata' ? 'Finding peers' : 'Starting')}</p></div>)}</div>}
      </aside>
    </div>
    <h1 class="wire-title">{headline(list.length)}</h1>
    <Chips />
  </>
}
