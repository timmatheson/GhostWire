import { signal } from '@preact/signals'
import { useState } from 'preact/hooks'
import { shelf, modal, addToPlaylist, toast } from './state.js'
import { Modal, openMenu, submenu } from './parts.jsx'

export const openList = signal(null) // id of the playlist on show

const choices = roots => [...shelf.value.playlists.map(p => [p.name, () => addToPlaylist(p, roots)]), ['New playlist…', () => { modal.value = { playlist: { roots } } }]]
/** From a menu that is already open, or from a button. */
export const pickPlaylist = roots => submenu(choices(roots))
export const playlistMenu = (e, roots) => openMenu(e, choices(roots))

/** Makes a playlist, or renames the one with this id. */
export function PlaylistModal ({ id, name = '', roots = [] }) {
  const [v, set] = useState(name); const [err, setErr] = useState('')
  const save = async e => {
    e.preventDefault()
    try {
      if (id) await window.gw.call('renamePlaylist', { id, name: v })
      else { openList.value = await window.gw.call('newPlaylist', { name: v, roots }); if (roots.length) toast(`Added to ${v.trim()}`) }
      modal.value = null
    } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title={id ? 'Rename playlist' : 'New playlist'}><form onSubmit={save}>
      <label class="field big"><span>Name</span><input autofocus maxLength={60} value={v} placeholder="Night drive" onInput={e => set(e.currentTarget.value)} /></label>
      {err && <p class="err" role="alert">{err}</p>}
      <div class="acts"><button class="btn hot" type="submit" disabled={!v.trim()}><span>{id ? 'Rename' : 'Create'}</span></button></div>
    </form></Modal>
  )
}
