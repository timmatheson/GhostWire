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
el.onplaying = () => { failures = 0 }
el.onended = () => next(true)
el.onerror = () => {
  if (!track.value) return
  toast(`Can't play ${track.value.title}`, 'error')
  // Skip a bad file, but don't spin forever through a list of them.
  if (++failures < 3 && queue.value.length > 1) next(true)
}

/** @param list [{ ref, title, artist, album }] */
export function playList (list, i = 0) {
  wire()
  queue.value = list
  sfx('tapeIn')
  start(i)
}
function start (i) {
  wire()
  index.value = i
  position.value = 0
  const t = track.value
  if (!t) return
  el.src = '/media/' + t.ref
  audioContext().resume()
  el.play().catch(() => {})
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || '', album: t.album || '' })
}
export function toggle () {
  if (!track.value) return
  if (el.paused) { sfx('tapeIn'); audioContext().resume(); el.play().catch(() => {}) } else { el.pause(); sfx('tapeStop') }
}
export function next (auto) {
  const n = queue.value.length
  if (!n) return
  if (auto !== true) sfx('tapeIn')
  if (shuffle.value && n > 1) { let r; do r = Math.floor(Math.random() * n); while (r === index.value); return start(r) }
  if (index.value + 1 < n) return start(index.value + 1)
  if (repeat.value || auto !== true) return start(0)
  el.pause()
}
export function prev () {
  if (!track.value) return
  sfx('tapeIn')
  if (el.currentTime > 3 || index.value === 0) el.currentTime = 0
  else start(index.value - 1)
}
export function seek (s) { if (duration.value) { el.currentTime = Math.max(0, Math.min(duration.value - 0.1, s)); position.value = el.currentTime } }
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
