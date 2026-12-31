export const bytes = n => {
  if (!n) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  const v = n / 1024 ** i
  return (v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)) + ' ' + u[i]
}
export const speed = n => n > 50 ? bytes(n) + '/s' : ''
export const clock = s => {
  if (!Number.isFinite(s) || s < 0) return ''
  s = Math.round(s)
  const h = Math.floor(s / 3600); const m = Math.floor(s % 3600 / 60)
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0')
}
export const eta = s => !Number.isFinite(s) || s <= 0 ? '' : s < 60 ? Math.ceil(s) + 's left' : s < 3600 ? Math.ceil(s / 60) + 'm left' : s < 172800 ? Math.round(s / 3600) + 'h left' : Math.round(s / 86400) + 'd left'
export const count = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`
export const time = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
export const quality = f => f.meta?.lossless ? f.ext?.toUpperCase() + ' lossless' : f.meta?.kbps ? `${f.ext?.toUpperCase()} ${f.meta.kbps}` : f.ext?.toUpperCase() || ''
export const titleOf = f => f.meta?.title || f.name
export const fileLink = f => `ghostwire://file/${f.root}?n=${encodeURIComponent(f.name)}&s=${f.size}${(f.owners || [f.owner]).filter(Boolean).slice(0, 4).map(o => '&o=' + o).join('')}`
const SONGS = new Set(['mp3', 'flac', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac'])
const VIDEOS = new Set(['mp4', 'm4v', 'webm', 'mkv', 'mov'])
const ext = f => (f.ext || f.name.split('.').pop()).toLowerCase()
export const watchable = f => VIDEOS.has(ext(f))
export const playable = f => SONGS.has(ext(f)) || watchable(f)
