import { chamber } from './holo.js'
const root = document.documentElement
const still = matchMedia('(prefers-reduced-motion: reduce)').matches
const HERO = {
  holo: ['screenshots/home.webp', document.getElementById('hero').alt],
  blackice: ['screenshots/black-ice.webp', 'Ghostwire in the Black Ice shell'],
  atomic: ['screenshots/atomic-purple.webp', 'Ghostwire in the Atomic Purple shell'],
  beige: ['screenshots/beige-box.webp', 'Ghostwire in the Beige Box shell']
}
let colors
const readColors = () => { const c = getComputedStyle(root); colors = { p: c.getPropertyValue('--p'), hot: c.getPropertyValue('--hot') } }
readColors()

for (const b of document.querySelectorAll('[data-set]')) {
  b.onclick = () => {
    root.dataset.skin = b.dataset.set
    for (const o of document.querySelectorAll('[data-set]')) o.setAttribute('aria-pressed', o === b)
    const img = document.getElementById('hero');
    [img.src, img.alt] = HERO[b.dataset.set]
    readColors()
    if (still) draw(1200)
  }
}

// Offer the right installer up front. Browsers hide which chip a Mac has, so offer both.
const base = 'https://github.com/timmatheson/GhostWire/releases/latest/download/Ghostwire-'
const ua = navigator.userAgent
const picks = /iPhone|iPad|Android/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? []
  : /Macintosh/.test(ua) ? [['mac-apple-silicon.dmg', 'Download for Mac', 'Apple Silicon, M1 or newer'], ['mac-intel.dmg', 'Download for Mac', 'Intel']]
    : /Windows/.test(ua) ? [['windows.exe', 'Download for Windows', 'Windows 10 or 11']]
      : /Linux/.test(ua) ? [['linux.deb', 'Download .deb', 'Debian, Ubuntu, Mint'], ['linux.AppImage', 'Download AppImage', 'Other Linux']] : []
if (picks.length) {
  const box = document.getElementById('get')
  box.replaceChildren(...picks.map(([file, title, note], i) => {
    const a = document.createElement('a'); a.className = 'key' + (i ? '' : ' main'); a.href = base + file
    const s = document.createElement('span'); const sm = document.createElement('small'); sm.textContent = note
    s.append(title, sm); a.append(s); return a
  }))
}

// The wire ghost, projected by hand onto a 2D canvas.
const pitch = document.querySelector('.pitch'); const narrow = matchMedia('(max-width: 820px)')
// Side by side, his wire plugs into the pitch. Stacked, there's no room for it.
const plug = () => { if (narrow.matches) delete pitch.dataset.plug; else pitch.dataset.plug = 'busy' }
plug(); narrow.addEventListener('change', plug)
chamber(document.getElementById('holo'), { motion: !still, state: () => ({ mood: 'idle' }) })

// The older shells keep their own ghost.
const cv = document.getElementById('ghost'); const g = cv.getContext('2d')
const COLS = 40; const ROWS = 22; const TAU = Math.PI * 2
let look = 0; let turn = 0
addEventListener('pointermove', e => { look = (e.clientX / innerWidth - 0.5) * 1.2 })
function point (r, a, t) {
  const v = r / ROWS; let y; let rad
  if (v < 0.42) { const k = v / 0.42 * Math.PI / 2; y = 0.55 + Math.cos(k); rad = Math.sin(k) } else {
    const k = (v - 0.42) / 0.58
    y = 0.55 - k * 1.75 + Math.cos(a * 6 + t * 1.6) * 0.17 * k ** 3
    rad = 1 + k * k * 0.2 + Math.sin(a * 6 + t * 1.6) * 0.1 * k * k + Math.sin(a * 2 - t * 1.1 + k * 3) * 0.05 * k
  }
  const b = a + turn
  return [Math.sin(b) * rad + Math.sin(t * 0.9 + v * 2.2) * 0.1 * v * v, y, Math.cos(b) * rad]
}
function draw (ms) {
  const t = ms / 1000; const dpr = Math.min(2, devicePixelRatio); const w = cv.clientWidth; const h = cv.clientHeight
  if (!w) return
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h)
  turn += (look + Math.sin(t * 0.5) * 0.25 - turn) * 0.08
  const S = Math.min(w / 4, h / 4.5); const cx = w * 0.5; const cy = h * 0.45 + Math.sin(t * 1.1) * 7
  const at = ([x, y, z]) => { const k = 6.2 / (6.2 - z); return [cx + x * S * k, cy - (y - 0.15) * S * k] }
  // The cable, with data running along it
  const x0 = cx + 0.1 * S; const y0 = cy + 1.5 * S
  const cable = f => { const u = 1 - f; const p = [[x0, y0], [x0 + 0.7 * S, y0 + 0.75 * S], [x0 + 1.5 * S, y0 - 0.5 * S], [w + 30, y0 - 0.9 * S]]; const c = [u ** 3, 3 * u * u * f, 3 * u * f * f, f ** 3]; return [0, 1].map(i => p.reduce((n, q, j) => n + q[i] * c[j], 0)) }
  g.strokeStyle = colors.p; g.globalAlpha = 0.6; g.lineWidth = 3; g.beginPath()
  for (let i = 0; i <= 50; i++) g.lineTo(...cable(i / 50))
  g.stroke(); g.globalAlpha = 1
  for (let i = 0; i < 6; i++) { const [x, y] = cable(1 - (t * 0.11 + i / 6) % 1); g.fillStyle = i % 3 ? colors.p : colors.hot; g.fillRect(x - 4, y - 4, 8, 8) }
  g.lineWidth = 1.1
  const seg = (a, b) => { if (a[2] + b[2] < -0.08) return; g.moveTo(...at(a)); g.lineTo(...at(b)) }
  g.beginPath()
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const a = c / COLS * TAU; const p = point(r, a, t)
    if (c % 2 === 0) seg(p, point(r + 1, a, t))
    if (r && r % 2 === 0) seg(p, point(r, (c + 1) / COLS * TAU, t))
  }
  for (let c = 0; c < COLS; c++) seg(point(ROWS, c / COLS * TAU, t), point(ROWS, (c + 1) / COLS * TAU, t))
  g.stroke()
  g.fillStyle = colors.hot
  for (const s of [-0.33, 0.33]) { const [x, y] = at([Math.sin(s + turn), 0.62, Math.cos(s + turn)]); const eh = S * 0.38 * (t % 4.6 < 0.12 && !still ? 0.1 : 1); const ew = S * 0.21; g.beginPath(); g.roundRect(x - ew / 2, y - eh / 2, ew, eh, ew / 2); g.fill() }
}
if (still) { draw(1200); addEventListener('resize', () => draw(1200)) } else {
  let last = 0
  const loop = ms => { requestAnimationFrame(loop); if (ms - last > 30) { last = ms; draw(ms) } }
  requestAnimationFrame(loop)
}
