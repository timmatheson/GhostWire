import { useMemo, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { library, scan, call, toast, attempt, me, shareFiles, shelf, liked, like, modal } from '../state.js'
import { Button, Tabs, Table, Empty, NameCell, openMenu } from '../parts.jsx'
import { bytes, clock, quality, titleOf, fileLink, count, playable } from '../format.js'
import { playList, asTrack, track, playing } from '../player.js'
import { openList, pickPlaylist, playlistMenu } from '../playlists.jsx'
import { Chamber, holo, mood } from '../ghost.jsx'
import { Icon } from '../icons.jsx'
import { shareFolder } from './settings.jsx'

const shown = signal('music') // remembered while you look at other views
const NONE = {
  music: ['Your shelf is empty', 'Finished downloads land here. Share a folder to add music you already own.'],
  liked: ['Nothing liked yet', 'Click the heart beside a file, or on the deck while it plays.'],
  lists: ['An empty tape', 'Right-click any file in your library and choose Add to playlist.'],
  video: ['No videos yet', 'Finished downloads land here. Share a folder to add videos you already own.']
}
NONE.all = NONE.music

export function LibraryView () {
  const tab = shown.value
  const [q, setQ] = useState('')
  const lib = library.value; const sc = scan.value; const { playlists } = shelf.value; const likes = liked.value
  const t = track.value; const now = t?.root
  const list = tab === 'lists' ? playlists.find(p => p.id === openList.value) || playlists[0] : null
  const order = tab === 'liked' ? shelf.value.liked : list?.tracks
  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const fits = f => words.every(w => `${f.name} ${f.dir} ${f.meta?.artist} ${f.meta?.album} ${f.meta?.title}`.toLowerCase().includes(w))
    if (tab === 'liked' || tab === 'lists') {
      const by = new Map(lib.items.map(f => [f.root, f]))
      return (order || []).map(r => by.get(r)).filter(f => f && fits(f))
    }
    return lib.items.filter(f => (tab === 'all' || f.kind === (tab === 'video' ? 'video' : 'audio')) && fits(f))
  }, [lib, tab, q, order])
  const gone = order && !q ? order.length - rows.length : 0
  const play = (f, all) => { const l = all.filter(playable); if (playable(f)) playList(l.map(asTrack), l.indexOf(f)); else attempt(() => window.gw.reveal({ kind: 'file', id: f.root })) }
  const songs = !['all', 'video'].includes(tab)
  const roomy = !holo.value || !songs
  const cols = useMemo(() => [
    { id: 'p', label: '', width: '30px', fixed: true, get: () => '', render: (f, all) => playable(f) && <Button icon="play" aria-label={`Play ${titleOf(f)}`} onClick={() => play(f, all)} /> },
    { id: 'name', label: songs ? 'Title' : 'Name', width: 'minmax(180px, 3fr)', get: songs ? titleOf : f => f.name, render: f => <NameCell art f={f} main={songs ? titleOf(f) : f.name} /> },
    ...(songs
      ? [{ id: 'artist', label: 'Artist', width: 'minmax(80px, 1.7fr)', get: f => f.meta?.artist || '' }, { id: 'album', label: 'Album', width: 'minmax(80px, 1.7fr)', get: f => f.meta?.album || '', sort: f => f.meta?.album ? `${f.meta.album} ${String(f.meta.track || 0).padStart(3, '0')}` : '' }]
      : [{ id: 'dir', label: 'Folder', width: 'minmax(100px, 2fr)', get: f => f.dir }]),
    ...(tab === 'all' ? [] : [{ id: 'len', label: 'Length', width: '58px', cls: 'num', get: f => clock(f.meta?.secs), sort: f => f.meta?.secs }]),
    ...(roomy && !(holo.value && tab === 'video') ? [{ id: 'q', label: 'Format', width: '100px', get: quality }] : []),
    ...(roomy ? [{ id: 'size', label: 'Size', width: '78px', cls: 'num', get: f => bytes(f.size), sort: f => f.size, desc: true }] : []),
    { id: 'like', label: 'Liked', width: '44px', get: () => '', sort: f => likes.has(f.root) ? 0 : 1, render: f => <button type="button" class={'love' + (likes.has(f.root) ? ' on' : '')} aria-pressed={likes.has(f.root)} aria-label={`Like ${titleOf(f)}`} title={likes.has(f.root) ? 'Unlike' : 'Like'} onClick={() => like([f.root])}><Icon name={likes.has(f.root) ? 'heart' : 'heartline'} size={12} /></button> },
    { id: 'sh', label: 'Shared', width: '52px', get: f => f.shared ? 'Yes' : 'No', render: f => f.folderShared ? <button type="button" class="link" title={f.shared ? 'Stop sharing this file' : 'Share this file again'} onClick={() => shareFiles([f], !f.shared)}>{f.shared ? 'Yes' : 'No'}</button> : <span title="This folder isn’t shared">No</span> }
  ], [tab, roomy, likes])

  const roots = l => l.map(f => f.root)
  const step = (f, by) => { const to = rows[rows.indexOf(f) + by]; if (to) call('moveInPlaylist', { id: list.id, root: f.root, to: to.root }) }
  const menu = l => {
    const one = l.length === 1 && l[0]; const many = word => l.length > 1 ? `${word} ${l.length} files` : `${word} this file`
    return [
      playable(l[0]) && ['Play', () => playList(l.filter(playable).map(asTrack))],
      [l.every(f => likes.has(f.root)) ? 'Unlike' : 'Like', () => like(roots(l))],
      ['Add to playlist…', () => pickPlaylist(roots(l))],
      list && one && rows[0] !== one && ['Move up', () => step(one, -1)],
      list && one && rows.at(-1) !== one && ['Move down', () => step(one, 1)],
      list && ['Remove from this playlist', () => call('dropFromPlaylist', { id: list.id, roots: roots(l) })],
      one && one.shared && ['Copy link', () => { window.gw.copy(fileLinkOwn(one)); toast('Link copied') }],
      l.some(f => f.folderShared && f.shared) && [many('Stop sharing'), () => shareFiles(l, false)],
      l.some(f => f.folderShared && !f.shared) && [many('Share'), () => shareFiles(l, true)],
      one && ['Show in folder', () => attempt(() => window.gw.reveal({ kind: 'file', id: one.root }))]
    ]
  }
  const newList = () => { modal.value = { playlist: {} } }
  return (
    <section class="view library">
      {holo.value && <><Chamber mood={playing.value ? 'listen' : mood.value === 'sleep' ? 'sleep' : 'idle'} /><aside class="side"><div class="stage" data-stage /><div class="side-now"><h2>{t ? t.title : 'Nothing playing'}</h2><p>{t ? [t.artist, t.album].filter(Boolean).join(', ') || 'Unknown artist' : 'Pick a track and he’ll put his headphones on.'}</p></div></aside></>}
      <header class="head">
        <h1>Library</h1>
        <input class="filter" type="search" placeholder="Filter" aria-label="Filter library" value={q} onInput={e => setQ(e.currentTarget.value)} />
        <div class="acts"><Button icon="folder" onClick={shareFolder}>Share a folder</Button><Button onClick={() => { call('rescan'); toast('Checking your folders') }}>Rescan</Button></div>
      </header>
      <div class="row">
        <Tabs label="Show" value={tab} onChange={v => { shown.value = v }} items={[['music', 'Music'], ['liked', 'Liked'], ['lists', 'Playlists'], ['video', 'Videos'], ['all', 'All files']]} />
        {sc.active && <span class="dim scan">Indexing {sc.done + 1} of {sc.total}: {sc.file}</span>}
      </div>
      <div class="panel fill" data-plug={playing.value ? 'busy' : 'idle'} data-speed="0.25">
        {tab === 'lists' && <div class="lists">
          <div class="list-names">{playlists.map(p => <button type="button" key={p.id} class={'chip' + (p === list ? ' on' : '')} aria-pressed={p === list} onClick={() => { openList.value = p.id }}>{p.name} <small>{p.tracks.length}</small></button>)}<Button icon="plus" onClick={newList}>New playlist</Button></div>
          {list && <div class="list-acts"><Button kind="hot" icon="play" quiet disabled={!rows.some(playable)} onClick={() => playList(rows.filter(playable).map(asTrack))}>Play</Button><Button icon="more" aria-label={`Options for ${list.name}`} title="Playlist options" onClick={e => openMenu(e, [['Rename playlist', () => { modal.value = { playlist: { id: list.id, name: list.name } } }], ['Delete playlist (keep files)', () => { call('deletePlaylist', list.id); toast(`Deleted ${list.name}`) }, true]])} /></div>}
        </div>}
        <Table key={tab + (list?.id || '')} label="Library" rowHeight={44} rows={rows} cols={cols} rowKey={f => f.root + f.dir + f.name} rowClass={f => f.root === now ? 'now' : ''} initialSort={order || tab === 'lists' ? null : { id: tab === 'music' ? 'album' : 'name', dir: 1 }} onOpen={(l, all) => play(l[0], all)} onMenu={menu}
          empty={q ? <Empty mood="lost" title="No matches">Nothing here fits that filter.</Empty> : tab === 'lists' && !list ? <Empty title="No playlists yet"><p>Put songs and videos in the order you want them.</p><Button kind="hot" icon="plus" onClick={newList}>New playlist</Button></Empty> : <Empty title={NONE[tab][0]}>{NONE[tab][1]}</Empty>}
          bar={(sel, all) => <><span>{count(all.length, 'file')}, {bytes(all.reduce((n, f) => n + f.size, 0))}{gone > 0 && `. ${gone} more not on this computer`}</span>{sel.length > 0
            ? <span class="bar-acts">{list && sel.length === 1 && <><Button quiet icon="up" aria-label="Move up" title="Move up" disabled={sel[0] === rows[0]} onClick={() => step(sel[0], -1)} /><Button quiet class="btn square down-turn" icon="up" aria-label="Move down" title="Move down" disabled={sel[0] === rows.at(-1)} onClick={() => step(sel[0], 1)} /></>}<Button icon="plus" onClick={e => playlistMenu(e, roots(sel))}>Add to playlist</Button></span>
            : <span><Icon name="people" /> You share {count(lib.totals.files, 'file')}, {bytes(lib.totals.bytes)}</span>}</>} />
      </div>
    </section>
  )
}

const fileLinkOwn = f => fileLink({ ...f, owner: me.value })
