import { useEffect, useState } from 'preact/hooks'
import { transfers, torrents, call, modal, toast, go, attempt, addTorrent, library, rates } from '../state.js'
import { Button, Empty, Meter, openMenu, Switch } from '../parts.jsx'
import { bytes, speed, eta, count, playable } from '../format.js'
import { Icon } from '../icons.jsx'
import { playList, asTrack } from '../player.js'
import { Chamber, holo, mood } from '../ghost.jsx'
import { Gauges } from '../gauges.jsx'

const PEER = { active: 'Downloading', queued: 'Queued', waiting: 'Waiting for a source', paused: 'Paused', error: 'Failed', done: 'Finished' }
const TORRENT = { active: 'Downloading', metadata: 'Finding peers', checking: 'Checking files', starting: 'Starting', paused: 'Paused', error: 'Failed', seeding: 'Seeding' }

export async function pickTorrents () { for (const f of (await window.gw.pick('torrent')) || []) await addTorrent(f) }
export async function makeTorrent (kind) {
  const p = await window.gw.pick(kind)
  if (!p) return
  toast('Building the torrent. Big folders take a minute.')
  const r = await call('createTorrent', p)
  if (r) { window.gw.copy(r.magnet); toast('Now seeding. Magnet link copied.') }
}

const MOVING = ['active', 'metadata']
export function TransfersView () {
  const a = transfers.value; const b = torrents.value
  const all = [...a.map(t => ({ ...t, type: 'peer', key: t.id })), ...b.map(t => ({ ...t, type: 'torrent', key: t.hash }))].sort((x, y) => y.added - x.added)
  const r = rates.value
  const wait = all.length > 0 && !all.some(t => MOVING.includes(t.state)) && all.some(t => ['waiting', 'error'].includes(t.state))
  return (
    <section class="view transfers">
      {holo.value && <><Chamber mood={wait && mood.value === 'idle' ? 'lost' : mood.value} /><aside class="side"><div class="stage" data-stage /><div class="panel"><Gauges /></div></aside></>}
      <header class="head">
        <h1>Transfers</h1>
        <div class="acts">
          <Button icon="plus" kind="hot" onClick={() => { modal.value = 'torrent' }}>Add torrent or link</Button>
          <Button onClick={e => openMenu(e, [['Share a file as a torrent', () => makeTorrent('seed')], ['Share a folder as a torrent', () => makeTorrent('seedFolder')]])}>Create torrent</Button>
          {a.some(t => t.state === 'done') && <Button onClick={() => call('clearDone')}>Clear finished</Button>}
        </div>
      </header>
      <div class="scroll">
        {!all.length && <Empty title="Nothing moving">Search for something, or drop a .torrent file anywhere in this window.</Empty>}
        {all.map(t => <Row key={t.key} t={t} />)}
      </div>
      <div class="bar"><span>This session: {bytes(r.session.down)} down, {bytes(r.session.up)} up</span><span>All time: {bytes(r.stats.down)} down, {bytes(r.stats.up)} up</span></div>
    </section>
  )
}

