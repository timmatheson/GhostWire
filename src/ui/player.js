import { signal, computed } from '@preact/signals'
import { audioContext, musicBus, setMusicVolume, sfx } from './audio.js'
import { config, call, toast } from './state.js'

export const queue = signal([])
export const index = signal(-1)
export const playing = signal(false)
export const position = signal(0)
export const duration = signal(0)
export const volume = signal(0.8)
export const shuffle = signal(false)
export const repeat = signal(false)
export const track = computed(() => queue.value[index.value] || null)
export const beat = signal(0) // ticks when playback starts, stops or jumps
export const following = signal(null) // the listening party in charge of the deck
export const takeover = { fn: null }
let held = false; let jumped = 0; let coming = -1

const el = new Audio()
el.preload = 'auto'
let wired = false; let failures = 0
function wire () {
  if (wired) return
  wired = true
  audioContext().createMediaElementSource(el).connect(musicBus())
  setMusicVolume(volume.value)
}
el.ontimeupdate = () => { position.value = el.currentTime }
el.ondurationchange = () => { duration.value = Number.isFinite(el.duration) ? el.duration : 0 }
el.onplay = () => { playing.value = true }
el.onpause = () => { playing.value = false }
el.onplaying = () => { failures = 0; beat.value++ }
el.onseeked = () => { beat.value++ }
el.onended = () => { if (!following.value) next(true) }
el.onerror = () => {
  if (!track.value) return
  toast(`Can't play ${track.value.title}`, 'error')
  // Skip a bad file, but don't spin forever through a list of them.
  if (++failures < 3 && queue.value.length > 1) next(true)
}

/** @param list [{ ref, title, artist, album }] */
export function playList (list, i = 0) {
  if (following.value) takeover.fn?.()
  wire()
  coming = -1
  queue.value = list
  sfx('tapeIn')
  start(i)
}
function start (i) {
  wire()
  index.value = i
  coming = -1
  if (!track.value) return
  load(track.value)
  audioContext().resume()
  el.play().catch(() => {})
}
function load (t) {
  position.value = 0
  el.playbackRate = 1
  el.src = '/media/' + t.ref
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || '', album: t.album || '' })
}
export function toggle () {
  if (!track.value) return
  if (following.value) held = !el.paused // pausing a party only pauses you; play catches up
  if (el.paused) { sfx('tapeIn'); audioContext().resume(); el.play().catch(() => {}) } else { el.pause(); sfx('tapeStop') }
}
export function next (auto) {
  const n = queue.value.length
  if (!n || following.value) return
  if (auto !== true) sfx('tapeIn')
  if (shuffle.value && n > 1) return start(shuffled())
  if (index.value + 1 < n) return start(index.value + 1)
  if (repeat.value || auto !== true) return start(0)
  el.pause()
}
/** Picked ahead of time, so a listening party can fetch the next song early. */
function shuffled () {
  const n = queue.value.length
  if (coming < 0 || coming >= n || coming === index.value) do coming = Math.floor(Math.random() * n); while (coming === index.value)
  return coming
}
export function comingUp () {
  const n = queue.value.length
  if (n < 2) return null
  return queue.value[shuffle.value ? shuffled() : index.value + 1 < n ? index.value + 1 : repeat.value ? 0 : -1] || null
}
export function prev () {
  if (!track.value || following.value) return
  sfx('tapeIn')
  if (el.currentTime > 3 || index.value === 0) el.currentTime = 0
  else start(index.value - 1)
}
export function seek (s) { if (duration.value && !following.value) { el.currentTime = Math.max(0, Math.min(duration.value - 0.1, s)); position.value = el.currentTime } }

// ---- listening parties: the host's deck drives ours ------------------------------

/** Where the sound leaving the speakers is; Bluetooth can trail the file by a fifth of a second. */
export const heard = () => Math.max(0, el.currentTime - (wired && !el.paused ? audioContext().outputLatency || 0 : 0))
export function cue (t) {
  if (track.value?.ref === t.ref) return
  wire()
  sfx('tapeIn')
  held = false; jumped = 0
  queue.value = [t]
  index.value = 0
  load(t)
}
/** Nudge playback toward `at`. Small gaps close by running a touch fast or slow; big ones jump. */
export function steer (at, run) {
  if (!track.value || el.readyState < 1 || el.seeking) return
  if (!run || held || at < 0 || (duration.value && at >= duration.value)) { if (!el.paused) el.pause(); if (!run && !held && Math.abs(el.currentTime - at) > 0.3 && at >= 0 && at < duration.value) el.currentTime = at; return }
  if (el.paused) { el.currentTime = at; audioContext().resume(); el.play().catch(() => {}); return }
  const off = heard() - at
  if (Math.abs(off) > 0.25 && performance.now() - jumped > 2000) { jumped = performance.now(); el.playbackRate = 1; el.currentTime = Math.max(0, el.currentTime - off); return }
  el.playbackRate = Math.abs(off) < 0.012 ? 1 : 1 - Math.max(-0.04, Math.min(0.04, off * 0.5))
}
export function eject () {
  if (!track.value) return
  el.pause()
  held = false
  queue.value = []
  index.value = -1
  el.playbackRate = 1
  el.removeAttribute('src')
  el.load() // drops the pause event that would have told us, so say it here
  playing.value = false; position.value = 0; duration.value = 0
}

let saver
export function setVolume (v) {
  volume.value = Math.max(0, Math.min(1, v))
  if (wired) setMusicVolume(volume.value)
  clearTimeout(saver)
  saver = setTimeout(() => call('set', { player: { volume: volume.value } }), 500)
}
export function restore () { if (Number.isFinite(config.value.player?.volume)) volume.value = config.value.player.volume }
export const asTrack = f => ({ ref: 'f/' + f.root, root: f.root, title: f.meta?.title || f.name.replace(/\.[^.]+$/, ''), artist: f.meta?.artist, album: f.meta?.album })

if ('mediaSession' in navigator) {
  const m = navigator.mediaSession
  m.setActionHandler('play', toggle); m.setActionHandler('pause', toggle)
  m.setActionHandler('nexttrack', () => next()); m.setActionHandler('previoustrack', prev)
}
