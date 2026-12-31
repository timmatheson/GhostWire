// Every sound is synthesized here; there are no samples. One context feeds the
// interface sounds, the tape deck and the analyser behind the spectrum display.
let ctx, ui, music, echo, noiseBuf
export let analyser = null
let enabled = true; let uiLevel = 2

export function audioContext () {
  if (ctx) return ctx
  ctx = new AudioContext({ latencyHint: 'interactive' })
  wire(ctx)
  analyser = ctx.createAnalyser()
  analyser.fftSize = 2048
  analyser.smoothingTimeConstant = 0.78
  music = ctx.createGain()
  music.connect(analyser)
  music.connect(ctx.destination)
  return ctx
}

function wire (c) {
  ui = c.createGain()
  ui.gain.value = uiLevel
  const comp = c.createDynamicsCompressor()
  comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.002
  ui.connect(comp).connect(c.destination)
  echo = c.createDelay(1)
  echo.delayTime.value = 0.17
  const fb = c.createGain(); fb.gain.value = 0.34
  const damp = c.createBiquadFilter(); damp.type = 'lowpass'; damp.frequency.value = 2600
  echo.connect(damp).connect(fb).connect(echo)
  damp.connect(ui)
  noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate)
  const d = noiseBuf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
}

export const musicBus = () => { audioContext(); return music }
export const setMusicVolume = v => { musicBus().gain.setTargetAtTime(v * v, ctx.currentTime, 0.02) }
export function setSound (on, level) {
  enabled = on; uiLevel = level * level * 8
  if (ctx) ui.gain.value = uiLevel
}

function tone (f, dur, { type = 'square', gain = 0.12, at = 0, to, attack = 0.002, wet = 0, cut, bus } = {}) {
  const c = ctx; const t = c.currentTime + at
  const o = c.createOscillator(); const g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(f, t)
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.005))
  let n = o
  if (cut) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cut; n = n.connect(fl) }
  n.connect(g)
  g.connect(bus || ui)
  if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(echo) }
  o.start(t); o.stop(t + dur + 0.05)
}
function noise (dur, { freq = 2000, q = 1, type = 'bandpass', gain = 0.2, at = 0, to, bus } = {}) {
  const c = ctx; const t = c.currentTime + at
  const s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true
  const f = c.createBiquadFilter(); f.type = type; f.Q.value = q
  f.frequency.setValueAtTime(freq, t)
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur)
  const g = c.createGain()
  g.gain.setValueAtTime(gain, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  s.connect(f).connect(g).connect(bus || ui)
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02)
}

const SOUNDS = {
  // Mechanical switch: click on the way down, softer clack coming back up.
  key () { noise(0.014, { freq: 3400, q: 1.4, gain: 1 }); tone(210, 0.05, { type: 'sine', to: 85, gain: 0.64 }); noise(0.012, { freq: 2100, q: 2, gain: 0.32, at: 0.055 }) },
  tap () { noise(0.009, { freq: 4600, q: 2, gain: 0.78 }); tone(320, 0.022, { type: 'sine', to: 160, gain: 0.3 }) },
  // One notch of the volume knob.
  notch () { noise(0.006, { freq: 3600 + Math.random() * 1800, q: 3, gain: 0.91 }) },
  on () { tone(620, 0.05, { gain: 0.1 }); tone(930, 0.07, { gain: 0.1, at: 0.05 }) },
  off () { tone(620, 0.05, { gain: 0.1 }); tone(410, 0.07, { gain: 0.1, at: 0.05 }) },
  search () { tone(880, 0.5, { type: 'sine', to: 860, gain: 0.16, wet: 0.7 }); noise(0.5, { freq: 700, to: 5200, q: 5, gain: 0.05 }) },
  hit () { tone(1500 + Math.random() * 700, 0.03, { type: 'triangle', gain: 0.245 }) },
  grab () { tone(330, 0.06, { gain: 0.078, cut: 2400 }); tone(495, 0.06, { gain: 0.078, at: 0.06, cut: 2400 }); tone(660, 0.12, { gain: 0.078, at: 0.12, wet: 0.4, cut: 2400 }) },
  done () { [440, 554, 659, 880, 1109, 1319].forEach((f, i) => tone(f, i === 5 ? 0.4 : 0.075, { gain: 0.07, at: i * 0.062, wet: 0.5, cut: 5000 })) },
  peer () { tone(523, 0.09, { type: 'triangle', gain: 0.108, wet: 0.5 }); tone(784, 0.14, { type: 'triangle', gain: 0.096, at: 0.08, wet: 0.5 }) },
  message () { tone(988, 0.05, { type: 'triangle', gain: 0.13 }); tone(1319, 0.1, { type: 'triangle', gain: 0.12, at: 0.055, wet: 0.3 }) },
  error () { tone(150, 0.13, { type: 'sawtooth', gain: 0.13, cut: 900 }); tone(112, 0.22, { type: 'sawtooth', gain: 0.13, at: 0.13, cut: 900 }) },
  tapeIn () { noise(0.03, { freq: 900, q: 1, gain: 0.48 }); tone(120, 0.08, { type: 'sine', to: 55, gain: 0.36 }); noise(0.05, { freq: 1700, q: 1, gain: 0.28, at: 0.11 }); tone(90, 0.1, { type: 'sine', to: 45, gain: 0.28, at: 0.11 }) },
  // Turning a radio dial until the station comes in.
  tune () { noise(0.34, { freq: 900, to: 4200, q: 6, gain: 0.3 }); tone(420, 0.3, { type: 'sine', to: 880, gain: 0.08, wet: 0.4 }); tone(659, 0.09, { type: 'triangle', gain: 0.1, at: 0.32, wet: 0.5 }); tone(988, 0.2, { type: 'triangle', gain: 0.1, at: 0.4, wet: 0.5 }) },
  tapeStop () { noise(0.03, { freq: 1200, q: 1, gain: 0.81 }); tone(140, 0.07, { type: 'sine', to: 60, gain: 0.72 }) },
  skin () { noise(0.3, { freq: 400, to: 4000, q: 3, gain: 0.12 }); [392, 523, 784].forEach((f, i) => tone(f, 0.3, { type: 'triangle', gain: 0.07, at: i * 0.05, wet: 0.5 })) },
  boot () {
    SOUNDS.tapeStop()
    tone(38, 1.5, { type: 'sawtooth', to: 92, gain: 0.15, attack: 0.5, cut: 320 })
    noise(1.5, { freq: 260, to: 1500, q: 2, gain: 0.05, at: 0.1 })
    tone(1000, 0.09, { gain: 0.06, at: 0.32 })
    // A nod to the handshake: two carriers finding each other.
    for (let i = 0; i < 15; i++) tone(i % 2 ? 1200 : 2200, 0.036, { type: 'sine', gain: 0.04, at: 0.62 + i * 0.036 })
    noise(0.32, { freq: 1800, q: 0.8, gain: 0.045, at: 1.17 })
    ;[110, 220, 277.2, 329.6, 440].forEach((f, i) => tone(f, 1.5, { type: 'sawtooth', gain: 0.055, at: 1.5, attack: 0.03, wet: 0.35, cut: 900 + i * 340 }))
    tone(1760, 0.6, { type: 'sine', gain: 0.06, at: 1.52, wet: 0.8 })
  }
}
const last = {}
export function sfx (name) {
  if (!enabled) return
  audioContext()
  if (ctx.state === 'suspended') ctx.resume()
  const now = performance.now()
  if (now - (last[name] || -1e9) < (name === 'hit' ? 45 : 25)) return
  last[name] = now
  SOUNDS[name]?.()
}

