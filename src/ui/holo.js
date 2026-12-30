// The Holo skin's projector: the Ghostwire ghost as a hologram, and the wire that plugs into
// whatever is live on screen. Views mark a [data-stage] for him to float in and a [data-plug]
// on each panel he should connect to.
const ICE = '201,242,255', CY = '84,214,255', BL = '31,123,255', RED = '#ff3d5a', TAU = Math.PI * 2
const rgba = (c, a) => `rgba(${c},${a})`
function ell (g, x, y, rx, ry, a0 = 0, a1 = TAU) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, a0, a1); g.stroke() }

function surface (th, v, t, amp) {
  if (v < .4) { const p = v / .4 * Math.PI / 2; return [Math.sin(p) * Math.sin(th), Math.cos(p), Math.sin(p) * Math.cos(th)] }
  const k = (v - .4) / .6, r = 1 + .16 * k * k + amp * k * k * Math.sin(th * 6 + t * 1.7)
  return [r * Math.sin(th), -1.42 * k + .17 * k * k * Math.cos(th * 7 - t * 1.3), r * Math.cos(th)]
}
function ghost (g, o, t) {
  const { x, y, s, mood = 'idle' } = o, bob = Math.sin(t * 1.4) * .05, yaw = (o.yaw || 0) + Math.sin(t * .5) * .16, P = .2
  const pr = ([a, b, c]) => {
    const X = a * Math.cos(yaw) + c * Math.sin(yaw), Z = c * Math.cos(yaw) - a * Math.sin(yaw), Y = b * Math.cos(P) - Z * Math.sin(P), z = Z * Math.cos(P) + b * Math.sin(P), k = s / (1 - z * .1)
    return [x + X * k, y - (Y + bob) * k]
  }
  const U = 28, V = 15, pts = [], dim = o.dim || 1
  for (let j = 0; j <= V; j++) { pts.push([]); for (let i = 0; i <= U; i++) pts[j].push(pr(surface(i / U * TAU, j / V, t, .07))) }
  const front = new Path2D(), back = new Path2D(), body = new Path2D()
  for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
    const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i + 1], d = pts[j + 1][i]
    const f = (c[0] - a[0]) * (d[1] - b[1]) - (c[1] - a[1]) * (d[0] - b[0]) > 0, p = f ? front : back
    if (f) { body.moveTo(...a); body.lineTo(...b); body.lineTo(...c); body.lineTo(...d); body.closePath() }
    p.moveTo(...b); p.lineTo(...c); p.lineTo(...d)
  }
  const fill = g.createLinearGradient(0, y - s, 0, y + s * 1.6)
  fill.addColorStop(0, `rgba(20,96,190,${.8 * dim})`); fill.addColorStop(.45, `rgba(6,38,98,${.82 * dim})`); fill.addColorStop(1, `rgba(6,60,150,${.25 * dim})`)
  g.save(); g.lineJoin = g.lineCap = 'round'
  g.strokeStyle = rgba(CY, .16 * dim); g.lineWidth = 1; g.stroke(back)
  g.shadowColor = rgba(CY, .9); g.shadowBlur = s * .3; g.fillStyle = fill; g.fill(body); g.shadowBlur = 0
  g.strokeStyle = rgba(CY, .3 * dim); g.lineWidth = Math.max(2.5, s / 28); g.stroke(front)
  g.strokeStyle = rgba(ICE, .85 * dim); g.lineWidth = Math.max(.9, s / 95); g.stroke(front)
  // eyes sit on the sheet, so they turn with him
  const look = mood === 'search' ? Math.sin(t * 1.6) * .3 : 0
  const on = (th, h) => pr([Math.sin(th) * 1.02 * Math.sqrt(1 - Math.max(0, h) ** 2), h, Math.cos(th) * 1.02 * Math.sqrt(1 - Math.max(0, h) ** 2)])
  g.shadowColor = RED; g.shadowBlur = s * .3; g.fillStyle = g.strokeStyle = RED; g.lineWidth = s * .085
  const blink = mood === 'idle' && t % 5 > 4.85 ? .15 : 1
  for (const e of [-1, 1]) {
    const c = e * .37 + look, line = q => { g.beginPath(); q.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...on(c + p[0], p[1]))); g.stroke() }
    if (mood === 'listen') line([-1, -.6, -.2, .2, .6, 1].map(k => [k * .15, .0 + .16 * (1 - k * k)]))
    else if (mood === 'sleep') line([[-.15, -.02], [0, -.06], [.15, -.02]])
    else if (mood === 'lost') { line([[-.12, .16], [.12, -.12]]); line([[.12, .16], [-.12, -.12]]) } else {
      const big = mood === 'connect' ? 1.2 : 1; g.beginPath()
      for (let i = 0; i < 28; i++) { const a = i / 28 * TAU, q = n => Math.sign(n) * Math.abs(n) ** .5; g[i ? 'lineTo' : 'moveTo'](...on(c + q(Math.cos(a)) * .115 * big, .03 + q(Math.sin(a)) * .2 * blink * big)) }
      g.fill()
    }
  }
  if (mood === 'listen') {
    g.shadowColor = rgba(CY, 1); g.shadowBlur = s * .2; g.strokeStyle = rgba(ICE, 1); g.lineWidth = s * .085; g.beginPath()
    for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI; g[i ? 'lineTo' : 'moveTo'](...pr([Math.cos(a) * 1.13, Math.sin(a) * 1.13, 0])) } g.stroke()
    for (const e of [-1, 1]) { const [px, py] = pr([e * 1.13, -.04, .1]); g.fillStyle = '#0b4fae'; g.lineWidth = s * .05; g.beginPath(); g.roundRect(px - s * .13, py - s * .27, s * .26, s * .54, s * .11); g.fill(); g.stroke() }
  }
  g.restore()
  return pr(surface((o.side || 1) * 1.15, .97, t, .07))
}
function spline (p) {
  const out = []
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], d = p[i + 2] || c
    for (let k = 0; k < 20; k++) { const u = k / 20, f = n => .5 * (2 * b[n] + (c[n] - a[n]) * u + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * u * u + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * u ** 3); out.push([f(0), f(1)]) }
  }
  out.push(p[p.length - 1]); return out
}
function wire (g, from, w, t) {
  const q = spline([from, ...w.pts]), k = w.k || 1, a = w.off ? .45 : 1
  g.save(); g.lineCap = g.lineJoin = 'round'
  const path = new Path2D(); q.forEach((p, i) => path[i ? 'lineTo' : 'moveTo'](...p))
  g.strokeStyle = rgba(BL, .35 * a); g.lineWidth = 11 * k; g.stroke(path)
  g.shadowColor = rgba(CY, 1); g.shadowBlur = w.off ? 0 : 14; g.strokeStyle = rgba(w.off ? '110,150,190' : ICE, w.off ? .7 : 1); g.lineWidth = 3.6 * k; g.stroke(path)
  const n = w.pulses ?? 5
  if (!w.off) for (let i = 0; i < n; i++) { // pulses run toward the ghost, because files come in
    const u = 1 - ((i / n + t * (w.speed || .12)) % 1), p = q[Math.floor(u * (q.length - 1))]
    g.fillStyle = i % 2 ? RED : '#fff'; g.shadowColor = i % 2 ? RED : '#fff'; g.save(); g.translate(...p); g.rotate(Math.PI / 4); g.fillRect(-4.5 * k, -4.5 * k, 9 * k, 9 * k); g.restore()
  }
  const e = q[q.length - 1], b = q[q.length - 4]; g.translate(...e); g.rotate(w.angle ?? Math.atan2(e[1] - b[1], e[0] - b[0])); g.scale(k, k)
  g.shadowColor = rgba(CY, 1); g.shadowBlur = w.off ? 0 : 12; g.fillStyle = w.off ? '#8fb0cc' : '#c9f2ff'
  g.beginPath(); g.roundRect(-4, -11, 24, 22, 5); g.fill(); g.fillRect(20, -7, 12, 4); g.fillRect(20, 3, 12, 4)
  g.restore()
}
function disc (g, x, y, r, up) { // one projector plate
  const ry = r * .2
  g.save(); g.globalCompositeOperation = 'lighter'
  for (const [k, c, a] of [[1.75, BL, .5], [1.05, CY, .65], [.62, '255,240,232', .95]]) {
    g.save(); g.translate(x, y); g.scale(1, .24); const f = g.createRadialGradient(0, 0, 0, 0, 0, r * k); f.addColorStop(0, rgba(c, a)); f.addColorStop(.45, rgba(c, a * .4)); f.addColorStop(1, rgba(c, 0)); g.fillStyle = f; g.beginPath(); g.arc(0, 0, r * k, 0, TAU); g.fill(); g.restore()
  }
  g.strokeStyle = rgba(ICE, .95); g.lineWidth = 3.5; g.shadowColor = rgba(CY, 1); g.shadowBlur = 16; ell(g, x, y, r * .86, ry * .86); g.shadowBlur = 0
  g.strokeStyle = rgba(CY, .45); g.lineWidth = 1; ell(g, x, y, r * 1.22, ry * 1.22); ell(g, x, y, r * 1.62, ry * 1.62)
  for (let i = 0; i < 84; i++) { const a = i / 84 * TAU, A = r * 1.27, B = r * (i % 7 ? 1.32 : 1.4); g.strokeStyle = rgba(CY, i % 7 ? .3 : .7); g.beginPath(); g.moveTo(x + Math.cos(a) * A, y + Math.sin(a) * A * .2); g.lineTo(x + Math.cos(a) * B, y + Math.sin(a) * B * .2); g.stroke() }
  for (let i = 0; i < 22; i++) { const a = i / 22 * TAU, px = x + Math.cos(a) * r * 1.5, py = y + Math.sin(a) * r * .3; g.fillStyle = 'rgba(255,214,190,.75)'; g.beginPath(); g.ellipse(px, py, 7, 2, 0, 0, TAU); g.fill() }
  g.restore()
}

