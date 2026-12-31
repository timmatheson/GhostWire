import { updates, checkUpdates, installUpdate, config, setting } from '../state.js'
import { Button, Switch } from '../parts.jsx'
import { bytes } from '../format.js'

// Release notes use a little Markdown. This draws the few parts they need as plain elements, never as HTML.
const inline = s => s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^)\s]+\))/).map((x, i) => {
  if (/^\*\*.+\*\*$/.test(x)) return <b key={i}>{x.slice(2, -2)}</b>
  if (/^`.+`$/.test(x)) return <code key={i}>{x.slice(1, -1)}</code>
  const link = /^\[(.+)\]\((https:.+)\)$/.exec(x)
  return link ? <a key={i} href={link[2]} title={link[2]} onClick={e => { e.preventDefault(); window.gw.web(link[2]) }}>{link[1]}</a> : x
})
export function Notes ({ text }) {
  const out = []
  for (const line of text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const h = /^#{1,6}\s+(.*)/.exec(line); const li = /^\s*[-*]\s+(.*)/.exec(line); const last = out.at(-1)
    if (h) out.push(['h', h[1]])
    else if (li) { if (last?.[0] === 'ul') last[1].push(li[1]); else out.push(['ul', [li[1]]]) } else if (!line.trim()) out.push(['gap'])
    else if (last?.[0] === 'p') last[1] += ' ' + line.trim()
    else out.push(['p', line.trim()])
  }
  return <div class="notes">{out.map(([k, v], i) => k === 'h' ? <h3 key={i}>{inline(v)}</h3> : k === 'ul' ? <ul key={i}>{v.map((x, j) => <li key={j}>{inline(x)}</li>)}</ul> : k === 'p' ? <p key={i}>{inline(v)}</p> : null)}</div>
}

export function UpdateView () {
  const u = updates.value; const f = u.found
  return (
    <section class="view">
      <header class="head"><h1>{f ? `Ghostwire ${f.version}` : 'Updates'}</h1><span class="dim">You have {u.version}</span>
        <div class="acts">
          {f && <Button kind="hot" icon="down" disabled={u.installing} onClick={installUpdate}>{!f.easy ? 'Get the installer' : u.installing ? 'Updating' : 'Update and restart'}</Button>}
          <Button disabled={u.checking || u.installing} onClick={checkUpdates}>{u.checking ? 'Checking' : 'Check for updates'}</Button>
        </div></header>
      <div class="scroll settings"><fieldset>
        <legend>{f ? 'What’s new' : u.checked ? 'You’re up to date' : 'Not checked yet'}</legend>
        {u.error && <p class="err" role="alert">{u.error}</p>}
        {u.failed && <p class="err">Ghostwire {u.failed} didn’t open on this computer, so you’re back on the version that worked.</p>}
        {f && <p>{f.easy ? `A ${bytes(f.size)} download. Unfinished transfers pick up where they left off.` : 'This one changes parts of the app that only the installer can replace. Your settings and files stay as they are.'}</p>}
        {f && <Notes text={f.notes || 'No notes for this version.'} />}
        <Switch on={config.value.updates !== false} label="Look for updates automatically" hint="Asks GitHub twice a day, which shows it your IP address. Nothing installs until you say so." onChange={v => setting({ updates: v })} />
      </fieldset></div>
    </section>
  )
}
