import { useEffect, useRef } from 'preact/hooks'
import { signal } from '@preact/signals'
import { view, streams, party, toggleNow } from './state.js'
import { el, track, playing, position, duration, watching, stalled, blind, blank, following, toggle, seek, eject } from './player.js'
import { tuneOut } from './party.jsx'
import { clock } from './format.js'
import { Button } from './parts.jsx'

const wide = signal(false)
document.addEventListener('fullscreenchange', () => { wide.value = !!document.fullscreenElement })
export const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : document.querySelector('.screen')?.requestFullscreen().catch(() => {})

/** What stations showed when there was nothing to show. */
export const TestCard = () => <img class="testcard" src="/testcard.svg" alt="Television test card" draggable={false} />

/** How much of the video is here, when it is still arriving. */
function arrived (t) {
  const s = streams.value.find(x => 's/' + x.root === t.ref)
  if (s) return s.state === 'done' ? null : s.received / s.size
  return t.ref.startsWith('p/') && party.value.tuned?.ref === t.ref && party.value.tuned.progress < 1 ? party.value.tuned.progress : null
}

/**
 * The video. It never leaves the page, since that would pause it; instead it changes shape:
 * the whole tube when open, above the conversation in chat, a corner everywhere else.
 */
export function Screen () {
  const film = useRef()
  useEffect(() => { film.current.append(el) }, [])
  const t = watching.value ? track.value : null; const d = duration.value
  const mode = !t ? 'off' : view.value === 'now' ? 'full' : view.value === 'chat' ? 'dock' : 'mini'
  const got = t && arrived(t)
  return (
    <section class={'screen' + (playing.value ? '' : ' paused')} data-mode={mode} aria-label="Video" aria-hidden={!t}>
      <div class="film" ref={film} onClick={() => mode === 'mini' && !wide.value ? toggleNow() : toggle()} onDblClick={fullscreen} />
      {t && (blank.value || blind.value) && <TestCard />}
      {t && blind.value && <p class="film-note">There’s sound, but this video’s picture is in a format Ghostwire can’t show.</p>}
      {t && stalled.value && !blind.value && <p class="film-note" role="status">{got === null ? 'Loading' : `Getting the video, ${Math.floor(got * 100)}%`}</p>}
      {t && <div class="film-bar">
        <Button icon={playing.value ? 'pause' : 'play'} quiet aria-label={playing.value ? 'Pause video' : 'Play video'} onClick={toggle} />
        <span class="film-time">{clock(position.value) || '0:00'}{d ? ` / ${clock(d)}` : ''}</span>
        <input type="range" class="seek" min="0" max={d || 1} step="0.1" value={position.value} disabled={!d || !!following.value} aria-label="Video position" style={{ '--at': d ? position.value / d : 0 }} onInput={e => seek(Number(e.currentTarget.value))} />
        {!wide.value && <Button icon={mode === 'full' ? 'shrink' : 'up'} aria-label={mode === 'full' ? 'Shrink video' : 'Enlarge video'} title={mode === 'full' ? 'Keep watching in the corner' : 'Enlarge'} onClick={toggleNow} />}
        <Button icon="grow" quiet aria-label={wide.value ? 'Leave full screen' : 'Full screen'} title="Full screen (F)" onClick={fullscreen} />
        {!wide.value && <Button icon="close" quiet aria-label="Close video" title="Close" onClick={() => { if (view.value === 'now') toggleNow(); following.value ? tuneOut() : eject() }} />}
      </div>}
    </section>
  )
}
