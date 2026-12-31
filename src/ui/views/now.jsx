import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { config, liked, like } from '../state.js'
import { track, position, following, seek, watching } from '../player.js'
import { Button, Empty } from '../parts.jsx'
import { playlistMenu } from '../playlists.jsx'
import { TestCard } from '../screen.jsx'
import { Icon } from '../icons.jsx'

/** The song on the deck, with its words. A video fills this view by itself; see Screen. */
export function NowView () {
  const t = track.value
  if (watching.value) return null
  if (!t) return <section class="view off-air"><TestCard /><p>Nothing playing. Pick a song or a video, and its lyrics or picture show up here.</p></section>
  const on = liked.value.has(t.root)
  return (
    <section class="view now-view">
      <aside class="now-side">
        <BigSleeve key={t.ref} t={t} />
        <h1>{t.title}</h1>
        <p>{[t.artist, t.album].filter(Boolean).join(', ') || 'Unknown artist'}</p>
        {t.root && <div class="now-acts"><Button quiet icon={on ? 'heart' : 'heartline'} kind={on ? 'hot' : ''} aria-pressed={on} onClick={() => like([t.root])}>{on ? 'Liked' : 'Like'}</Button><Button icon="plus" onClick={e => playlistMenu(e, [t.root])}>Add to playlist</Button></div>}
      </aside>
      <Words key={t.ref} t={t} />
    </section>
  )
}

function BigSleeve ({ t }) {
  const [ok, set] = useState(true)
  return <div class="big-sleeve">{ok ? <img src={'/art/' + t.ref} alt="" draggable={false} onError={() => set(false)} /> : <Icon name="audio" size={72} />}</div>
}

function Words ({ t }) {
  const [x, set] = useState({ loading: true })
  const live = useRef(true)
  const ask = online => {
    set({ loading: true })
    const { ref, root, artist, title, album, secs } = t
    window.gw.call('lyrics', { ref, root, artist, title, album, secs, online }).then(words => ({ words, asked: online || config.value.lyricsOnline }), err => ({ error: err.message })).then(r => { if (live.current) set(r) })
  }
  useEffect(() => { live.current = true; ask(false); return () => { live.current = false } }, [])
  const w = x.words
  return (
    <div class="panel fill words" aria-label="Lyrics">
      {x.loading ? <p class="dim">Looking for the words</p>
        : w?.synced ? <Synced lines={w.synced} />
          : w?.plain ? <div class="scroll plain">{w.plain}</div>
            : w?.instrumental ? <Empty title="Instrumental">No words in this one.</Empty>
              : <Empty mood="lost" title={x.asked ? 'No lyrics found' : 'No lyrics in this file'}><p>{x.error || (x.asked ? 'lrclib.net doesn’t have this song either.' : 'lrclib.net may have them. It would see the song’s name and your IP address.')}</p>{!x.asked && <Button kind="hot" icon="search" onClick={() => ask(true)}>Look online</Button>}</Empty>}
      {w && !x.loading && <div class="bar"><span>From {w.from}</span></div>}
    </div>
  )
}

function Synced ({ lines }) {
  const box = useRef(); const free = useRef(0)
  const at = lines.findLastIndex(l => l.at <= position.value + 0.2)
  useLayoutEffect(() => {
    // Leave the page alone for a few seconds after someone scrolls it.
    if (Date.now() < free.current) return
    const b = box.current; const line = b.children[Math.max(0, at)]
    if (line) b.scrollTo({ top: line.offsetTop - b.clientHeight / 2 + line.clientHeight / 2, behavior: config.value.motion ? 'smooth' : 'auto' })
  }, [at])
  return <div class="scroll synced" ref={box} onWheel={() => { free.current = Date.now() + 4000 }}>{lines.map((l, i) => <button type="button" key={i} class={i === at ? 'on' : i < at ? 'past' : ''} aria-current={i === at ? 'true' : undefined} disabled={!!following.value} onClick={() => { free.current = 0; seek(l.at) }}>{l.text || '♪'}</button>)}</div>
}
