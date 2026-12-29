import * as THREE from 'three'

const css = name => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#9fe8ff')
const TAU = Math.PI * 2

/** Shared renderer shell: sizing, pause when hidden, cleanup. */
function stage (canvas, { motion }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100)
  let raf = 0; let last = 0; let update = () => {}; let time = 0
  const resize = () => {
    const w = canvas.clientWidth || 1; const h = canvas.clientHeight || 1
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    if (!motion) draw(0)
  }
  const draw = dt => { time += dt; update(time, dt); renderer.render(scene, camera) }
  const loop = now => {
    raf = requestAnimationFrame(loop)
    if (document.hidden || now - last < 30) return // ~30fps suits the look and saves battery
    const dt = Math.min(0.1, (now - last) / 1000); last = now
    draw(dt)
  }
  const ro = new ResizeObserver(resize)
  return {
    scene, camera, renderer,
    run (fn) { update = fn; ro.observe(canvas); resize(); if (motion) raf = requestAnimationFrame(loop); else { time = 1.2; draw(0) } },
    poke () { if (!motion) draw(0) },
    stop () {
      cancelAnimationFrame(raf); ro.disconnect()
      scene.traverse(o => { o.geometry?.dispose(); [].concat(o.material || []).forEach(m => m.dispose()) })
      renderer.dispose()
    }
  }
}

const COLS = 40; const ROWS = 22
/** The wire ghost: a dome over a flared, rippling sheet, drawn as a hidden-line mesh. */
function makeGhost (color, back, eye) {
  const n = COLS * ROWS + COLS
  const pos = new Float32Array(n * 3)
  const lines = []; const tris = []
  for (let r = 0; r <= ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c; const j = r * COLS + (c + 1) % COLS
      if (r > 0 && r % 2 === 0) lines.push(i, j)
      if (r < ROWS) {
        if (c % 2 === 0) lines.push(i, i + COLS)
        tris.push(i, i + COLS, j, j, i + COLS, j + COLS)
      }
    }
  }
  const attr = new THREE.BufferAttribute(pos, 3)
  const g1 = new THREE.BufferGeometry(); g1.setAttribute('position', attr); g1.setIndex(lines)
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', attr); g2.setIndex(tris)
  const group = new THREE.Group()
  const skin = new THREE.Mesh(g2, new THREE.MeshBasicMaterial({ color: back, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3, transparent: true, opacity: 0.86 }))
  const wire = new THREE.LineSegments(g1, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1 }))
  skin.frustumCulled = wire.frustumCulled = false
  group.add(skin, wire)
  const eyes = [-1, 1].map(s => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.17, 4, 12), new THREE.MeshBasicMaterial({ color: eye }))
    m.position.set(s * 0.32, 0.62, 1.03); m.scale.z = 0.3
    group.add(m)
    return m
  })
  const shape = t => {
    for (let r = 0; r <= ROWS; r++) {
      const v = r / ROWS
      for (let c = 0; c < COLS; c++) {
        const a = c / COLS * TAU
        let y; let rad
        if (v < 0.42) { const k = v / 0.42 * Math.PI / 2; y = 0.55 + Math.cos(k); rad = Math.sin(k) } else {
          const k = (v - 0.42) / 0.58
          y = 0.55 - k * 1.75
          rad = 1 + k * k * 0.2 + Math.sin(a * 6 + t * 1.6) * 0.1 * k * k + Math.sin(a * 2 - t * 1.1 + k * 3) * 0.05 * k
          y += Math.cos(a * 6 + t * 1.6) * 0.17 * k ** 3
        }
        const sway = Math.sin(t * 0.9 + v * 2.2) * 0.1 * v * v
        const i = (r * COLS + c) * 3
        pos[i] = Math.sin(a) * rad + sway; pos[i + 1] = y; pos[i + 2] = Math.cos(a) * rad
      }
    }
    attr.needsUpdate = true
    const blink = (t % 4.6) < 0.12 ? 0.08 : 1
    for (const e of eyes) e.scale.y = blink
  }
  return { group, shape, wire, skin, eyes }
}

export function ghostScene (canvas, { motion = true } = {}) {
  const s = stage(canvas, { motion })
  const color = css('--p'); const eye = css('--hot')
  const ghost = makeGhost(color, css('--screen'), eye)
  s.scene.add(ghost.group)
  // The wire it hangs from: a cable that trails off-screen, with data running along it.
  const curve = new THREE.CatmullRomCurve3([[0.1, -1.1, 0], [0.5, -1.75, 0.3], [1.7, -1.6, 0.2], [2.6, -0.8, -0.6], [4.2, -1.1, -1.5], [7, -0.4, -2]].map(p => new THREE.Vector3(...p)))
  s.scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.028, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6 })))
  const packets = Array.from({ length: 7 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), new THREE.MeshBasicMaterial({ color: i % 3 ? color : eye }))
    s.scene.add(m)
    return m
  })
  const n = 130; const dust = new Float32Array(n * 3)
  for (let i = 0; i < n * 3; i += 3) { dust[i] = (Math.random() - 0.5) * 12; dust[i + 1] = (Math.random() - 0.5) * 6; dust[i + 2] = (Math.random() - 0.5) * 6 - 2 }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dust, 3))
  s.scene.add(new THREE.Points(dg, new THREE.PointsMaterial({ color, size: 0.032, transparent: true, opacity: 0.5 })))
  s.camera.position.set(0, 0.2, 6.2)
  const look = { x: 0, y: 0 }
  const move = e => { look.x = (e.clientX / innerWidth - 0.5) * 2; look.y = (e.clientY / innerHeight - 0.5) * 2 }
  addEventListener('pointermove', move)
  s.run((t, dt) => {
    ghost.shape(t)
    ghost.group.rotation.y += (look.x * 0.7 + Math.sin(t * 0.5) * 0.18 - ghost.group.rotation.y) * Math.min(1, dt * 3 || 1)
    ghost.group.rotation.x += (look.y * 0.22 - ghost.group.rotation.x) * Math.min(1, dt * 3 || 1)
    ghost.group.position.y = Math.sin(t * 1.1) * 0.09
    // A brief tear now and then, like a signal dropping.
    ghost.group.position.x = (t % 5.3) < 0.09 ? (Math.random() - 0.5) * 0.25 : 0
    packets.forEach((m, i) => { m.position.copy(curve.getPointAt(1 - (t * 0.11 + i / packets.length) % 1)); m.rotation.set(t * 2, t * 3 + i, 0) })
    for (let i = 1; i < n * 3; i += 3) { dust[i] += dt * 0.09; if (dust[i] > 3) dust[i] = -3 }
    dg.attributes.position.needsUpdate = true
  })
  return () => { removeEventListener('pointermove', move); s.stop() }
}

