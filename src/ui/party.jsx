import { computed, effect, untracked } from '@preact/signals'
import { useEffect, useState } from 'preact/hooks'
import { party, view, channel, call, toast, openChannel, me, peers, config, download, myRoots, go } from './state.js'
import { stalled, track, playing, shuffle, repeat, queue, index, beat, following, takeover, heard, comingUp, cue, steer, eject } from './player.js'
import { sfx } from './audio.js'
import { count, clock, titleOf } from './format.js'
import { Button } from './parts.jsx'
import { Icon, Sigil } from './icons.jsx'
import { Cassette } from './deck.jsx'

export const hosting = computed(() => party.value.list.find(p => p.mine) || null)
const hostId = computed(() => hosting.value?.id)
export const tunedTo = computed(() => party.value.list.find(p => p.id === party.value.tuned?.id) || null)
/** The room the deck is about: the one we're in a party with, or else the one open in chat. */
const roomOpen = computed(() => view.value === 'chat' && channel.value.startsWith('#') ? channel.value : null)
export const partiesIn = room => party.value.list.filter(p => p.room === room)
/** A party in the open room that we haven't joined; the deck shows its tape. */
export const offered = computed(() => hosting.value || tunedTo.value || !roomOpen.value ? null : partiesIn(roomOpen.value)[0] || null)

export const spot = p => { const s = p.pos + (p.playing ? (Date.now() - p.got) / 1000 : 0); return p.song?.meta?.secs ? Math.min(s, p.song.meta.secs) : s }
export const tapeOf = p => p?.song && { ref: p.song.root, kind: p.song.kind, secs: p.song.meta?.secs, title: titleOf(p.song), artist: p.song.meta?.artist, album: p.song.meta?.album }

export const startParty = room => { sfx('tune'); return call('partyHost', room) }
export const endParty = () => { sfx('tapeStop'); return call('partyEnd') }
let left = null // the party we just walked out of, in case older news of it is still on its way
export const tuneIn = p => { left = null; sfx('tune'); return call('tuneIn', p.id) }
export function tuneOut (quiet) {
  left = party.value.tuned?.id || null
  following.value = null // first, so follow() doesn't take this for the host leaving
  party.value = { ...party.value, tuned: null }
  if (quiet !== true) { sfx('tapeStop'); eject() }
  return call('tuneOut')
}
// Playing something of your own is a way of leaving.
takeover.fn = () => { const p = tunedTo.value; tuneOut(true); if (p) toast(`You left ${p.handle}’s party`) }

// ---- host: repeat what the deck is doing ----------------------------------------

let casting
const cast = () => {
  if (!hosting.value) return
  window.gw.call('partyCast', { root: track.value?.root, next: comingUp()?.root, playing: playing.value, pos: heard(), at: Date.now() }).catch(() => {})
}
effect(() => {
  if (!hostId.value) return
  // Everything a listener would notice.
  track.value; playing.value; beat.value; shuffle.value; repeat.value; queue.value; index.value // eslint-disable-line no-unused-expressions
  clearTimeout(casting)
  casting = setTimeout(cast, 80)
})
setInterval(cast, 4000)

// ---- listener: keep the deck on the host's moment --------------------------------

function follow () {
  const t = party.value.tuned; const p = tunedTo.value
  if (!t || !p || t.id === left) {
    if (following.value) { following.value = null; eject(); toast('That party is over') }
    return
  }
  following.value = p.id
  if (!p.song || !t.ref) return eject()
  if (t.offset === null) return
  cue({ ...tapeOf(p), ref: t.ref, root: p.song.root })
  steer(p.pos + (p.playing ? (Date.now() + t.offset - p.at) / 1000 : 0), p.playing)
}
effect(() => { party.value; untracked(follow) }) // eslint-disable-line no-unused-expressions
setInterval(() => { if (following.value) follow() }, 500)

// ---- interface ---------------------------------------------------------------------

