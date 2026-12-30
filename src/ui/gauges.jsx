import { rates, library } from './state.js'
import { bytes } from './format.js'
import { Icon } from './icons.jsx'

const ROUND = 2 * Math.PI * 25
const Gauge = ({ value, icon, big, small }) => (
  <div class="gauge">
    <i><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" class="ticks" /><circle cx="32" cy="32" r="25" class="groove" /><circle cx="32" cy="32" r="25" class="fill" stroke-dasharray={`${ROUND * Math.min(1, value)} ${ROUND}`} transform="rotate(-90 32 32)" /></svg><Icon name={icon} size={20} /></i>
    <div><b>{big}</b><span>{small}</span></div>
  </div>
)
// The dials read against the fastest speed seen since launch.
const top = { down: 512 * 1024, up: 512 * 1024 }
export function Gauges ({ shared }) {
  const r = rates.value
  for (const k of ['down', 'up']) top[k] = Math.max(top[k], r[k])
  return <>
    <Gauge icon="down" value={r.down / top.down} big={bytes(r.down) + '/s'} small="Coming down" />
    <Gauge icon="transfers" value={r.up / top.up} big={bytes(r.up) + '/s'} small="Going out" />
    {shared && <Gauge icon="folder" value={library.value.totals.files ? 1 : 0} big={library.value.totals.files.toLocaleString()} small="Files you share" />}
  </>
}
