import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { Icon } from './icons.jsx'
import { menu, toasts, modal } from './state.js'
import { sfx } from './audio.js'
import { Chamber, holo } from './ghost.jsx'
import { Sleeve } from './art.jsx'

export const Button = ({ kind = '', icon, children, onClick, quiet, ...rest }) => (
  <button type="button" class={'btn ' + kind + (children ? '' : ' square')} onClick={e => { if (!quiet) sfx('tap'); onClick?.(e) }} {...rest}>{icon && <Icon name={icon} />}{children && <span>{children}</span>}</button>
)

export const Tabs = ({ value, onChange, items, label }) => (
  <div class="tabs" role="tablist" aria-label={label}>
    {items.map(([k, text, n]) => <button type="button" role="tab" key={k} aria-selected={value === k} onClick={() => { sfx('tap'); onChange(k) }}>{text}{n !== undefined && <b>{n}</b>}</button>)}
  </div>
)

export const Switch = ({ on, onChange, label, hint }) => (
  <label class="switch">
    <input type="checkbox" checked={!!on} onChange={e => { sfx(e.currentTarget.checked ? 'on' : 'off'); onChange(e.currentTarget.checked) }} />
    <i aria-hidden="true" />
    <span>{label}{hint && <small>{hint}</small>}</span>
  </label>
)

/** Progress drawn as tape segments. */
export const Meter = ({ value, state }) => <div class={'meter ' + (state || '')} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin="0" aria-valuemax="100"><i style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>

export const Empty = ({ title, children, mood = 'idle' }) => <div class="empty">{holo.value && <Chamber small mood={mood} />}<h2>{title}</h2><div class="empty-text">{children}</div></div>

export function openMenu (e, items) {
  e.preventDefault(); e.stopPropagation()
  const r = e.type === 'contextmenu' ? { x: e.clientX, y: e.clientY } : (({ left, bottom }) => ({ x: left, y: bottom + 4 }))(e.currentTarget.getBoundingClientRect())
  sfx('tap')
  menu.value = { ...(at = r), items: items.filter(Boolean) }
}
let at = { x: 0, y: 0 }
/** A second menu, opened by choosing something in the first. */
export const submenu = items => { menu.value = { ...at, items: items.filter(Boolean) } }

export function MenuLayer () {
  const m = menu.value
  const ref = useRef()
  useLayoutEffect(() => {
    if (!m) return
    const el = ref.current; const r = el.getBoundingClientRect()
    el.style.left = Math.max(8, Math.min(m.x, innerWidth - r.width - 8)) + 'px'
    el.style.top = Math.max(8, Math.min(m.y, innerHeight - r.height - 8)) + 'px'
    const before = document.activeElement
    el.querySelector('button')?.focus()
    return () => before?.focus?.()
  }, [m])
  if (!m) return null
  const key = e => {
    const all = [...ref.current.querySelectorAll('button')]; const i = all.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length].focus() }
    if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus() }
    if (e.key === 'Escape') { e.stopPropagation(); menu.value = null }
  }
  return (
    <div class="menu-back" onPointerDown={e => { if (e.target === e.currentTarget) menu.value = null }} onContextMenu={e => { e.preventDefault(); menu.value = null }}>
      <div class="menu" role="menu" ref={ref} onKeyDown={key}>
        {m.items.map(([text, fn, danger], i) => <button type="button" role="menuitem" class={danger ? 'danger' : ''} key={i} onClick={() => { sfx('tap'); menu.value = null; fn() }}>{text}</button>)}
      </div>
    </div>
  )
}

export const Toasts = () => <div class="toasts" role="status">{toasts.value.map(t => <div key={t.id} class={'toast ' + t.level}>{t.text}</div>)}</div>

export function Modal ({ title, children, wide }) {
  const ref = useRef()
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close() }, [])
  return (
    <dialog class={'modal' + (wide ? ' wide' : '')} ref={ref} onCancel={e => { e.preventDefault(); modal.value = null }} onPointerDown={e => { if (e.target === ref.current) modal.value = null }}>
      <header><h2>{title}</h2><Button icon="close" aria-label="Close" onClick={() => { modal.value = null }} /></header>
      <div class="modal-body">{children}</div>
    </dialog>
  )
}

/**
 * Virtual table. cols: [{ id, label, width, get, sort, cls }]
 * Click selects, Shift/Cmd extend, double-click or Enter opens.
 */