/** Render a sound offline and report its level, so tests can check what ears would. */
export async function measure (name, secs = 3.5) {
  const keep = [ctx, ui, echo, noiseBuf]
  const off = new OfflineAudioContext(1, 44100 * secs, 44100)
  ctx = off; wire(off); ui.gain.value = 2 // what the default volume maps to
  SOUNDS[name]()
  const p = off.startRendering()
  ;[ctx, ui, echo, noiseBuf] = keep
  const d = (await p).getChannelData(0)
  let peak = 0; let end = 0
  for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; if (a > 0.002) end = i }
  return { name, peak: +peak.toFixed(3), secs: +(end / 44100).toFixed(2) }
}
export const soundNames = Object.keys(SOUNDS)

// ---- cracktro tune: a four-channel tracker loop written for Ghostwire ----------------------
const NOTE = n => 440 * 2 ** ((n - 69) / 12)
const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59], [57, 60, 64], [50, 53, 57], [53, 57, 60], [52, 56, 59]]
const LEAD = [76, 0, 0, 74, 76, 0, 79, 0, 81, 0, 79, 0, 76, 0, 74, 72, 74, 0, 0, 72, 74, 0, 76, 0, 71, 0, 68, 0, 71, 0, 74, 0, 76, 0, 0, 74, 76, 0, 81, 0, 84, 0, 83, 0, 81, 0, 79, 77, 76, 0, 77, 0, 76, 0, 74, 0, 71, 0, 0, 0, 68, 71, 74, 76]
export function chiptune () {
  audioContext(); ctx.resume()
  const bus = ctx.createGain(); bus.gain.value = 0.55
  bus.connect(analyser); bus.connect(ctx.destination)
  let step = 0; let next = ctx.currentTime + 0.05
  const len = 60 / 138 / 4
  const timer = setInterval(() => {
    while (next < ctx.currentTime + 0.15) {
      const at = Math.max(0, next - ctx.currentTime); const bar = (step >> 4) % 8; const s = step % 16; const ch = CHORDS[bar]
      tone(NOTE(ch[step % 3] + 12), len * 1.1, { gain: 0.05, at, bus })
      if (s % 4 !== 1) tone(NOTE(ch[0] - 24 + (s % 8 === 6 ? 12 : 0)), len * 1.7, { type: 'triangle', gain: 0.3, at, bus })
      const l = step >= 128 ? LEAD[(step >> 1) % 64] : 0
      if (l && step % 2 === 0) { tone(NOTE(l), len * 3.4, { gain: 0.075, at, bus }); tone(NOTE(l) * 1.006, len * 3.4, { gain: 0.04, at, bus }) }
      if (s % 8 === 0) tone(150, 0.13, { type: 'sine', to: 42, gain: 0.6, at, bus })
      if (s % 8 === 4) noise(0.12, { freq: 1900, q: 0.7, gain: 0.28, at, bus })
      if (s % 2 === 0) noise(0.025, { freq: 8000, type: 'highpass', gain: 0.09, at, bus })
      step = step === 383 ? 128 : step + 1
      next += len
    }
  }, 40)
  return () => { clearInterval(timer); bus.gain.setTargetAtTime(0, ctx.currentTime, 0.08); setTimeout(() => bus.disconnect(), 600) }
}
