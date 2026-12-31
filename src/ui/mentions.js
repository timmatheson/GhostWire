// Handles aren't unique, so a mention carries the person's key next to the name that was typed.
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Finds @name for any of these names: whole names only, longest first, and never inside an email address. */
export const finder = names => names.length ? new RegExp(`(?<![\\p{L}\\p{N}_])@(${[...new Set(names)].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\p{L}\\p{N}_])`, 'giu') : null

/** Who a message mentions. `picked` maps a name to the key chosen from the list; a name typed by hand means everyone here using it. */
export function mentioned (text, people, picked = new Map()) {
  const re = finder(people.map(p => p.handle)); const out = new Map()
  if (re) {
    for (const m of text.matchAll(re)) {
      const same = people.filter(p => p.handle.toLowerCase() === m[1].toLowerCase())
      const one = same.find(p => p.id === picked.get(m[1]))
      for (const p of one ? [one] : same) out.set(p.id, { id: p.id, name: p.handle })
    }
  }
  return [...out.values()].slice(0, 5)
}

/** The @word being typed just before the caret, if there is one. */
export function typing (text, caret) {
  const m = /(?:^|[\s(])@([^\s@]*)$/u.exec(text.slice(0, caret))
  return m && { word: m[1].toLowerCase(), from: caret - m[1].length - 1, to: caret }
}