export function Table ({ rows, cols, rowKey, onOpen, onMenu, bar, empty, initialSort, rowClass, label, rowHeight: ROW = 34 }) {
  const [sort, setSort] = useState(initialSort || null)
  const [sel, setSel] = useState(() => new Set())
  const [scroll, setScroll] = useState(0)
  const [height, setHeight] = useState(600)
  const box = useRef(); const anchor = useRef(0); const cursor = useRef(-1)
  const sorted = useMemo(() => {
    const col = sort && cols.find(c => c.id === sort.id)
    if (!col) return rows
    const get = col.sort || col.get
    const keyed = rows.map(r => [get(r), r])
    keyed.sort(([a], [b]) => {
      const x = a === undefined || a === '' || a === null; const y = b === undefined || b === '' || b === null
      if (x || y) return x - y
      return (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })) * sort.dir
    })
    return keyed.map(k => k[1])
  }, [rows, sort, cols])
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => setHeight(box.current?.clientHeight || 600))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  const picked = sorted.filter(r => sel.has(rowKey(r)))
  const click = (e, i) => {
    const k = rowKey(sorted[i]); cursor.current = i
    if (e.shiftKey) { const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)]; setSel(new Set(sorted.slice(a, b + 1).map(rowKey))); return }
    anchor.current = i
    if (e.metaKey || e.ctrlKey) { const n = new Set(sel); n.has(k) ? n.delete(k) : n.add(k); setSel(n) } else setSel(new Set([k]))
  }
  const key = e => {
    if (e.target !== box.current) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const i = Math.max(0, Math.min(sorted.length - 1, cursor.current + (e.key === 'ArrowDown' ? 1 : -1)))
      if (!sorted[i]) return
      click(e, i)
      const b = box.current; const top = i * ROW
      if (top < b.scrollTop) b.scrollTop = top
      else if (top + ROW * 2 > b.scrollTop + b.clientHeight) b.scrollTop = top + ROW * 2 - b.clientHeight
    } else if (e.key === 'Enter' && picked.length) onOpen?.(picked, sorted)
    else if (e.key === 'a' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setSel(new Set(sorted.map(rowKey))) }
  }
  const from = Math.max(0, Math.floor(scroll / ROW) - 6); const to = Math.min(sorted.length, Math.ceil((scroll + height) / ROW) + 6)
  const grid = { gridTemplateColumns: cols.map(c => c.width).join(' ') }
  return (
    <div class="table-wrap">
      <div class="table" ref={box} tabIndex={0} role="grid" aria-label={label} aria-rowcount={sorted.length} onScroll={e => setScroll(e.currentTarget.scrollTop)} onKeyDown={key}>
        <div class="tr th" role="row" style={grid}>
          {cols.map(c => <button type="button" key={c.id} class={c.cls || ''} role="columnheader" aria-sort={sort?.id === c.id ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'} disabled={c.fixed} onClick={() => { sfx('tap'); const first = c.desc ? -1 : 1
            // A list with an order of its own gets it back on the third click.
            setSort(sort?.id !== c.id ? { id: c.id, dir: first } : !initialSort && sort.dir !== first ? null : { id: c.id, dir: -sort.dir }) }}>{c.label}{sort?.id === c.id && <i>{sort.dir > 0 ? '▲' : '▼'}</i>}</button>)}
        </div>
        {!sorted.length && empty}
        <div style={{ height: sorted.length * ROW + 'px', position: 'relative' }}>
          {sorted.slice(from, to).map((r, j) => {
            const i = from + j; const k = rowKey(r); const on = sel.has(k)
            return (
              <div key={k} class={'tr' + (on ? ' on' : '') + (rowClass ? ' ' + rowClass(r) : '')} role="row" aria-selected={on} style={{ ...grid, top: i * ROW + 'px', height: ROW + 'px' }}
                onClick={e => { if (!e.target.closest('button')) click(e, i) }} onDblClick={e => { if (!e.target.closest('button')) onOpen?.([r], sorted) }}
                onContextMenu={e => { let list = picked; if (!on) { click({}, i); list = [r] } onMenu && openMenu(e, onMenu(list)) }}>
                {cols.map(c => <div key={c.id} role="gridcell" class={c.cls || ''}>{(c.render || c.get)(r, sorted)}</div>)}
              </div>
            )
          })}
        </div>
      </div>
      {bar && <div class="bar">{bar(picked, sorted)}</div>}
    </div>
  )
}
export const NameCell = ({ f, main, sub, art }) => <span class="name">{art ? <Sleeve f={f} /> : <Icon name={f.kind} />}<span title={f.name}>{main}{sub && <em class={sub.startsWith('Program') ? 'warn' : ''}>{sub}</em>}</span></span>