function beam (g, { cx, top, bot, r }) {
  g.save(); g.globalCompositeOperation = 'lighter'
  const f = g.createLinearGradient(cx - r, 0, cx + r, 0); for (const [k, a] of [[0, 0], [.14, .3], [.5, .5], [.86, .3], [1, 0]]) f.addColorStop(k, rgba(BL, a))
  g.fillStyle = f; g.fillRect(cx - r, top, r * 2, bot - top)
  for (const k of [-.97, -.8, .8, .97]) { const l = g.createLinearGradient(0, top, 0, bot); l.addColorStop(0, rgba(CY, .8)); l.addColorStop(.5, rgba(BL, .12)); l.addColorStop(1, rgba(CY, .8)); g.fillStyle = l; g.fillRect(cx + k * r, top, 2, bot - top) }
  g.restore(); disc(g, cx, top, r); disc(g, cx, bot, r)
}
function live (g, o, t) {
  const { cx, top, bot, r } = o; g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'
  for (let i = 0; i < 4; i++) { const u = (i / 4 + t * .03) % 1, y = bot - (bot - top) * u, a = Math.sin(u * Math.PI); g.strokeStyle = rgba(BL, .75 * a); g.lineWidth = 2; const s = t * .5 + i * 2; ell(g, cx, y, r * (.74 + .14 * Math.sin(i * 3)), r * .16, s, s + 4.2) }
  for (let i = 0; i < 90; i++) { const h = Math.sin(i * 91.7) * 43758.5, f = h - Math.floor(h), u = (f + t * (.02 + (i % 5) * .008)) % 1, x = cx + Math.sin(i * 12.9) * r * .82; g.fillStyle = rgba(CY, .75 * Math.sin(u * Math.PI)); const z = i % 9 ? 1.5 : 2.6; g.fillRect(x, bot - (bot - top) * u, z, z) }
  for (const y of [top, bot]) for (let i = 0; i < 3; i++) { const s = t * (y === top ? .35 : -.35) + i * TAU / 3; g.strokeStyle = rgba(CY, .95); g.lineWidth = 4; g.shadowColor = rgba(CY, 1); g.shadowBlur = 12; ell(g, cx, y, r * 1.1, r * .22, s, s + .7) }
  g.restore()
}
/** Real music levels, drawn as a ring around him. */
function ring (g, x, y, r, data) {
  g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = rgba(CY, .9); g.lineWidth = Math.max(2, r / 42); g.beginPath()
  for (let i = 0; i < 96; i++) {
    const a = i / 96 * TAU - Math.PI / 2; const m = Math.min(i, 96 - i) / 48; const v = data ? data[Math.floor(2 + m ** 1.8 * data.length * .55)] / 255 : 0
    const n = r * (.04 + .32 * Math.max(0, v - .15) ** 1.3); const c = Math.cos(a); const s = Math.sin(a)
    g.moveTo(x + c * r, y + s * r); g.lineTo(x + c * (r + n), y + s * (r + n))
  }
  g.stroke(); g.strokeStyle = rgba(ICE, .8); g.lineWidth = 1.5; ell(g, x, y, r * .95, r * .95); g.restore()
}

