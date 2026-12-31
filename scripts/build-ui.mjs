import { build, context } from 'esbuild'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { shellId } from '../src/shell/versions.js'
const out = 'dist-ui'
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out + '/fonts', { recursive: true })
fs.copyFileSync('src/ui/index.html', out + '/index.html')
execFileSync(process.execPath, ['scripts/pcb.mjs', out + '/pcb.svg'])
execFileSync(process.execPath, ['scripts/testcard.mjs', out + '/testcard.svg'])
for (const f of ['departure-mono/files/departure-mono-latin-400-normal.woff2', ...[400, 500, 600, 700].flatMap(w => ['latin', 'latin-ext'].map(s => `chakra-petch/files/chakra-petch-${s}-${w}-normal.woff2`))]) {
  fs.copyFileSync('node_modules/@fontsource/' + f, out + '/fonts/' + f.split('/').pop())
}
fs.writeFileSync(out + '/shell.json', JSON.stringify({ shell: shellId('.') }))
// The emoji picker's list: [[group, [[emoji, name], ...]], ...]. Newer ones than this are blank boxes on many computers.
const emoji = JSON.parse(fs.readFileSync('node_modules/unicode-emoji-json/data-by-group.json', 'utf8'))
fs.writeFileSync(out + '/emoji.json', JSON.stringify(emoji.map(g => [g.name, g.emojis.filter(e => Number(e.emoji_version) <= 14).map(e => [e.emoji, e.name.toLowerCase()])])))
// The website's ghost is the app's own.
fs.copyFileSync('src/ui/holo.js', 'docs/holo.js')
const opts = { entryPoints: { app: 'src/ui/app.jsx', style: 'src/ui/style.css' }, bundle: true, format: 'esm', outdir: out, jsx: 'automatic', jsxImportSource: 'preact', minify: !process.argv.includes('--watch'), target: 'chrome140', external: ['/fonts/*', '/pcb.svg'], legalComments: 'none', logLevel: 'info' }
if (process.argv.includes('--watch')) await (await context(opts)).watch()
else await build(opts)
