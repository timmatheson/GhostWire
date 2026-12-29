// Draws the circuit board that shows through the case. Seeded, so output is stable.
import fs from 'node:fs'
let s = 7331
const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
const G = 12; const W = 134; const H = 84
const used = new Set(); const key = (x, y) => x + ',' + y
const chips = []; let out = ''
for (let i = 0; i < 300 && chips.length < 26; i++) {
  const w = 4 + (rnd() * 9 | 0); const h = 4 + (rnd() * 5 | 0); const x = 2 + (rnd() * (W - w - 4) | 0); const y = 2 + (rnd() * (H - h - 4) | 0)
  if (chips.some(c => x < c.x + c.w + 3 && x + w + 3 > c.x && y < c.y + c.h + 3 && y + h + 3 > c.y)) continue
  chips.push({ x, y, w, h })
  for (let a = x - 1; a <= x + w; a++) for (let b = y - 1; b <= y + h; b++) used.add(key(a, b))
  out += `<rect x="${x * G}" y="${y * G}" width="${w * G}" height="${h * G}" rx="3" fill-opacity=".34"/><circle cx="${x * G + 11}" cy="${y * G + 11}" r="3"/>`
  for (let a = 0; a <= w; a++) out += `<path d="M${(x + a) * G} ${y * G - 9}v7M${(x + a) * G} ${(y + h) * G + 2}v7"/>`
}
const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]
for (let i = 0; i < 2600; i++) {
  let x = rnd() * W | 0; let y = rnd() * H | 0; let d = rnd() * 8 | 0
  if (used.has(key(x, y))) continue
  const pts = [[x, y]]; const mine = [key(x, y)]
  for (let n = 0, len = 8 + rnd() * 46; n < len; n++) {
    if (rnd() < 0.13) d = (d + (rnd() < 0.5 ? 1 : 7)) % 8
    let ok = false
    for (const t of [0, 1, 7]) {
      const e = (d + t) % 8; const a = x + D[e][0]; const b = y + D[e][1]
      if (a < 0 || b < 0 || a > W || b > H || used.has(key(a, b)) || mine.includes(key(a, b))) continue
      if (D[e][0] && D[e][1] && used.has(key(a, y)) && used.has(key(x, b))) continue
      d = e; x = a; y = b; ok = true; break
    }
    if (!ok) break
    pts.push([x, y]); mine.push(key(x, y))
  }
  if (pts.length < 5) continue
  mine.forEach(k => used.add(k))
  out += `<path d="M${pts.map(p => p[0] * G + ' ' + p[1] * G).join('L')}"/>`
  for (const p of [pts[0], pts.at(-1)]) out += `<circle cx="${p[0] * G}" cy="${p[1] * G}" r="3.6"/>`
}
fs.writeFileSync(process.argv[2], `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W * G} ${H * G}" width="${W * G}" height="${H * G}"><g stroke="#000" stroke-width="2.2" fill="none" stroke-linejoin="round">${out.replaceAll('<circle', '<circle fill="#000" stroke="none"').replaceAll('<rect', '<rect fill="#000" stroke="none"')}</g></svg>`)
