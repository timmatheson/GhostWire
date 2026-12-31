import { useState } from 'preact/hooks'
import { config, setting, call, library, info, me, toast, modal, updates, go } from '../state.js'
import { Button, Switch } from '../parts.jsx'
import { bytes, count } from '../format.js'
import { sfx } from '../audio.js'
import { SourceSettings } from '../sources.jsx'

export const SKINS = [['holo', 'Holo', 'Ghost in the projector'], ['blackice', 'Black Ice', 'Smoked shell, cold blue tube'], ['atomic', 'Atomic Purple', 'See-through, like ’98'], ['beige', 'Beige Box', 'Yellowed plastic, amber tube'], ['pocket', 'Pea Soup', 'Pocket console, four shades of green'], ['sport', 'Splashproof', 'Beach-day yellow, rubber keys'], ['sunset', 'Dead Mall', 'Neon sunset, closed forever'], ['red', 'Eyestrain', 'Red on black, headache included'], ['zine', 'Zine', 'Photocopied after hours']]

export async function shareFolder () {
  const p = await window.gw.pick('folder')
  if (!p) return
  try { await window.gw.call('addFolder', { path: p, shared: true }); toast('Folder shared. Indexing it now.') } catch (err) { toast(err.message, 'error') }
}

const Text = ({ label, value, onSave, max, placeholder }) => {
  const [v, set] = useState(value || '')
  return <label class="field"><span>{label}</span><input value={v} maxLength={max} placeholder={placeholder} onInput={e => set(e.currentTarget.value)} onBlur={() => v !== value && onSave(v)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /></label>
}
const Limit = ({ label, value, onSave }) => (
  <label class="field"><span>{label}</span><select value={value} onChange={e => onSave(Number(e.currentTarget.value))}>{[0, 100, 250, 500, 1000, 2500, 5000, 10000, 25000].map(k => <option key={k} value={k * 1024}>{k ? (k < 1000 ? `${k} KB/s` : `${k / 1000} MB/s`) : 'No limit'}</option>)}</select></label>
)

export function SettingsView () {
  const c = config.value; const os = info.value.platform
  const limits = p => call('setLimits', { ...c.limits, ...p })
  return (
    <section class="view">
      <header class="head"><h1>Settings</h1></header>
      <div class="scroll settings">
        <fieldset><legend>Shell</legend>
          <div class="skins">{SKINS.map(([k, name, note]) => <button type="button" key={k} data-skin={k} aria-pressed={c.skin === k} onClick={() => { setting({ skin: k }); sfx('skin') }}><i /><b>{name}</b><small>{note}</small></button>)}</div>
          <Switch on={c.crt} label="Scanlines and glass" onChange={crt => setting({ crt })} />
          <Switch on={c.motion} label="Animation" hint="Turn off to save battery" onChange={motion => setting({ motion })} />
          <Switch on={c.quotes !== false} label="Ghost quotes" hint="He has opinions about a free internet" onChange={quotes => setting({ quotes })} />
        </fieldset>
        <fieldset><legend>Sound</legend>
          <Switch on={c.sound} label="Interface sounds" onChange={sound => setting({ sound })} />
          <label class="field"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value={c.volume} disabled={!c.sound} onChange={e => { setting({ volume: Number(e.currentTarget.value) }); sfx('done') }} /></label>
        </fieldset>
        <fieldset><legend>Lyrics</legend>
          <Switch on={c.lyricsOnline} label="Look up lyrics online" hint="Asks lrclib.net about songs without their own. It sees the song and your IP address." onChange={lyricsOnline => setting({ lyricsOnline })} />
        </fieldset>
        <fieldset><legend>You</legend>
          <Text label="Handle" value={c.handle} max={24} onSave={handle => call('setProfile', { handle })} />
          <Text label="Status" value={c.status} max={120} placeholder="What are you listening to?" onSave={status => call('setProfile', { status })} />
          <div class="field"><span>Your ID</span><code title={me.value}>{me.value.slice(0, 20)}…</code><Button onClick={() => { window.gw.copy(me.value); toast('Your ID is copied') }}>Copy</Button></div>
        </fieldset>
        <fieldset><legend>Folders</legend>
          <p>You share {count(library.value.totals.files, 'file')} ({bytes(library.value.totals.bytes)}). Anyone on Ghostwire can see and download them. Hidden files and shortcuts are never shared.</p>
          <div class="folder"><span title={c.downloadDir}><b>Downloads</b>{c.downloadDir}</span><Button onClick={async () => { const p = await window.gw.pick('folder'); if (p) call('setDownloadDir', p) }}>Change</Button></div>
          <Switch on={c.shareDownloads} label="Share what I download" hint="Keeps files alive for the next person" onChange={v => call('setShareDownloads', v)} />
          <Switch on={c.seedAfter} label="Keep sharing torrents after they finish" hint="Turn off to stop each one as soon as it’s done" onChange={seedAfter => setting({ seedAfter })} />
          <p>To keep one file to yourself, click Yes in the Library’s Shared column.</p>
          {c.folders.map(f => <div class="folder" key={f.path}><span title={f.path}><b>{f.shared ? 'Shared' : 'Only in my library'}</b>{f.path}</span><Button onClick={() => call('addFolder', { path: f.path, shared: !f.shared })}>{f.shared ? 'Stop sharing' : 'Share'}</Button><Button onClick={() => call('removeFolder', f.path)}>Remove</Button></div>)}
          <Button icon="folder" onClick={shareFolder}>Share a folder</Button>
        </fieldset>
        <SourceSettings />
        <fieldset><legend>Speed</legend>
          <Limit label="Download limit" value={c.limits.down} onSave={down => limits({ down })} />
          <Limit label="Upload limit" value={c.limits.up} onSave={up => limits({ up })} />
          <p>Each limit applies separately to people and to torrents.</p>
        </fieldset>
        <fieldset><legend>System</legend>
          <Switch on={c.notify} label="Tell me when a download finishes" onChange={notify => setting({ notify })} />
          <Switch on={c.closeToTray} label={os === 'darwin' ? 'Keep running in the menu bar when closed' : 'Keep running in the tray when closed'} onChange={closeToTray => setting({ closeToTray })} />
          <Switch on={c.magnets} label="Open magnet links with Ghostwire" hint="Replaces your current torrent app for magnet links" onChange={magnets => setting({ magnets })} />
        </fieldset>
        <fieldset><legend>Privacy</legend>
          <p>Connections to people are encrypted, but not anonymous: anyone you connect to, and anyone in a torrent swarm, can see your IP address. Searches also go to archive.org, and to any torrent sources and SoundCloud account you add. Update checks go to GitHub. Lyrics you look up come from lrclib.net.</p>
          {c.blocked.map(b => <div class="folder" key={b.key}><span><b>Blocked</b>{b.handle || b.key.slice(0, 12)}</span><Button onClick={() => call('unblock', b.key)}>Unblock</Button></div>)}
        </fieldset>
        <fieldset><legend>About</legend><p>Ghostwire {info.value.version}</p><Button kind={updates.value.found ? 'hot' : ''} onClick={() => go('update')}>{updates.value.found ? `Update to ${updates.value.found.version}` : 'Updates and release notes'}</Button><Button onClick={() => { modal.value = 'intro' }}>Run the cracktro</Button></fieldset>
      </div>
    </section>
  )
}