function useTick (on) {
  const [, set] = useState(0)
  useEffect(() => { if (!on) return; const t = setInterval(() => set(n => n + 1), 500); return () => clearInterval(t) }, [on])
}
const status = p => {
  const t = party.value.tuned
  if (p.mine) return p.hidden ? 'You don’t share this file, so only you can play it' : p.song ? p.song.kind === 'video' ? 'Everyone tuned in is watching with you' : 'Everyone tuned in hears your deck' : 'Play a song or a video from your library'
  if (t?.id !== p.id) return p.song ? `${p.handle} is ${p.playing ? 'playing' : 'paused'}` : `${p.handle} is picking a tape`
  if (t.lost) return `Can’t reach ${p.handle}, still trying`
  if (!p.song) return `${p.handle} is picking a tape`
  if (!t.ref) return `Getting the tape, ${Math.round(t.progress * 100)}%`
  return t.offset === null ? 'Matching clocks' : p.playing && stalled.value ? 'Waiting for more of the video' : p.playing ? `In sync with ${p.handle}` : `${p.handle} paused the tape`
}
const Act = ({ p }) => p.mine
  ? <Button quiet onClick={endParty}>End party</Button>
  : party.value.tuned?.id === p.id ? <Button quiet onClick={tuneOut}>Tune out</Button> : <Button quiet kind="hot" icon="phones" onClick={() => tuneIn(p)}>Tune in</Button>

/** The party controls on the deck. They follow the room that is open, and stay put once you're in a party. */
export function DeckParty () {
  const room = roomOpen.value; const p = hosting.value || tunedTo.value || offered.value
  if (!p) return room ? <div class="air"><Button quiet icon="phones" title={`Everyone in ${room} hears or watches what you play`} onClick={() => startParty(room)}>Start a listening party</Button></div> : null
  const live = p.mine || party.value.tuned?.id === p.id
  return (
    <div class={'air' + (live && p.playing ? ' live' : '')}>
      <button type="button" class="air-tag" title={`Open ${p.room}`} onClick={() => { sfx('tap'); openChannel(p.room) }}><i /><b>{p.mine ? 'On air' : live ? 'Tuned in' : 'Party'}</b><span>{p.room}, {count(p.ears.length, 'listener')}</span></button>
      <Act p={p} />
    </div>
  )
}

/** The same party, as the room sees it. */
export function PartyStrip ({ room }) {
  const list = partiesIn(room)
  useTick(list.some(p => p.playing))
  if (!list.length) return null
  const names = new Map([[me.value, config.value.handle], ...peers.value.map(p => [p.id, p.handle])])
  return (
    <div class="parties">{list.map(p => {
      const tape = tapeOf(p); const secs = p.song?.meta?.secs; const at = spot(p)
      return (
        <article key={p.id} class="party" aria-label={`${p.handle}’s listening party`}>
          <Cassette t={tape} at={secs ? at / secs : 0} spin={p.playing && !!tape} />
          <div class="party-main">
            <h3>{tape ? tape.title : `${p.handle}’s listening party`}</h3>
            <p>{status(p)}</p>
            <div class="ears"><Sigil id={p.host} size={18} />{p.ears.slice(0, 12).map(e => <span key={e} title={names.get(e) || e.slice(0, 8)}><Sigil id={e} size={18} /></span>)}<span class="dim">{p.ears.length ? count(p.ears.length, 'listener') : 'No listeners yet'}</span>{tape && <time>{clock(at)}{secs ? ` / ${clock(secs)}` : ''}</time>}</div>
          </div>
          <div class="party-act">{p.song && !p.mine && !myRoots.value.has(p.song.root) && <Button icon="down" aria-label="Keep this file" title="Keep this file" quiet onClick={() => download({ ...p.song, owner: p.host })} />}{p.mine && !p.song && <Button icon="library" quiet onClick={() => go('library')}>Pick a tape</Button>}<Act p={p} /></div>
        </article>
      )
    })}</div>
  )
}
