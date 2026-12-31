import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import * as S from './state.js'
import { view, config, go, modal, online, rates, busy, unread, maximized, info, init, onReady, toast, openLink, call, browsing } from './state.js'
import { sfx, measure, soundNames } from './audio.js'
import * as player from './player.js'
import * as party from './party.jsx'
import { Icon, Mark } from './icons.jsx'
import { Button, MenuLayer, Toasts, Modal, Switch } from './parts.jsx'
import { Deck } from './deck.jsx'
import { Intro } from './intro.jsx'
import { Ghost } from './ghost.jsx'
import { SourceModal, SoundCloudModal } from './sources.jsx'
import { SearchView } from './views/search.jsx'
import { TransfersView, pickTorrents } from './views/transfers.jsx'
import { LibraryView } from './views/library.jsx'
import { PeopleView } from './views/people.jsx'
import { pictureUrl } from './message.jsx'
import { ChatView } from './views/chat.jsx'
import { SettingsView } from './views/settings.jsx'
import { UpdateView } from './views/update.jsx'
import { NowView } from './views/now.jsx'
import { Screen, fullscreen } from './screen.jsx'
import { PlaylistModal } from './playlists.jsx'
import { speed } from './format.js'

const VIEWS = { search: ['Search', SearchView], transfers: ['Transfers', TransfersView], library: ['Library', LibraryView], people: ['People', PeopleView], chat: ['Chat', ChatView], settings: ['Settings', SettingsView] }
const NAMES = Object.keys(VIEWS) // the ones with a key
VIEWS.update = ['Updates', UpdateView]
VIEWS.now = ['Now playing', NowView]

const Led = ({ on, busy, label, value }) => <span class={'led' + (on ? ' on' : '') + (busy ? ' busy' : '')}><i />{label}{value !== undefined && <b>{value}</b>}</span>

function TopBar () {
  const r = rates.value
  const win = (
    <div class="winkeys">
      <button type="button" aria-label="Minimize" onClick={() => window.gw.window('min')}><i class="w-min" /></button>
      <button type="button" aria-label={maximized.value ? 'Restore' : 'Maximize'} onClick={() => window.gw.window('max')}><i class="w-max" /></button>
      <button type="button" class="w-x" aria-label="Close" onClick={() => window.gw.window('close')}><i class="w-close" /></button>
    </div>
  )
  return (
    <header class="top">
      <button type="button" class="plate" title="Run the cracktro" onClick={() => { modal.value = 'intro' }}><Mark size={26} /><span>Ghostwire</span></button>
      <div class="vents" aria-hidden="true" />
      <div class="leds"><Led on={online.value} label="Link" /><Led on={r.down > 50} busy={r.down > 50} label="Down" value={speed(r.down)} /><Led on={r.up > 50} busy={r.up > 50} label="Up" value={speed(r.up)} /></div>
      {win}
    </header>
  )
}

function Keys () {
  const news = Object.values(unread.value).reduce((a, b) => a + b, 0)
  return (
    <nav class="keypad" aria-label="Main">
      {NAMES.map(k => <button type="button" key={k} class="cap" aria-current={view.value === k ? 'page' : undefined} onClick={() => { if (view.value === k) { sfx('key'); browsing.value = null } else go(k) }}><span><Icon name={k} size={24} />{VIEWS[k][0]}</span>{k === 'transfers' && busy.value > 0 && <b>{busy.value}</b>}{k === 'chat' && news > 0 && <b>{news > 99 ? '99+' : news}</b>}{k === 'settings' && S.updates.value.found && <b title="Update available">1</b>}</button>)}
      <div class="sticker" aria-hidden="true">Be kind,<br />seed</div>
    </nav>
  )
}

const LINES = ['GHOSTWIRE DECK BIOS 1.0', 'MEMORY 640K OK (OUGHT TO BE ENOUGH)', 'LOADING IDENTITY KEY', 'SEARCHING FOR A MASTER SERVER... NONE FOUND. GOOD.', 'JACKING IN']
function Boot ({ onDone }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    sfx('boot')
    const step = config.value.motion ? 330 : 60
    const ts = LINES.map((_, i) => setTimeout(() => setN(i + 1), 250 + i * step)); ts.push(setTimeout(onDone, 700 + LINES.length * step))
    addEventListener('keydown', onDone)
    return () => { ts.forEach(clearTimeout); removeEventListener('keydown', onDone) }
  }, [])
  return <div class="boot" onClick={onDone}><Ghost /><pre>{LINES.slice(0, n).join('\n')}<i>█</i></pre></div>
}

