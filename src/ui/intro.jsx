import { useEffect, useRef } from 'preact/hooks'
import { chiptune } from './audio.js'
import { modal, config } from './state.js'

const SCROLL = '   GHOSTWIRE   ...   no servers, no masters, just people with good taste and spare bandwidth   ...   greetings to everyone who ever left a download running overnight on a 56k line, labeled a burned CD in marker, or waited three days for the last 2 percent   ...   respect to the netlabels, the tapers, the trackers and the seeders   ...   buy the record, see the show, own your music   ...   press any key to return to the deck   ...   '

/** An old-school crack intro: copper bars, a starfield, a sine scroller and a tracker tune. */
export function Intro () {
  const ref = useRef()
  useEffect(() => {
    const quiet = config.value.sound ? chiptune() : () => {}
    const cv = ref.current; const g = cv.getContext('2d'); const W = 480; const H = 270
    cv.width = W; cv.height = H; g.imageSmoothingEnabled = false
    const css = getComputedStyle(document.documentElement); const get = name => css.getPropertyValue(name).trim()
    // Skins with a light screen use dark ink, which wouldn't show here.
    const p = get('--beam') || get('--p'); const hot = get('--beam-hot') || get('--hot')
    const stars = Array.from({ length: 130 }, () => ({ x: Math.random() * W, y: Math.random() * H, z: 0.3 + Math.random() * 1.7 }))
    // Pre-render the scroll text once, then blit it a column at a time along a sine.
    const strip = document.createElement('canvas'); let sg = strip.getContext('2d'); sg.font = '22px "Departure Mono"'
    strip.width = Math.ceil(sg.measureText(SCROLL).width); strip.height = 30
    sg = strip.getContext('2d'); sg.font = '22px "Departure Mono"'; sg.fillStyle = '#fff'; sg.textBaseline = 'top'; sg.fillText(SCROLL, 0, 2)
    const ghost = new Path2D('M690 566V452a190 190 0 0 0-380 0v262q32-54 64 0t64 0 64 0 64 0 64 0q24-44 24-90 0-58 60-58h54')
    let raf; const t0 = performance.now(); const still = !config.value.motion
    const frame = now => {
      if (!still) raf = requestAnimationFrame(frame)
      const t = still ? 6 : (now - t0) / 1000
      g.fillStyle = '#04050a'; g.fillRect(0, 0, W, H)
      for (const s of stars) { s.x -= s.z * 1.3; if (s.x < 0) { s.x = W; s.y = Math.random() * H } g.globalAlpha = Math.min(1, s.z / 1.6); g.fillStyle = '#fff'; g.fillRect(s.x | 0, s.y | 0, s.z > 1.3 ? 2 : 1, 1) }
      g.globalAlpha = 1
      for (let b = 0; b < 7; b++) {
        const y = 88 + Math.sin(t * 1.5 + b * 0.42) * 62; const h = 15
        for (let i = 0; i < h; i++) { const k = 1 - Math.abs(i / h * 2 - 1); g.globalAlpha = 0.85; g.fillStyle = `hsl(${(b * 26 + t * 45) % 360} 90% ${k * 58}%)`; g.fillRect(0, (y + i) | 0, W, 1) }
      }
      g.globalAlpha = 1
      g.save(); g.translate(W / 2 + Math.sin(t * 1.1) * 42, 92 + Math.sin(t * 2.2) * 9); g.scale(0.28, 0.28); g.translate(-525, -490)
      g.lineCap = g.lineJoin = 'round'; g.lineWidth = 84; g.strokeStyle = '#04050a'; g.stroke(ghost); g.fillStyle = '#04050a'; g.fill(ghost); g.lineWidth = 34; g.strokeStyle = p; g.stroke(ghost)
      g.fillStyle = hot; if (t % 3.4 > 0.12) { g.fillRect(408, 430, 50, 78); g.fillRect(530, 430, 50, 78) }
      g.restore()
      g.font = '44px "Departure Mono"'; g.textAlign = 'center'; g.fillStyle = '#04050a'; g.fillText('GHOSTWIRE', W / 2 + 3, 199); g.fillStyle = '#fff'; g.fillText('GHOSTWIRE', W / 2, 196)
      const off = (t * 92) % strip.width
      for (let x = 0; x < W; x += 2) g.drawImage(strip, (off + x) % strip.width, 0, 2, 30, x, 224 + Math.sin(x * 0.021 + t * 3) * 11, 2, 30)
      g.globalCompositeOperation = 'multiply'; const gr = g.createLinearGradient(0, 210, 0, 262); gr.addColorStop(0, hot); gr.addColorStop(1, p); g.fillStyle = gr; g.fillRect(0, 208, W, 62); g.globalCompositeOperation = 'source-over'
    }
    raf = requestAnimationFrame(frame)
    const out = e => { e.preventDefault(); e.stopPropagation(); modal.value = null }
    addEventListener('keydown', out, true)
    return () => { quiet(); cancelAnimationFrame(raf); removeEventListener('keydown', out, true) }
  }, [])
  return <div class="intro" role="dialog" aria-label="Cracktro" onClick={() => { modal.value = null }}><canvas ref={ref} /></div>
}
