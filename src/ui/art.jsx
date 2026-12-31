import { useEffect, useState } from 'preact/hooks'
import { Icon } from './icons.jsx'

const SIZE = 96; const KEEP = 1500; const AT_ONCE = 4
const known = new Map() // root -> small picture as a data: address, or null if there is none
const waiting = []; let busy = 0

/** Shrunk here rather than in the main process, because covers come from strangers' files and this page is sandboxed. */
async function shrink (root) {
  const res = await fetch('/art/f/' + root)
  if (!res.ok) return null
  const pic = await createImageBitmap(await res.blob())
  const side = Math.min(pic.width, pic.height)
  const cv = document.createElement('canvas'); cv.width = cv.height = SIZE
  const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'
  g.drawImage(pic, (pic.width - side) / 2, (pic.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
  pic.close()
  return cv.toDataURL('image/webp', 0.82)
}
function pump () {
  while (busy < AT_ONCE && waiting.length) {
    const job = waiting.pop() // newest first: that is what's on screen after a fast scroll
    busy++
    shrink(job.root).catch(() => null).then(src => {
      if (known.size >= KEEP) known.delete(known.keys().next().value)
      known.set(job.root, src)
      for (const fn of job.fns) fn(src)
    }).finally(() => { busy--; pump() })
  }
}
function ask (root, fn) {
  let job = waiting.find(j => j.root === root)
  if (!job) waiting.push(job = { root, fns: new Set() })
  job.fns.add(fn); pump()
  return () => { job.fns.delete(fn); const i = waiting.indexOf(job); if (!job.fns.size && i >= 0) waiting.splice(i, 1) }
}

const hue = s => [...(s || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
/** Album art for a file in the library, or a blank sleeve in the album's color. */
export function Sleeve ({ f }) {
  const song = f.kind === 'audio'
  const [src, set] = useState(() => known.get(f.root))
  useEffect(() => {
    if (!song) return
    if (known.has(f.root)) return set(known.get(f.root))
    set(undefined)
    return ask(f.root, set)
  }, [f.root])
  return <span class={'sleeve' + (song && !src ? ' blank' : '')} style={{ '--label': hue(f.meta?.album || f.meta?.artist || f.name) }}>{src ? <img src={src} alt="" draggable={false} /> : <Icon name={f.kind} size={12} />}</span>
}
