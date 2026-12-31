import { useEffect, useId, useRef } from 'preact/hooks'
import { track, playing, position, duration, volume, shuffle, repeat, toggle, next, prev, seek, setVolume, queue, index, following, watching } from './player.js'
import { analyser, sfx } from './audio.js'
import { config, rates, liked, like, view, toggleNow } from './state.js'
import { clock } from './format.js'
import { Icon } from './icons.jsx'
import { DeckParty, offered, tapeOf, spot } from './party.jsx'

const hue = s => [...(s || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)

/** The reels carry the real position: tape winds from the left spool to the right one. */
export function Cassette ({ t, at: p, spin }) {
  const win = useId()
  const r = k => Math.sqrt(12 ** 2 + k * (27 ** 2 - 12 ** 2))
  const reel = (x, rad) => <g transform={`translate(${x} 47)`}><circle r={rad} class="tape" /><g class="reel"><circle r="10.5" class="hub" />{[0, 60, 120, 180, 240, 300].map(a => <rect key={a} x="-1.4" y="-10" width="2.8" height="4.5" transform={`rotate(${a})`} class="tooth" />)}</g></g>
  return (
    <div class={'bay' + (spin ? ' spin' : '') + (t ? ' loaded' : '')}>
      <svg viewBox="0 0 172 108" key={t?.ref} class="cassette" style={{ '--label': hue(t?.album || t?.artist || t?.title) }} aria-hidden="true">
        <defs><clipPath id={win}><rect x="42" y="34" width="88" height="27" rx="5" /></clipPath></defs>
        <rect x="1" y="1" width="170" height="106" rx="7" class="shell" />
        <rect x="12" y="8" width="148" height="66" rx="4" class="label" />
        <rect x="12" y="57" width="148" height="5" class="stripe" /><rect x="12" y="64" width="148" height="3" class="stripe two" />
        <text x="19" y="21" class="ink">{(t?.title || '').slice(0, 25)}</text>
        <rect x="42" y="34" width="88" height="27" rx="5" class="window" />
        <g clip-path={`url(#${win})`}>{reel(60, r(1 - p))}{reel(112, r(p))}</g>
        <path d="M36 107l7-24h86l7 24z" class="foot" />
        {[8, 164].map(x => [8, 100].map(y => <circle key={x + y} cx={x} cy={y} r="2.6" class="screw" />))}
      </svg>
      <span class="bay-empty">No tape</span>
    </div>
  )
}

/** Vacuum-fluorescent style display: spectrum when something plays, network traffic otherwise. */
function Display () {
  const ref = useRef()
  const { skin, motion } = config.value
  useEffect(() => {
    const cv = ref.current; const g = cv.getContext('2d')
    const css = getComputedStyle(document.documentElement); const col = css.getPropertyValue('--p'); const hot = skin === 'holo' ? '#ffffff' : css.getPropertyValue('--hot')
    const N = 32; const peak = new Float32Array(N); const level = new Float32Array(N); const hist = new Float32Array(N * 2)
    let raf; let last = 0; let data; let tickAt = 0
    const draw = now => {
      raf = requestAnimationFrame(draw)
      if (document.hidden || now - last < (motion ? 30 : 500)) return
      last = now
      const dpr = devicePixelRatio; const w = cv.clientWidth; const h = cv.clientHeight
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h)
      const seg = 4; const rows = Math.floor(h / seg)
      if (playing.value && analyser) {
        data ||= new Uint8Array(analyser.frequencyBinCount)
        analyser.getByteFrequencyData(data)
        const bin = analyser.context.sampleRate / analyser.fftSize; const bw = w / N
        for (let i = 0; i < N; i++) {
          const a = Math.floor(45 * (320 ** (i / N)) / bin); const b = Math.max(a + 1, Math.ceil(45 * (320 ** ((i + 1) / N)) / bin))
          let v = 0; for (let k = a; k < b && k < data.length; k++) v = Math.max(v, data[k])
          v = Math.max(0, (v / 255 - 0.12) / 0.88) ** 1.25 * (0.8 + i / N * 0.45)
          level[i] = Math.max(Math.min(1, v), level[i] - 0.06); peak[i] = Math.max(level[i], peak[i] - 0.012)
          const n = Math.round(level[i] * rows)
          for (let r = 0; r < rows; r++) { g.globalAlpha = r < n ? 1 : 0.07; g.fillStyle = r > rows * 0.8 ? hot : col; g.fillRect(i * bw + 1, h - (r + 1) * seg, bw - 2, seg - 1) }
          g.globalAlpha = 1; g.fillStyle = hot; g.fillRect(i * bw + 1, h - Math.max(1, Math.round(peak[i] * rows)) * seg, bw - 2, seg - 1)
        }
      } else {
        if (now - tickAt > 450) { tickAt = now; hist.copyWithin(0, 1); hist[hist.length - 1] = rates.value.down + rates.value.up }
        const top = Math.max(64 * 1024, ...hist); const bw = w / hist.length
        for (let i = 0; i < hist.length; i++) {
          const n = hist[i] > 50 ? Math.max(1, Math.round(hist[i] / top * rows)) : 0
          for (let r = 0; r < rows; r++) { g.globalAlpha = r < n ? 0.9 : 0.07; g.fillStyle = col; g.fillRect(i * bw + 1, h - (r + 1) * seg, bw - 2, seg - 1) }
        }
      }
      g.globalAlpha = 1
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [skin, motion])
  return <canvas ref={ref} aria-hidden="true" />
}

function Knob () {
  const v = volume.value; const notch = useRef(Math.round(v * 20)); const drag = useRef(null)
  const set = n => { setVolume(n); const k = Math.round(volume.value * 20); if (k !== notch.current) { notch.current = k; sfx('notch') } }
  return (
    <div class="knob-wrap">
      <div class="knob" role="slider" tabIndex={0} aria-label="Volume" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} style={{ '--turn': `${-135 + v * 270}deg` }}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, x: e.clientX, v } }}
        onPointerMove={e => { if (drag.current) set(drag.current.v + (drag.current.y - e.clientY + e.clientX - drag.current.x) / 160) }}
        onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
        onWheel={e => set(volume.value - e.deltaY / 900)}
        onKeyDown={e => { const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key]; if (d) { e.preventDefault(); set(volume.value + d) } }}><i /></div>
      <span class="legend">Volume</span>
    </div>
  )
}

