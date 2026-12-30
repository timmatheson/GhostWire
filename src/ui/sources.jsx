import { useState } from 'preact/hooks'
import { config, call, modal, toast } from './state.js'
import { Button, Modal, Switch } from './parts.jsx'

/** A form that keeps its error on screen, because toasts sit behind the dialog. */
function Ask ({ title, action, fields, run, children }) {
  const [v, set] = useState({}); const [err, setErr] = useState(''); const [wait, setWait] = useState(false)
  const submit = async e => {
    e.preventDefault(); setErr(''); setWait(true)
    try { await run(v); modal.value = null } catch (x) { setErr(x.message); setWait(false) }
  }
  return (
    <Modal title={title}><form onSubmit={submit}>
      {fields.map(([k, label, placeholder, opts], i) => <label class="field big" key={k}><span>{label}</span><input autofocus={!i} value={v[k] || ''} placeholder={placeholder} spellcheck={false} autocomplete="off" {...opts} onInput={e => set({ ...v, [k]: e.currentTarget.value })} /></label>)}
      {children}
      {err && <p class="err" role="alert">{err}</p>}
      <div class="acts"><button class="btn hot" type="submit" disabled={wait}><span>{wait ? 'Checking' : action}</span></button></div>
    </form></Modal>
  )
}

export const SourceModal = () => (
  <Ask title="Add a torrent source" action="Add source" fields={[['url', 'Torznab address', 'http://127.0.0.1:9117/api/v2.0/indexers/all/results/torznab'], ['key', 'API key (if it has one)', '', { type: 'password' }], ['name', 'Name (optional)', 'My indexers', { maxLength: 40 }]]}
    run={async v => { await window.gw.call('addSource', v); toast('Source added. Search away.') }}>
    <p class="fine">Torznab is the standard feed for torrent search. Jackett and Prowlarr are free apps that turn hundreds of sites into one, and some sites offer their own. You pick the sites, and you’re responsible for what you download.</p>
    <div class="row start"><Button onClick={() => window.gw.web('https://github.com/Jackett/Jackett')}>Get Jackett</Button><Button onClick={() => window.gw.web('https://prowlarr.com')}>Get Prowlarr</Button></div>
  </Ask>
)
export const SoundCloudModal = () => (
  <Ask title="Connect SoundCloud" action="Connect" fields={[['id', 'Client ID', ''], ['secret', 'Client secret', '', { type: 'password' }]]}
    run={async v => { await window.gw.call('connectSoundCloud', v); toast('SoundCloud connected') }}>
    <p class="fine">SoundCloud gives each app user their own key. Make one on their site, then paste both parts here. They stay on this computer.</p>
    <div class="row start"><Button onClick={() => window.gw.web('https://soundcloud.com/you/apps')}>Get a key</Button></div>
  </Ask>
)

export function SourceSettings () {
  const c = config.value
  return (
    <fieldset><legend>Search sources</legend>
      <p>Every search goes to the people you’re connected to, the free archive, and the sources you add here.</p>
      {c.sources.map(s => <div class="folder" key={s.id}><Switch on={s.on} label={s.name} hint={new URL(s.url).host} onChange={on => call('toggleSource', { id: s.id, on })} /><Button onClick={() => call('removeSource', s.id)}>Remove</Button></div>)}
      <Button icon="plus" onClick={() => { modal.value = 'source' }}>Add a torrent source</Button>
      <div class="folder"><span><b>SoundCloud</b>{c.soundcloud ? 'Connected' : 'Not connected'}</span>{c.soundcloud ? <Button onClick={() => call('disconnectSoundCloud')}>Disconnect</Button> : <Button onClick={() => { modal.value = 'soundcloud' }}>Connect</Button>}</div>
    </fieldset>
  )
}
