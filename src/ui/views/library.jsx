import { useMemo, useState } from 'preact/hooks'
import { library, scan, call, toast, attempt, me } from '../state.js'
import { Button, Tabs, Table, Empty, NameCell } from '../parts.jsx'
import { bytes, clock, quality, titleOf, fileLink, count, playable } from '../format.js'
import { playList, asTrack, track } from '../player.js'
import { Icon } from '../icons.jsx'
import { shareFolder } from './settings.jsx'

export function LibraryView () {
  const [tab, setTab] = useState('music')
  const [q, setQ] = useState('')
  const lib = library.value; const sc = scan.value
  const now = track.value?.root
  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return lib.items.filter(f => (tab === 'all' || f.kind === 'audio') && words.every(w => `${f.name} ${f.dir} ${f.meta?.artist} ${f.meta?.album} ${f.meta?.title}`.toLowerCase().includes(w)))
  }, [lib, tab, q])
  const play = (f, list) => { const l = list.filter(playable); if (playable(f)) playList(l.map(asTrack), l.indexOf(f)); else attempt(() => window.gw.reveal({ kind: 'file', id: f.root })) }
  const cols = useMemo(() => [
    { id: 'p', label: '', width: '44px', fixed: true, get: () => '', render: (f, all) => playable(f) && <Button icon="play" aria-label={`Play ${titleOf(f)}`} onClick={() => play(f, all)} /> },
    { id: 'name', label: tab === 'music' ? 'Title' : 'Name', width: 'minmax(180px, 3fr)', get: tab === 'music' ? titleOf : f => f.name, render: f => <NameCell f={f} main={tab === 'music' ? titleOf(f) : f.name} /> },
    ...(tab === 'music'
      ? [{ id: 'artist', label: 'Artist', width: 'minmax(90px, 1.7fr)', get: f => f.meta?.artist || '' }, { id: 'album', label: 'Album', width: 'minmax(90px, 1.7fr)', get: f => f.meta?.album || '', sort: f => f.meta?.album ? `${f.meta.album} ${String(f.meta.track || 0).padStart(3, '0')}` : '' }, { id: 'len', label: 'Length', width: '66px', cls: 'num', get: f => clock(f.meta?.secs), sort: f => f.meta?.secs }]
      : [{ id: 'dir', label: 'Folder', width: 'minmax(100px, 2fr)', get: f => f.dir }]),
    { id: 'q', label: 'Format', width: '118px', get: quality },
    { id: 'size', label: 'Size', width: '82px', cls: 'num', get: f => bytes(f.size), sort: f => f.size, desc: true },
    { id: 'sh', label: 'Shared', width: '72px', get: f => f.shared ? 'Yes' : 'No' }
  ], [tab])
  return (
    <section class="view">
      <header class="head">
        <h1>Library</h1>
        <input class="filter" type="search" placeholder="Filter" aria-label="Filter library" value={q} onInput={e => setQ(e.currentTarget.value)} />
        <div class="acts"><Button icon="folder" onClick={shareFolder}>Share a folder</Button><Button onClick={() => { call('rescan'); toast('Checking your folders') }}>Rescan</Button></div>
      </header>
      <div class="row">
        <Tabs label="Show" value={tab} onChange={setTab} items={[['music', 'Music'], ['all', 'All files']]} />
        {sc.active && <span class="dim scan">Indexing {sc.done + 1} of {sc.total}: {sc.file}</span>}
      </div>
      <Table key={tab} label="Library" rows={rows} cols={cols} rowKey={f => f.root + f.dir + f.name} rowClass={f => f.root === now ? 'now' : ''} initialSort={{ id: tab === 'music' ? 'album' : 'name', dir: 1 }} onOpen={(l, all) => play(l[0], all)}
        empty={q ? <Empty title="No matches">Nothing in your library fits that filter.</Empty> : <Empty title="Your shelf is empty">Finished downloads land here. Share a folder to add music you already own.</Empty>}
        onMenu={l => [playable(l[0]) && ['Play', () => playList(l.filter(playable).map(asTrack))], l.length === 1 && l[0].shared && ['Copy link', () => { window.gw.copy(fileLinkOwn(l[0])); toast('Link copied') }], l.length === 1 && ['Show in folder', () => attempt(() => window.gw.reveal({ kind: 'file', id: l[0].root }))]]}
        bar={(sel, all) => <><span>{count(all.length, 'file')}, {bytes(all.reduce((n, f) => n + f.size, 0))}</span><span><Icon name="people" /> You share {count(lib.totals.files, 'file')}, {bytes(lib.totals.bytes)}</span></>} />
    </section>
  )
}

const fileLinkOwn = f => fileLink({ ...f, owner: me.value })
