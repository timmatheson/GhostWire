import { useMemo, useState } from 'preact/hooks'
import { library, scan, call, toast, attempt, me, shareFiles } from '../state.js'
import { Button, Tabs, Table, Empty, NameCell } from '../parts.jsx'
import { bytes, clock, quality, titleOf, fileLink, count, playable } from '../format.js'
import { playList, asTrack, track, playing } from '../player.js'
import { Chamber, holo, mood } from '../ghost.jsx'
import { Icon } from '../icons.jsx'
import { shareFolder } from './settings.jsx'

export function LibraryView () {
  const [tab, setTab] = useState('music')
  const [q, setQ] = useState('')
  const lib = library.value; const sc = scan.value
  const t = track.value; const now = t?.root
  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return lib.items.filter(f => (tab === 'all' || f.kind === 'audio') && words.every(w => `${f.name} ${f.dir} ${f.meta?.artist} ${f.meta?.album} ${f.meta?.title}`.toLowerCase().includes(w)))
  }, [lib, tab, q])
  const play = (f, list) => { const l = list.filter(playable); if (playable(f)) playList(l.map(asTrack), l.indexOf(f)); else attempt(() => window.gw.reveal({ kind: 'file', id: f.root })) }
  const roomy = !holo.value || tab === 'all'
  const cols = useMemo(() => [
    { id: 'p', label: '', width: '44px', fixed: true, get: () => '', render: (f, all) => playable(f) && <Button icon="play" aria-label={`Play ${titleOf(f)}`} onClick={() => play(f, all)} /> },
    { id: 'name', label: tab === 'music' ? 'Title' : 'Name', width: 'minmax(180px, 3fr)', get: tab === 'music' ? titleOf : f => f.name, render: f => <NameCell f={f} main={tab === 'music' ? titleOf(f) : f.name} /> },
    ...(tab === 'music'
      ? [{ id: 'artist', label: 'Artist', width: 'minmax(90px, 1.7fr)', get: f => f.meta?.artist || '' }, { id: 'album', label: 'Album', width: 'minmax(90px, 1.7fr)', get: f => f.meta?.album || '', sort: f => f.meta?.album ? `${f.meta.album} ${String(f.meta.track || 0).padStart(3, '0')}` : '' }, { id: 'len', label: 'Length', width: '66px', cls: 'num', get: f => clock(f.meta?.secs), sort: f => f.meta?.secs }]
      : [{ id: 'dir', label: 'Folder', width: 'minmax(100px, 2fr)', get: f => f.dir }]),
    ...(roomy ? [{ id: 'q', label: 'Format', width: '118px', get: quality }, { id: 'size', label: 'Size', width: '82px', cls: 'num', get: f => bytes(f.size), sort: f => f.size, desc: true }] : []),
    { id: 'sh', label: 'Shared', width: '72px', get: f => f.shared ? 'Yes' : 'No', render: f => f.folderShared ? <button type="button" class="link" title={f.shared ? 'Stop sharing this file' : 'Share this file again'} onClick={() => shareFiles([f], !f.shared)}>{f.shared ? 'Yes' : 'No'}</button> : <span title="This folder isn’t shared">No</span> }
  ], [tab, roomy])
  return (
    <section class="view library">
      {holo.value && <><Chamber mood={playing.value ? 'listen' : mood.value === 'sleep' ? 'sleep' : 'idle'} /><aside class="side"><div class="stage" data-stage /><div class="side-now"><h2>{t ? t.title : 'Nothing playing'}</h2><p>{t ? [t.artist, t.album].filter(Boolean).join(', ') || 'Unknown artist' : 'Pick a track and he’ll put his headphones on.'}</p></div></aside></>}
      <header class="head">
        <h1>Library</h1>
        <input class="filter" type="search" placeholder="Filter" aria-label="Filter library" value={q} onInput={e => setQ(e.currentTarget.value)} />
        <div class="acts"><Button icon="folder" onClick={shareFolder}>Share a folder</Button><Button onClick={() => { call('rescan'); toast('Checking your folders') }}>Rescan</Button></div>
      </header>
      <div class="row">
        <Tabs label="Show" value={tab} onChange={setTab} items={[['music', 'Music'], ['all', 'All files']]} />
        {sc.active && <span class="dim scan">Indexing {sc.done + 1} of {sc.total}: {sc.file}</span>}
      </div>
      <div class="panel fill" data-plug={playing.value ? 'busy' : 'idle'} data-speed="0.25"><Table key={tab} label="Library" rows={rows} cols={cols} rowKey={f => f.root + f.dir + f.name} rowClass={f => f.root === now ? 'now' : ''} initialSort={{ id: tab === 'music' ? 'album' : 'name', dir: 1 }} onOpen={(l, all) => play(l[0], all)}
        empty={q ? <Empty mood="lost" title="No matches">Nothing in your library fits that filter.</Empty> : <Empty title="Your shelf is empty">Finished downloads land here. Share a folder to add music you already own.</Empty>}
        onMenu={l => [playable(l[0]) && ['Play', () => playList(l.filter(playable).map(asTrack))], l.length === 1 && l[0].shared && ['Copy link', () => { window.gw.copy(fileLinkOwn(l[0])); toast('Link copied') }], l.some(f => f.folderShared && f.shared) && [l.length > 1 ? `Stop sharing ${l.length} files` : 'Stop sharing this file', () => shareFiles(l, false)], l.some(f => f.folderShared && !f.shared) && [l.length > 1 ? `Share ${l.length} files` : 'Share this file', () => shareFiles(l, true)], l.length === 1 && ['Show in folder', () => attempt(() => window.gw.reveal({ kind: 'file', id: l[0].root }))]]}
        bar={(sel, all) => <><span>{count(all.length, 'file')}, {bytes(all.reduce((n, f) => n + f.size, 0))}</span><span><Icon name="people" /> You share {count(lib.totals.files, 'file')}, {bytes(lib.totals.bytes)}</span></>} /></div>
    </section>
  )
}

const fileLinkOwn = f => fileLink({ ...f, owner: me.value })