function Onboard () {
  const [handle, setHandle] = useState(''); const [folders, setFolders] = useState([]); const [share, setShare] = useState(true); const [err, setErr] = useState(''); const [wait, setWait] = useState(false)
  const add = async () => { const p = await window.gw.pick('folder'); if (!p || folders.includes(p)) return; const bad = await window.gw.call('checkFolder', p); setErr(bad || ''); if (!bad) setFolders([...folders, p]) }
  const submit = async e => { e.preventDefault(); setWait(true); sfx('peer'); try { await window.gw.call('onboard', { handle, folders, shareDownloads: share }) } catch (x) { setErr(x.message); setWait(false) } }
  return (
    <section class="view onboard">
      <Ghost />
      <form onSubmit={submit}>
        <h1>Welcome to the wire</h1>
        <p>Ghostwire connects you straight to other people’s shared files. There’s no company or server in the middle.</p>
        <label class="field big"><span>Pick a handle</span><input value={handle} maxLength={24} autofocus placeholder="acidburn" onInput={e => setHandle(e.currentTarget.value)} /></label>
        <div class="field big"><span>Share some music</span><Button icon="folder" onClick={add}>Choose a folder</Button></div>
        {folders.map(f => <div class="folder" key={f}><span>{f}</span><Button onClick={() => setFolders(folders.filter(x => x !== f))}>Remove</Button></div>)}
        <Switch on={share} label="Share what I download" hint="You can change this any time in Settings" onChange={setShare} />
        {err && <p class="err" role="alert">{err}</p>}
        <p class="fine">Anyone on the network can see and download what you share, and people you connect to can see your IP address. Only share files you have the right to share.</p>
        <button class="btn hot large" disabled={wait || !handle.trim()} type="submit"><span>{wait ? 'Connecting' : 'Jack in'}</span></button>
      </form>
    </section>
  )
}

function Dialogs () {
  const m = modal.value; const [a, setA] = useState(''); const [b, setB] = useState('')
  useEffect(() => { setA(''); setB('') }, [m])
  const done = fn => async e => { e.preventDefault(); if (await fn()) modal.value = null }
  if (m?.picture) return <Modal title="Picture" wide><img class="full" src={pictureUrl(m.picture)} alt="Picture from chat" /></Modal>
  if (m?.playlist) return <PlaylistModal {...m.playlist} />
  if (m === 'intro') return <Intro />
  if (m === 'source') return <SourceModal />
  if (m === 'soundcloud') return <SoundCloudModal />
  if (m === 'torrent') return (
    <Modal title="Add torrent or link"><form onSubmit={done(() => openLink(a))}>
      <label class="field big"><span>Magnet, .torrent address, or ghostwire link</span><input autofocus value={a} placeholder="magnet:?xt=urn:btih:…" onInput={e => setA(e.currentTarget.value)} /></label>
      <div class="acts"><Button onClick={async () => setA((await window.gw.paste()).trim().slice(0, 8000))}>Paste</Button><Button icon="folder" onClick={async () => { modal.value = null; await pickTorrents(); view.value = 'transfers' }}>Open .torrent file</Button><button class="btn hot" type="submit" disabled={!a.trim()}><span>Add</span></button></div>
    </form></Modal>)
  if (m === 'room') return (
    <Modal title="Join or create a room"><form onSubmit={done(async () => { const n = await call('joinRoom', { name: a, secret: b }); if (n) S.openChannel(n); return n })}>
      <label class="field big"><span>Room name</span><input autofocus maxLength={32} value={a} placeholder="tape-traders" onInput={e => setA(e.currentTarget.value)} /></label>
      <label class="field big"><span>Room key (optional)</span><input maxLength={128} value={b} placeholder="Leave blank for an open room" onInput={e => setB(e.currentTarget.value)} /></label>
      <p class="fine">Set a key for a private room. Only people with the same name and key can find it.</p>
      <div class="acts"><button class="btn hot" type="submit" disabled={!a.trim()}><span>Join room</span></button></div>
    </form></Modal>)
  if (m === 'friend') return (
    <Modal title="Add friend"><form onSubmit={done(async () => { try { await window.gw.call('friend', { id: a.trim().toLowerCase(), handle: b }); toast('Added. Ghostwire will keep looking for them.'); return true } catch (x) { toast(x.message, 'error') } })}>
      <label class="field big"><span>Their Ghostwire ID</span><input autofocus value={a} placeholder="64 characters" onInput={e => setA(e.currentTarget.value)} /></label>
      <label class="field big"><span>What do you call them?</span><input maxLength={24} value={b} onInput={e => setB(e.currentTarget.value)} /></label>
      <div class="acts"><button class="btn hot" type="submit" disabled={!a.trim()}><span>Add friend</span></button></div>
    </form></Modal>)
  return null
}

