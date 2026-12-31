// The terminal: alternate screen, keys in, changed lines out.
import readline from 'node:readline'
import { cut, width } from './text.js'

const COLOR = { '': '0', bar: '0;30;46', dim: '0;36', hot: '0;1;35', head: '0;1;36', ok: '0;32', warn: '0;33', bad: '0;1;31', sel: '0;7', me: '0;1;32', bright: '0;1' }
const MONO = { '': '0', bar: '0;7', dim: '0', hot: '0;1', head: '0;1', ok: '0', warn: '0;1', bad: '0;1', sel: '0;7', me: '0;1', bright: '0;1' }

/** A line is a list of [text, style] spans. Returns exactly `cols` columns of output. */
export function paint (spans, cols, mono) {
  const pal = mono ? MONO : COLOR
  let left = cols; let out = ''
  for (const [text, style = ''] of spans) {
    if (left <= 0) break
    const s = cut(text, left)
    left -= width(s)
    out += `\x1b[${pal[style] ?? '0'}m${s}`
  }
  return out + (left > 0 ? '\x1b[0m' + ' '.repeat(left) : '') + '\x1b[0m'
}

export class Terminal {
  constructor ({ input = process.stdin, output = process.stdout, mono = false } = {}) {
    Object.assign(this, { input, output, mono, last: [], open: false, pasting: null })
  }

  start ({ onKey, onPaste, onResize }) {
    this.open = true
    this.output.write('\x1b[?1049h\x1b[?7l\x1b[?2004h\x1b[2J')
    readline.emitKeypressEvents(this.input)
    this.input.setRawMode(true)
    this.input.resume()
    this.keys = (str, key) => {
      if (key.name === 'paste-start') { this.pasting = ''; return }
      if (key.name === 'paste-end') { const p = this.pasting; this.pasting = null; if (p) onPaste(p); return }
      if (this.pasting !== null) { this.pasting += str ?? ''; return }
      onKey(str, key)
    }
    this.input.on('keypress', this.keys)
    this.resize = () => { this.last = []; this.output.write('\x1b[2J'); onResize() }
    this.output.on('resize', this.resize)
  }

  get cols () { return this.output.columns || 80 }
  get rows () { return this.output.rows || 24 }

  draw ({ lines, cursor }) {
    if (!this.open) return
    let out = '\x1b[?25l'
    lines.forEach((spans, y) => {
      const s = paint(spans, this.cols, this.mono)
      if (this.last[y] !== s) { this.last[y] = s; out += `\x1b[${y + 1};1H${s}` }
    })
    if (cursor) out += `\x1b[${cursor.y + 1};${cursor.x + 1}H\x1b[?25h`
    this.output.write(out)
  }

  bell () { if (this.open) this.output.write('\x07') }

  stop () {
    if (!this.open) return
    this.open = false
    this.input.off('keypress', this.keys)
    this.output.off('resize', this.resize)
    try { this.input.setRawMode(false) } catch {}
    this.input.pause()
    this.output.write('\x1b[0m\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[?1049l')
  }
}
