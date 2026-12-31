// Draws the test card shown when the screen has no picture, after the Indian-head pattern
// American stations put on air from 1939 into the 1970s.
import fs from 'node:fs'
const out = process.argv[2]
const f = n => +n.toFixed(2)
const at = (cx, cy, r, deg) => [f(cx + r * Math.cos(deg * Math.PI / 180)), f(cy + r * Math.sin(deg * Math.PI / 180))]
const sector = (cx, cy, r0, r1, a, b) => `M${at(cx, cy, r0, a)}L${at(cx, cy, r1, a)}A${r1} ${r1} 0 0 1 ${at(cx, cy, r1, b)}L${at(cx, cy, r0, b)}A${r0} ${r0} 0 0 0 ${at(cx, cy, r0, a)}z`
const ring = (cx, cy, r, w, fill = 'none') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="#111" stroke-width="${w}"/>`
/** Resolution wedge: lines that crowd together toward the middle. */
const wedge = (cx, cy, r0, r1, mid, half, n) => Array.from({ length: n }, (_, i) => { const w = 2 * half / (2 * n - 1); const a = mid - half + i * 2 * w; return sector(cx, cy, r0, r1, a, a + w) }).join('')
const text = (x, y, s, size = 7, turn = 0) => `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle"${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ''}>${s}</text>`

const parts = ['<rect width="400" height="300" fill="#e9e9e6"/>']
for (let x = 0; x <= 400; x += 50) parts.push(`<path d="M${x} 0V300" stroke="#111"/>`)
for (let y = 0; y <= 300; y += 50) parts.push(`<path d="M0 ${y}H400" stroke="#111"/>`)
parts.push(ring(200, 150, 145, 5, '#f4f4f1'))
parts.push('<path d="M100 50H300V250H100zM55 150H345M200 5V295" fill="none" stroke="#111"/>')

for (const [x, y] of [[42, 42], [358, 42], [42, 258], [358, 258]]) {
  parts.push(ring(x, y, 36, 2, '#f4f4f1'))
  parts.push(`<path d="${[0, 90, 180, 270].map(a => wedge(x, y, 9, 35, a, 13, 5)).join('')}" fill="#111"/>`)
  parts.push(ring(x, y, 9, 1.5, '#f4f4f1'), ring(x, y, 3, 1.5, '#aaa'))
  for (const [dx, dy, s] of [[-17, -14, 20], [17, -14, 15], [-17, 19, 25], [17, 19, 30]]) parts.push(text(x + dx, y + dy, s, 6))
}

// The middle: four wedges, and four tones of gray between them.
parts.push(ring(200, 150, 72, 3, '#f4f4f1'))
parts.push([[24, 45, '#111'], [45, 66, '#555'], [114, 135, '#999'], [135, 156, '#ccc'], [204, 225, '#111'], [225, 246, '#555'], [294, 315, '#999'], [315, 336, '#ccc']].map(([a, b, c]) => `<path d="${sector(200, 150, 38, 71, a, b)}" fill="${c}"/>`).join(''))
parts.push(`<path d="${[0, 90, 180, 270].map(a => wedge(200, 150, 17, 71, a, 14, 8)).join('')}" fill="#111"/>`)
parts.push(ring(200, 150, 38, 1), ring(200, 150, 17, 2, '#f4f4f1'), ring(200, 150, 11, 1, '#bbb'), ring(200, 150, 4, 1, '#111'))
for (const [a, s] of [[45, 300], [135, 325], [225, 150], [315, 200]]) { const [x, y] = at(200, 150, 28, a); parts.push(text(x, y + 2, s, 6)) }

// Below: bars that shorten as they go down. Beside: broken lines and their numbers.
for (let i = 0; i < 8; i++) { const w = 132 - i * 17; parts.push(`<rect x="${200 - w / 2}" y="${228 + i * 6.6}" width="${w}" height="${i < 2 ? 4.6 : 3.4}" fill="#111"/>`) }
for (const x of [86, 314]) for (let i = 0; i < 9; i++) parts.push(`<rect x="${x - 2}" y="${102 + i * 11}" width="4" height="${2 + i * 0.7}" fill="#111"/>`)
for (const [x, y, s] of [[86, 96, 50], [314, 96, 50], [86, 214, 325], [314, 214, 325]]) parts.push(text(x, y, s))

// The portrait: a man in profile, facing left, in an eagle-feather war bonnet.
const feather = (a, len, w) => `<g transform="translate(203 50) rotate(${a})"><path d="M0 0C${-w} ${-len * 0.4} ${-w} ${-len * 0.8} 0 ${-len}C${w} ${-len * 0.8} ${w} ${-len * 0.4} 0 0z" fill="#fbfbf9" stroke="#111" stroke-width=".7"/><path d="M${-w * 0.72} ${-len * 0.74}C${-w * 0.6} ${-len * 0.92} 0 ${-len} 0 ${-len}S${w * 0.6} ${-len * 0.92} ${w * 0.72} ${-len * 0.74}Q0 ${-len * 0.66} ${-w * 0.72} ${-len * 0.74}z" fill="#222"/><path d="M0 0V${-len * 0.95}" stroke="#666" stroke-width=".5"/></g>`
parts.push('<g transform="translate(0 -5)"><circle cx="200" cy="46" r="34" fill="#f4f4f1"/>')
for (let a = 158; a >= -42; a -= 12.5) parts.push(feather(a, a > 110 ? 37 : 35, 4.6))
parts.push(`<path d="M190 42C187 45 187 48 187.500 50L183.500 57.500C183 59 184.500 59.500 186 59.700L185.500 62L187 63.300L186 65C186 66 187 66.500 187.300 67.500C187 71 189 73 193 72.500L198 71.500C199 75 199 78 197 81H215C212 74 213 66 213 58L212 42z" fill="#cfcfca" stroke="#111" stroke-width="1" stroke-linejoin="round"/>
<path d="M187.500 41.500Q200 33 214 42L213.500 47.500Q200 39.500 187 47z" fill="#fbfbf9" stroke="#111" stroke-width=".9"/><path d="M190.500 45l3-4.500 3 2.900 3-4 3.500 3.400 3.500-3 3 4" fill="none" stroke="#111" stroke-width="1.100"/>
<path d="M188 52.200Q191 50.300 194.500 51.500M189.300 54.500Q191.500 53 194 54.500Q191.500 55.700 189.300 54.500M187.300 64.900Q190 64.300 192.500 65.500M197 58Q195.500 62 197.500 66M192 68.500Q195 69.500 199 66.500" fill="none" stroke="#111" stroke-width=".9" stroke-linecap="round"/>
<path d="M204 52C201.500 53 201.500 58 204.500 59.500C207 58 207 53 204 52z" fill="#e6e6e2" stroke="#111" stroke-width=".8"/>
<path d="M208 50C213 58 209 68 212 82L218 81C215 70 219 58 214 48z" fill="#222"/><path d="M209.500 66l6-1M210 69l6-1M210.500 72l6-1" stroke="#fbfbf9" stroke-width="1"/><circle cx="210.500" cy="49.500" r="4" fill="#fbfbf9" stroke="#111"/><circle cx="210.500" cy="49.500" r="1.500" fill="#111"/></g>`)

fs.writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" font-family="Helvetica, Arial, sans-serif" fill="#111">${parts.join('')}</svg>`)
