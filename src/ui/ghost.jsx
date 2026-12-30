import { useEffect, useRef } from 'preact/hooks'
import { computed } from '@preact/signals'
import { config, online, busy } from './state.js'
import { playing } from './player.js'
import { analyser } from './audio.js'
import { chamber } from './holo.js'
import { ghostScene } from './scene.js'

export const holo = computed(() => config.value.skin === 'holo')
/** What he's up to, from what the app is really doing. */
export const mood = computed(() => !online.value ? 'sleep' : busy.value ? 'haul' : playing.value ? 'listen' : 'idle')

export function Chamber ({ mood: m, small, label }) {
  const ref = useRef(); const now = useRef(m); now.current = m
  const { motion } = config.value
  useEffect(() => {
    let levels
    return chamber(ref.current, {
      motion, small,
      state: () => {
        if (now.current === 'listen' && analyser) { levels ||= new Uint8Array(analyser.frequencyBinCount); analyser.getByteFrequencyData(levels) }
        return { mood: now.current, levels: playing.value ? levels : null }
      }
    })
  }, [motion, small])
  return <canvas ref={ref} class={small ? 'holo-small' : 'holo'} aria-hidden={label ? undefined : 'true'} role={label && 'img'} aria-label={label} />
}

function Classic () {
  const ref = useRef(); const { skin, motion } = config.value
  useEffect(() => ghostScene(ref.current, { motion }), [skin, motion])
  return <canvas ref={ref} aria-hidden="true" />
}
/** The mascot for a whole view, drawn the way the current skin draws him. */
export const Ghost = ({ mood: m = 'idle' }) => holo.value ? <><Chamber mood={m} /><div class="stage" data-stage /></> : <Classic />