function App () {
  const c = config.value; const [booted, setBooted] = useState(false); const [drop, setDrop] = useState(false)
  document.documentElement.dataset.skin = c.skin
  useEffect(() => { if (booted) onReady() }, [booted, c.onboarded])
  useEffect(() => {
    const key = e => {
      const typing = e.target.closest?.('input, select, textarea, dialog, .menu')
      const mod = info.value.platform === 'darwin' ? e.metaKey : e.ctrlKey
      if (!config.value.onboarded) return
      if (mod && e.key >= '1' && e.key <= '6') { e.preventDefault(); go(NAMES[e.key - 1]) } else if ((mod && e.key === 'k') || (e.key === '/' && !typing)) { e.preventDefault(); view.value = 'search'; setTimeout(() => { const q = document.getElementById('q'); q?.focus(); q?.select() }) } else if (e.key === ' ' && !typing && !e.target.closest?.('button, .knob')) { e.preventDefault(); player.toggle() } else if (e.key === 'f' && !mod && !typing && player.watching.value) { e.preventDefault(); fullscreen() }
    }
    const over = e => { e.preventDefault(); if (config.value.onboarded) setDrop(true) }
    const leave = e => { if (!e.relatedTarget) setDrop(false) }
    const dropped = async e => {
      e.preventDefault(); setDrop(false)
      if (!config.value.onboarded) return
      const files = [...e.dataTransfer.files]; const text = e.dataTransfer.getData('text')
      const dirs = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()?.isDirectory)
      if (!files.length && text) return openLink(text)
      const image = view.value === 'chat' && files.find(f => f.type.startsWith('image/'))
      if (image) return S.attach(image)
      for (const [i, f] of files.entries()) {
        if (/\.torrent$/i.test(f.name)) { if (await S.addTorrent(new Uint8Array(await f.arrayBuffer()), f.name)) view.value = 'transfers' } else if (dirs[i]) { try { await window.gw.call('addFolder', { path: window.gw.pathOf(f), shared: true }); toast(`Sharing ${f.name}`) } catch (x) { toast(x.message, 'error') } } else toast('Drop a .torrent file, or a folder to share', 'warn')
      }
    }
    addEventListener('keydown', key); addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', dropped)
    return () => { removeEventListener('keydown', key); removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', dropped) }
  }, [])
  const View = VIEWS[view.value][1]
  return (
    <div class={'case' + (c.crt ? ' crt' : '') + (c.motion ? '' : ' still')}>
      <div class="board" aria-hidden="true" /><div class="plastic" aria-hidden="true" />
      <TopBar />
      {c.onboarded && booted ? <Keys /> : <div class="keypad blank" />}
      <main class="bezel"><div class="tube">
        <Screen />
        <div class="content" key={view.value + booted + c.onboarded}>{!booted ? <Boot onDone={() => setBooted(true)} /> : !c.onboarded ? <Onboard /> : <View />}</div>
        <Toasts />
        {drop && <div class="dropzone"><h2>Drop it</h2><p>{view.value === 'chat' ? 'Pictures go in your message. ' : ''}.torrent files start downloading. Folders get shared.</p></div>}
        <div class="glass" aria-hidden="true" />
      </div></main>
      <Deck />
      <Dialogs /><MenuLayer />
    </div>
  )
}

// Hooks for the automated UI test.
window.__gw = { state: S, player, party, measure, soundNames }
const Failed = ({ why }) => <div class="failed"><h1>The deck didn’t start</h1><p>{why}</p><Button kind="hot" onClick={() => location.reload()}>Try again</Button></div>
init().then(() => { player.restore(); render(<App />, document.getElementById('root')); window.gw.works() }, err => render(<Failed why={err.message} />, document.getElementById('root')))
