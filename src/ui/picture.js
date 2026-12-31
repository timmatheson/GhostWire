// Gets a picture ready to send: small enough to pass around, and stripped of whatever the camera wrote in it.
const MAX = 8 * 1024 * 1024
const SIDE = 2048

const drawn = (bmp, scale) => {
  const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * scale)), Math.max(1, Math.round(bmp.height * scale)))
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, c.width, c.height)
  return c
}
const webp = (c, quality) => c.convertToBlob({ type: 'image/webp', quality })
const dataUrl = blob => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob) })

export async function prepare (file) {
  let bmp
  try { bmp = await createImageBitmap(file) } catch { throw new Error('That file isn’t a picture Ghostwire can read') }
  try {
    const big = Math.max(bmp.width, bmp.height)
    const thumb = await dataUrl(await webp(drawn(bmp, Math.min(1, 160 / big)), 0.8))
    // Redrawing would freeze an animation, so GIFs go as they are.
    if (file.type === 'image/gif') {
      if (file.size > MAX || big > 4096) throw new Error('That GIF is too big. The limit is 8 MB.')
      return { data: new Uint8Array(await file.arrayBuffer()), thumb, size: file.size }
    }
    // Redrawing leaves out the location and camera details photos carry.
    const c = drawn(bmp, Math.min(1, SIDE / big))
    let blob = await webp(c, 0.88)
    if (blob.size > MAX) blob = await webp(c, 0.6)
    if (blob.size > MAX) throw new Error('That picture is too big')
    return { data: new Uint8Array(await blob.arrayBuffer()), thumb, size: blob.size }
  } finally { bmp.close() }
}