const mix = (a, b, k) => a + (b - a) * k
/** From his hem, sagging, then straight into the panel's edge. */
function route ([hx, hy], p, floor) {
  if (p.off) return [[hx + p.side * 40, Math.min(floor, hy + 60)], [hx + p.side * 78, Math.min(floor + 24, hy + 96)], [hx + p.side * 96, Math.min(floor + 52, hy + 128)]]
  const dx = p.x - hx; const low = Math.min(floor, Math.max(hy, p.y) + 40)
  const far = Math.abs(dx); const end = [p.x - p.side * 27, p.y]
  if (far < 230) return [[hx + dx * .2, mix(hy, low, .8)], [hx + dx * .46, mix(low, p.y, .5)], [p.x - p.side * 46, p.y], end]
  return [[hx + dx * .16, mix(hy, low, .8)], [hx + dx * .42, mix(low, p.y, .3)], [hx + dx * .66, mix(low, p.y, .86)], [p.x - p.side * 62, p.y], end]
}

/**
 * @param canvas covers the view it belongs to
 * @param state () => { mood, speed (0..1), levels: Uint8Array | null, dim }
 */
export function chamber (canvas, { motion = true, state = () => ({}), small = false } = {}) {
  const g = canvas.getContext('2d'); const base = document.createElement('canvas'); const b = base.getContext('2d'); const view = canvas.parentElement
  let raf = 0; let last = 0; let W = 0; let H = 0; let o = null; let plugs = []; let looked = 0; let t = 2
  const measure = () => {
    const c = canvas.getBoundingClientRect(); const dpr = Math.min(2, devicePixelRatio)
    const st = small ? c : view.querySelector('[data-stage]')?.getBoundingClientRect()
    if (!c.width || !st?.width) { o = null; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); return }
    const x = st.left - c.left; const y = st.top - c.top
    let next
    if (small) { const s = Math.min(st.width * .25, st.height * .27); next = { cx: x + st.width / 2, s, gy: y + s * 1.45, r: s * .95, bot: y + s * 3.2 } } else {
      const r = Math.min(st.width * .305, st.height * .36); const top = y + r * .36; const bot = y + st.height - r * .38; const s = Math.min(r * .62, (bot - top) * .285)
      next = { cx: x + st.width / 2, r, top, bot, s, gy: top + (bot - top) * .43 }
    }
    if (W === c.width && H === c.height && o && Object.keys(next).every(k => Math.abs(next[k] - o[k]) < .5) && canvas.width === Math.round(W * dpr)) return
    o = next; W = c.width; H = c.height
    base.width = canvas.width = Math.round(W * dpr); base.height = canvas.height = Math.round(H * dpr); b.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (small) disc(b, o.cx, o.bot, o.r); else beam(b, o)
  }
  const findPlugs = () => {
    if (small || !o) return
    const c = canvas.getBoundingClientRect(); plugs = []
    for (const el of view.querySelectorAll('[data-plug]')) {
      const r = el.getBoundingClientRect(); const clip = el.closest('.scroll')?.getBoundingClientRect()
      const side = r.left + r.width / 2 - c.left > o.cx ? 1 : -1; const y = r.top - c.top + Math.min(r.height / 2, 130)
      if (!r.width || (clip && (y + c.top < clip.top + 8 || y + c.top > clip.bottom - 8))) continue
      plugs.push({ x: (side > 0 ? r.left : r.right) - c.left, y, side, off: el.dataset.plug === 'off', speed: Number(el.dataset.speed) || 0, busy: el.dataset.plug === 'busy' })
      if (plugs.length > 5) break
    }
    // One loose plug says it; five would be a mess.
    const off = plugs.find(p => p.off); plugs = plugs.filter(p => !p.off || p === off)
  }
  const draw = () => {
    if (!o) return
    const s = state(); const dpr = canvas.width / W
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.globalAlpha = s.mood === 'sleep' ? .55 : 1; g.drawImage(base, 0, 0); g.globalAlpha = 1; g.scale(dpr, dpr)
    if (!small) live(g, o, t)
    if (s.mood === 'listen' && !small) ring(g, o.cx, o.gy + o.s * .22, o.s * 1.72, s.levels)
    const side = plugs[0]?.side || 1
    const hem = ghost(g, { x: o.cx, y: o.gy, s: o.s, mood: s.mood, dim: s.mood === 'sleep' ? .5 : 1, side, yaw: plugs.length ? side * .12 : 0 }, t)
    for (const p of plugs) wire(g, hem, { pts: route(hem, p, o.bot), off: p.off || s.mood === 'sleep', angle: p.off ? undefined : p.side > 0 ? 0 : Math.PI, k: Math.min(1.1, .55 + o.s / 220), pulses: p.busy ? 7 : s.mood === 'listen' ? 4 : 0, speed: .1 + .3 * p.speed }, t)
  }
  const tick = now => {
    raf = requestAnimationFrame(tick)
    // Half rate in the background keeps it cheap while something downloads.
    if (document.hidden || now - last < (document.hasFocus() ? 32 : 66)) return
    t += Math.min(.1, (now - last) / 1000); last = now
    if (now - looked > 140) { looked = now; measure(); findPlugs() }
    draw()
  }
  const once = () => { measure(); findPlugs(); draw() }
  const ro = new ResizeObserver(once); ro.observe(canvas); once()
  let timer
  if (motion) raf = requestAnimationFrame(tick); else timer = setInterval(once, 1000)
  return () => { cancelAnimationFrame(raf); clearInterval(timer); ro.disconnect() }
}
