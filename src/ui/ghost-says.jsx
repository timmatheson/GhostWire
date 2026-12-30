import { useEffect, useState } from 'preact/hooks'
import { config } from './state.js'

// Every line was checked against the text it comes from. Keep it that way when adding more.
export const QUOTES = [
  ['The Net interprets censorship as damage and routes around it.', 'John Gilmore', 'TIME, 1993'],
  ['On the other hand, information wants to be free…', 'Stewart Brand', 'Whole Earth Review, 1985'],
  ['Information is power. But like all power, there are those who want to keep it for themselves.', 'Aaron Swartz', 'Guerilla Open Access Manifesto'],
  ['We are creating a world that all may enter without privilege or prejudice…', 'John Perry Barlow', 'Declaration of the Independence of Cyberspace'],
  ['I come from Cyberspace, the new home of Mind.', 'John Perry Barlow', 'Declaration of the Independence of Cyberspace'],
  ['Privacy is necessary for an open society in the electronic age.', 'Eric Hughes', 'A Cypherpunk’s Manifesto'],
  ['Cypherpunks write code.', 'Eric Hughes', 'A Cypherpunk’s Manifesto'],
  ['He who lights his taper at mine, receives light without darkening me.', 'Thomas Jefferson', 'Letter to Isaac McPherson, 1813'],
  ['Give me the liberty to know, to utter, and to argue freely according to conscience, above all liberties.', 'John Milton', 'Areopagitica'],
  ['Copyright is for losers.', 'Banksy', 'Wall and Piece'],
  ['The only way of discovering the limits of the possible is to venture a little way past them into the impossible.', 'Arthur C. Clarke', 'Profiles of the Future'],
  ['Some things are in our control and others not.', 'Epictetus', 'The Enchiridion'],
  ['We suffer more often in imagination than in reality.', 'Seneca', 'Letters to Lucilius'],
  ['The impediment to action advances action. What stands in the way becomes the way.', 'Marcus Aurelius', 'Meditations']
]

// Shuffled once per run, so nothing repeats until every line has had a turn.
const order = QUOTES.map((_, i) => i)
for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]] }
let at = 0

/** The ghost says something now and then. Click the bubble for another line. */
export function GhostSays ({ wait = 2500, gap = 20000 }) {
  const [q, setQ] = useState(null)
  const on = config.value.quotes !== false
  const say = () => setQ(QUOTES[order[at++ % order.length]])
  useEffect(() => { setQ(null) }, [on])
  useEffect(() => {
    if (!on) return
    // Long lines stay up longer.
    const t = q ? setTimeout(() => setQ(null), 6000 + q[0].length * 70) : setTimeout(say, at ? gap : wait)
    return () => clearTimeout(t)
  }, [q, on])
  if (!on || !q) return null
  return <button type="button" class="says" key={q[0]} title="Hear another" onClick={say}><q>{q[0]}</q><cite>{q[1]}<small>{q[2]}</small></cite></button>
}