const Key = ({ icon, label, on, onClick, wide, flip, disabled }) => <button type="button" disabled={disabled} class={'tkey' + (wide ? ' wide' : '') + (on ? ' on' : '')} aria-label={label} title={label} aria-pressed={on} onClick={onClick}><Icon name={icon} flip={flip} /></button>

export function Deck () {
  const t = track.value; const d = duration.value; const led = !!following.value
  // With an empty bay, show the tape playing in the room that's open.
  const p = t ? null : offered.value; const tape = tapeOf(p)
  return (
    <footer class="deck">
      <Cassette t={t || tape} at={t ? d ? position.value / d : 0 : tape && p.song.meta?.secs ? spot(p) / p.song.meta.secs : 0} spin={t ? playing.value : !!tape && p.playing} />
      <div class="vfd">
        <div class="vfd-top"><div class={'now' + (t ? ' open' : '')} onClick={() => t && view.value !== 'now' && toggleNow()}>{t ? <><b title={t.title}>{t.title}</b><span>{[t.artist, t.album].filter(Boolean).join(' / ') || 'Unknown artist'}</span></> : tape ? <><b class="off">{tape.title}</b><span>{p.handle} is {p.playing ? 'playing' : 'paused'} in {p.room}</span></> : <><b class="off">Nothing playing</b><span>Network activity</span></>}</div>
          <DeckParty />
          <div class="clock">{t ? <>{clock(position.value) || '0:00'}<em>{d ? '-' + clock(d - position.value) : ''}</em></> : null}</div></div>
        <Display />
        <input class="seek" type="range" min="0" max={d || 1} step="0.1" value={position.value} disabled={!d || led} aria-label="Position" style={{ '--at': d ? position.value / d : 0 }} onInput={e => seek(Number(e.currentTarget.value))} />
      </div>
      <div class="transport">
        <div class="keys"><Key icon="next" flip label="Previous" disabled={led} onClick={prev} /><Key wide icon={playing.value ? 'pause' : 'play'} label={playing.value ? 'Pause' : 'Play'} onClick={toggle} /><Key icon="next" label="Next" disabled={led} onClick={() => next()} /></div>
        <div class="keys small"><Key icon="shuffle" label="Shuffle" disabled={led} on={shuffle.value} onClick={() => { shuffle.value = !shuffle.value; sfx(shuffle.value ? 'on' : 'off') }} /><Key icon="repeat" label="Repeat" disabled={led} on={repeat.value} onClick={() => { repeat.value = !repeat.value; sfx(repeat.value ? 'on' : 'off') }} />
          <Key icon={liked.value.has(t?.root) ? 'heart' : 'heartline'} label={liked.value.has(t?.root) ? 'Unlike' : 'Like'} disabled={!t?.root} on={liked.value.has(t?.root)} onClick={() => like([t.root])} /><Key icon={watching.value ? 'video' : 'lyrics'} label={watching.value ? 'Video' : t ? 'Lyrics' : 'Screen'} on={view.value === 'now'} onClick={toggleNow} /><span class="legend">{queue.value.length > 1 ? `${index.value + 1} of ${queue.value.length}` : ''}</span></div>
      </div>
      <Knob />
    </footer>
  )
}