function Row ({ t }) {
  const [open, setOpen] = useState(false)
  const peer = t.type === 'peer'
  const act = a => call(peer ? 'transfer' : 'torrent', peer ? { id: t.id, act: a } : { hash: t.hash, act: a })
  const p = peer ? t.received / t.size : t.progress
  const over = t.state === 'done' || t.state === 'seeding'
  const facts = [
    t.error && t.state === 'error' ? t.error : (peer ? PEER : TORRENT)[t.state],
    over ? bytes(t.size) : t.size ? `${bytes(t.received)} of ${bytes(t.size)}` : null,
    peer ? (t.state === 'active' && t.sources ? count(t.sources, 'source') : null) : (t.peers ? count(t.peers, 'peer') : null),
    !peer && t.uploaded ? `${bytes(t.uploaded)} shared` : null,
    t.state === 'active' ? eta(peer ? (t.size - t.received) / t.speed : t.eta / 1000) : null
  ].filter(Boolean)
  const lib = peer && t.state === 'done' ? library.value.items.find(f => f.root === t.root) : null
  const menu = [
    peer ? null : ['Copy magnet link', async () => { const d = await call('torrentDetail', t.hash); if (d) { window.gw.copy(d.magnet); toast('Magnet link copied') } }],
    ['Show in folder', () => attempt(() => window.gw.reveal(peer ? { kind: 'transfer', id: t.id } : { kind: 'torrent', id: t.hash }))],
    [over || !peer ? 'Remove from list (keep files)' : 'Cancel download', () => act('remove'), true]
  ]
  return (
    <article class={'xfer panel ' + t.state} data-plug={MOVING.includes(t.state) ? 'busy' : ['waiting', 'error'].includes(t.state) ? 'off' : undefined} data-speed={Math.min(1, (peer ? t.speed : t.down) / 4e6 || 0)} onContextMenu={e => openMenu(e, menu)}>
      <Icon name={peer ? t.kind : 'transfers'} size={24} />
      <div class="xfer-main">
        <div class="xfer-top"><h3 title={t.name}>{t.name}</h3><span class="rate">{!over && speed(peer ? t.speed : t.down)}{!peer && t.up > 50 && <em>{speed(t.up)} up</em>}</span></div>
        <Meter value={p || 0} state={t.state} />
        <p>{facts.join(', ')}</p>
        {open && <Files hash={t.hash} />}
      </div>
      <div class="xfer-act">
        {!lib && peer && t.state === 'active' && playable(t) && <Button icon="play" aria-label="Play while it downloads" title="Play while it downloads" onClick={() => playList([{ ...asTrack(t), ref: 'd/' + t.id }])} />}
        {lib && playable(lib) && <Button icon="play" aria-label="Play" title="Play" onClick={() => playList([asTrack(lib)])} />}
        {!peer && t.state !== 'metadata' && <Button aria-expanded={open} onClick={() => setOpen(!open)}>Files</Button>}
        {['paused', 'error', 'waiting'].includes(t.state) ? <Button icon="play" aria-label="Resume" title="Resume" onClick={() => act('resume')} /> : t.state !== 'done' && <Button icon="pause" aria-label="Pause" title="Pause" onClick={() => act('pause')} />}
        <Button icon="more" aria-label="More actions" onClick={e => openMenu(e, menu)} />
      </div>
    </article>
  )
}

function Files ({ hash }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    let on = true
    const load = () => call('torrentDetail', hash).then(v => { if (on) setD(v) })
    load(); const t = setInterval(load, 2000)
    return () => { on = false; clearInterval(t) }
  }, [hash])
  if (!d) return null
  if (!d.files.length) return <p class="dim">Files show up here once the torrent is running.</p>
  const flip = i => { const skip = d.files.filter(f => f.i === i ? !f.skip : f.skip).map(f => f.i); if (skip.length < d.files.length) call('torrentFiles', { hash, skip }) }
  const songs = d.files.filter(f => !f.skip && playable(f))
  const play = f => playList(songs.map(s => ({ ref: `t/${hash}/${s.i}`, kind: s.kind, title: s.name.replace(/\.[^.]+$/, ''), artist: '' })), songs.indexOf(f))
  return (
    <ul class="files">
      {d.files.map(f => (
        <li key={f.i}>
          <span class="fname">{songs.includes(f) && <Button icon="play" aria-label={`Play ${f.name}`} title={f.progress < 1 ? 'Play while it downloads' : 'Play'} onClick={() => play(f)} />}{f.progress < 1 ? <Switch on={!f.skip} label={f.path} onChange={() => flip(f.i)} /> : f.path}</span>
          <span class="num">{f.skip ? 'Skipped' : f.progress < 1 ? Math.floor(f.progress * 100) + '%' : 'Done'}</span><span class="num">{bytes(f.size)}</span>
        </li>
      ))}
    </ul>
  )
}
export const seeTransfers = () => go('transfers')