/** Live map: you in the middle, one node per connected person, packets where data really flows. */
export function netScene (canvas, labels, { motion = true, onPick } = {}) {
  const s = stage(canvas, { motion })
  const color = css('--p'); const hot = css('--hot'); const back = css('--screen')
  const world = new THREE.Group(); s.scene.add(world)
  const you = makeGhost(color, back, hot); you.group.scale.setScalar(0.42); world.add(you.group)
  for (const r of [2.1, 3.1]) {
    const pts = Array.from({ length: 97 }, (_, i) => new THREE.Vector3(Math.cos(i / 96 * TAU) * r, 0, Math.sin(i / 96 * TAU) * r))
    world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.28 })))
  }
  const sweep = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 72), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide }))
  sweep.rotation.x = -Math.PI / 2; world.add(sweep)
  const swarmGeo = new THREE.BufferGeometry(); const S = 160; const sp = new Float32Array(S * 3)
  for (let i = 0; i < S; i++) { const a = Math.random() * TAU; const r = 3.4 + Math.random() * 1.6; sp.set([Math.cos(a) * r, (Math.random() - 0.5) * 1.6, Math.sin(a) * r], i * 3) }
  swarmGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3)); swarmGeo.setDrawRange(0, 0)
  world.add(new THREE.Points(swarmGeo, new THREE.PointsMaterial({ color: hot, size: 0.055 })))
  const nodes = new Map()
  const v = new THREE.Vector3()
  s.camera.position.set(0, 2.5, 7.4); s.camera.lookAt(0, -0.1, 0)

  const add = p => {
    const h = i => parseInt(p.id.slice(i, i + 4), 16) / 65535
    const a = h(0) * TAU; const r = 1.9 + h(4) * 1.5
    const at = new THREE.Vector3(Math.cos(a) * r, (h(8) - 0.5) * 1.7, Math.sin(a) * r)
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.15), new THREE.MeshBasicMaterial({ color: back }))
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color })))
    mesh.position.copy(at)
    const mid = at.clone().multiplyScalar(0.5); mid.y -= 0.45
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -0.2, 0), mid, at)
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.45 }))
    const dots = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), new THREE.MeshBasicMaterial({ color: hot })); m.visible = false; world.add(m); return m })
    const label = document.createElement('button')
    label.className = 'netlabel'
    label.onclick = () => onPick?.(nodes.get(p.id)?.peer)
    labels.append(label)
    world.add(mesh, line)
    nodes.set(p.id, { mesh, line, dots, curve, label, peer: p, born: 0 })
  }
  const kill = (id, n) => {
    for (const o of [n.mesh, n.line, ...n.dots]) { world.remove(o); o.traverse(x => { x.geometry?.dispose(); x.material?.dispose() }) }
    n.label.remove(); nodes.delete(id)
  }
  s.run((t, dt) => {
    world.rotation.y = t * 0.07
    you.shape(t)
    you.group.rotation.y = -world.rotation.y + Math.sin(t * 0.6) * 0.3
    const k = (t * 0.32) % 1
    sweep.scale.setScalar(0.3 + k * 4.4); sweep.material.opacity = (1 - k) * 0.6
    for (const n of nodes.values()) {
      n.born = Math.min(1, n.born + (dt * 2 || 1))
      n.mesh.scale.setScalar(n.born); n.mesh.rotation.y = t
      const dir = n.peer.down > 500 ? -1 : n.peer.up > 500 ? 1 : 0
      n.dots.forEach((d, i) => { d.visible = !!dir; if (dir) { const f = (t * 0.8 + i / 3) % 1; d.position.copy(n.curve.getPoint(dir < 0 ? 1 - f : f)) } })
      n.line.material.opacity = dir ? 0.95 : 0.4
      n.mesh.getWorldPosition(v); const depth = v.z; v.project(s.camera)
      n.label.style.transform = `translate(${(v.x + 1) / 2 * canvas.clientWidth}px, ${(1 - v.y) / 2 * canvas.clientHeight + 12}px) translateX(-50%)`
      n.label.style.opacity = depth > -1.5 ? 1 : 0.45
    }
  })
  return {
    set (peers, swarm) {
      const ids = new Set(peers.map(p => p.id))
      for (const [id, n] of nodes) if (!ids.has(id)) kill(id, n)
      for (const p of peers.slice(0, 40)) {
        if (!nodes.has(p.id)) add(p)
        const n = nodes.get(p.id); n.peer = p
        if (n.label.textContent !== p.handle) n.label.textContent = p.handle
      }
      swarmGeo.setDrawRange(0, Math.min(S, swarm)); s.poke()
    },
    stop () { for (const [id, n] of [...nodes]) kill(id, n); s.stop() }
  }
}
