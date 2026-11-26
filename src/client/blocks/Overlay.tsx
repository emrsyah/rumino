import { type CSSProperties, useMemo, useState } from 'react'
import type { BlockOf } from '#/harness/blocks'
import type { Row } from '#/harness/data/sources'
import { num, pct, shortDate } from '#/lib/format'
import { fmtBy, fullDate, useScrub } from './charts'
import { useDataRef } from './data'
import { type TipLine, newsHandlers, newsItem, rowLines } from './Detail'

// Overlay: price over time, an optional second pane on the same dates, and events (news, filings)
// pinned to the trading day they happened. Each event is listed with the price move that day and
// over three trading days, computed from the price rows — the "what moved it" view.

const W = 576
const RIGHT = 56 // price labels
const PW = W - RIGHT
const TOP = 26 // room for event pins
const PRICE_H = 150
const PANE_H = 64
const AXIS = { fontSize: 10.5, fill: 'var(--ink-3)', fontFamily: 'var(--font)', fontVariantNumeric: 'tabular-nums' } as CSSProperties
const ISO = /^\d{4}-\d{2}-\d{2}/

const day = (v: Row[keyof Row]) => String(v ?? '').slice(0, 10)

export function Overlay({ block, boardId }: { block: BlockOf<'overlay'>; boardId: string }) {
  const price = useDataRef(boardId, block.price.ref)
  const pane = useDataRef(boardId, block.pane?.ref)
  const events = useDataRef(boardId, block.events?.ref)
  const [hot, setHot] = useState<number | null>(null)

  const m = useMemo(() => {
    const rows = (price.data?.rows ?? [])
      .filter((r) => ISO.test(day(r.date)) && Number.isFinite(Number(r[block.price.y])))
      .toSorted((a, b) => day(a.date).localeCompare(day(b.date)))
    const dates = rows.map((r) => day(r.date))
    const ys = rows.map((r) => Number(r[block.price.y]))
    const lows = block.price.kind === 'candles' ? rows.map((r) => Number(r.low)) : ys
    const highs = block.price.kind === 'candles' ? rows.map((r) => Number(r.high)) : ys
    let lo = Math.min(...lows)
    let hi = Math.max(...highs)
    if (lo === hi) [lo, hi] = [lo * 0.99, hi * 1.01]
    const pad = (hi - lo) * 0.08
    lo -= pad
    hi += pad
    const slot = PW / Math.max(dates.length, 1)
    const X = (i: number) => slot * i + slot / 2
    const Y = (v: number) => TOP + (1 - (v - lo) / (hi - lo)) * PRICE_H
    // an event on a non-trading day (weekend, after the close) lands on the next trading day
    const indexOn = (d: string) => {
      const i = dates.findIndex((x) => x >= d)
      return i === -1 ? undefined : i
    }
    const move = (i: number, span: number) => {
      const before = ys[i - 1]
      const after = ys[Math.min(i + span - 1, ys.length - 1)]
      return before ? after / before - 1 : undefined
    }
    const ev = (events.data?.rows ?? []).slice(0, block.events?.limit ?? 0).map((r, k) => {
      const d = day(r.date ?? r.timestamp)
      const i = d && d >= (dates[0] ?? '') ? indexOn(d) : undefined
      const d1 = i !== undefined ? move(i, 1) : undefined
      const d3 = i !== undefined ? move(i, 3) : undefined
      const title = String(r[block.events?.title ?? 'title'] ?? '')
      return { n: k + 1, date: d, title, i, d1, d3, item: newsItem(r, { n: k + 1, title, move: { d1, d3 } }) }
    })
    const paneRows = new Map((pane.data?.rows ?? []).map((r) => [day(r.date), Number(r[block.pane?.y ?? ''])]))
    const paneVals = dates.map((d) => paneRows.get(d))
    const pMax = Math.max(1e-9, ...paneVals.map((v) => Math.abs(v ?? 0)))
    return { rows, dates, ys, lo, hi, slot, X, Y, ev, paneVals, pMax }
  }, [price.data, pane.data, events.data, block])

  // scrub the chart: the day under the pointer, its price move, the second pane, and its news
  const f = fmtBy[block.price.format]
  const pf = fmtBy[block.pane?.format ?? 'rupiah']
  const [day_, scrub] = useScrub(
    W,
    m.dates.length,
    (x) => Math.floor(x / m.slot),
    (i) => {
      const r = m.rows[i]
      const lines: TipLine[] = [{ label: 'Penutupan', value: f(m.ys[i]) }]
      if (i > 0 && m.ys[i - 1]) {
        const d = m.ys[i] / m.ys[i - 1] - 1
        lines.push({ label: 'Perubahan', value: pct(d), tone: d >= 0 ? 'up' : 'down' })
      }
      if (block.price.kind === 'candles' && r.high !== undefined)
        lines.push({ label: 'Rentang', value: `${f(Number(r.low))} – ${f(Number(r.high))}` })
      if (typeof r.volume === 'number') lines.push({ label: 'Volume', value: num(r.volume) })
      const pv = m.paneVals[i]
      if (block.pane && pv !== undefined && Number.isFinite(pv))
        lines.push({ label: block.pane.label, value: pf(pv), tone: pv >= 0 ? 'up' : 'down' })
      return { title: fullDate(m.dates[i]), lines, items: m.ev.filter((e) => e.i === i).map((e) => e.item) }
    },
    (i) => {
      const pv = m.paneVals[i]
      return {
        title: fullDate(m.dates[i]),
        subtitle: block.title,
        key: [
          { label: 'Penutupan', value: f(m.ys[i]) },
          ...(block.pane && pv !== undefined && Number.isFinite(pv)
            ? [{ label: block.pane.label, value: pf(pv), tone: pv >= 0 ? ('up' as const) : ('down' as const) }]
            : []),
        ],
        lines: rowLines(m.rows[i], ['date', block.price.y]),
        source: price.data?.tool,
      }
    },
  )

  if (price.isPending) return <div className="skel" style={{ height: 200 }} />
  if (price.isError || !m.rows.length) return <p className="muted">Data harga tidak bisa dimuat.</p>

  const { rows, dates, ys, slot, X, Y, ev, paneVals, pMax } = m
  const first = ys[0]
  const last = ys[ys.length - 1]
  const change = last / first - 1
  const up = change >= 0
  const line = ys.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')
  const paneTop = TOP + PRICE_H + 22
  const H = paneTop + (block.pane ? PANE_H + 18 : 0) + 4
  const zero = paneTop + PANE_H / 2
  const every = Math.max(1, Math.round(dates.length / 5))
  const hl = block.highlight
  const hs = hl ? dates.findIndex((d) => d >= hl.start) : -1
  const he = hl ? dates.findLastIndex((d) => d <= hl.end) : -1
  // pin heads in a row above the chart: each as close to its day as it can be, never overlapping
  // another, never outside the plot; a leader line runs from the head down to its day
  const GAP = 18
  const pinned = ev
    .filter((e) => e.i !== undefined)
    .toSorted((a, b) => (a.i as number) - (b.i as number) || a.n - b.n)
    .map((e) => ({ ...e, hx: X(e.i as number) }))
  for (let k = 1; k < pinned.length; k++) pinned[k].hx = Math.max(pinned[k].hx, pinned[k - 1].hx + GAP)
  for (let k = pinned.length - 1; k >= 0; k--)
    pinned[k].hx = Math.min(pinned[k].hx, k === pinned.length - 1 ? PW - 9 : pinned[k + 1].hx - GAP)
  for (const p of pinned) p.hx = Math.max(9, p.hx)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span className="num" style={{ fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em' }}>
          {f(last)}
        </span>
        <span className="num" style={{ fontSize: 12.5, fontWeight: 500, color: up ? 'var(--up)' : 'var(--down)' }}>
          {pct(change)}
        </span>
        <span className="muted num" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
          {shortDate(dates[0])} – {fullDate(dates[dates.length - 1])}
        </span>
        {block.title && (
          <span
            className="muted"
            title={block.title}
            style={{ marginLeft: 'auto', minWidth: 0, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {block.title}
          </span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Harga dari ${f(first)} ke ${f(last)} (${pct(change)}), ${pinned.length} peristiwa ditandai`}
        {...scrub}
        // over a pin, the pin's own peek takes over from the day tooltip
        onPointerMove={(e) => {
          if ((e.target as Element).closest('[data-peekable]')) scrub.onPointerLeave()
          else scrub.onPointerMove(e)
        }}
        style={{ ...scrub.style, width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
      >
        {day_ !== null && (
          <line x1={X(day_)} x2={X(day_)} y1={TOP - 4} y2={H - 14} stroke="var(--ink-3)" strokeDasharray="3 3" pointerEvents="none" />
        )}
        {hs >= 0 && he >= hs && (
          <g>
            <rect
              x={X(hs) - slot / 2}
              y={TOP - 4}
              width={(he - hs + 1) * slot}
              height={PRICE_H + 8}
              fill="var(--accent)"
              opacity={0.07}
              rx={4}
            />
            {hl?.label && (
              <text x={X(hs) - slot / 2 + 4} y={TOP + 8} style={{ ...AXIS, fill: 'var(--accent-ink)' }}>
                {hl.label}
              </text>
            )}
          </g>
        )}
        {/* price: three gridlines with labels on the right */}
        {[m.hi, (m.hi + m.lo) / 2, m.lo].map((v) => (
          <g key={v}>
            <line x1={0} x2={PW} y1={Y(v)} y2={Y(v)} stroke="var(--hair)" />
            <text x={PW + 6} y={Y(v) + 3.5} style={AXIS}>
              {f(v)}
            </text>
          </g>
        ))}
        {block.price.kind === 'candles' ? (
          rows.map((r, i) => {
            const o = Number(r.open)
            const c = Number(r.close)
            const color = c >= o ? 'var(--up)' : 'var(--down)'
            const bw = Math.max(2, Math.min(8, slot * 0.55))
            return (
              <g key={dates[i]}>
                <line x1={X(i)} x2={X(i)} y1={Y(Number(r.high))} y2={Y(Number(r.low))} stroke={color} />
                <rect
                  x={X(i) - bw / 2}
                  y={Math.min(Y(o), Y(c))}
                  width={bw}
                  height={Math.max(1, Math.abs(Y(o) - Y(c)))}
                  fill={color}
                  rx={1}
                />
              </g>
            )
          })
        ) : (
          <>
            <polygon
              points={`${X(0)},${TOP + PRICE_H} ${line} ${X(ys.length - 1)},${TOP + PRICE_H}`}
              fill={up ? 'var(--up)' : 'var(--down)'}
              opacity={0.06}
            />
            <polyline points={line} fill="none" stroke="var(--ink)" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
          </>
        )}
        {/* event pins: a dashed drop line to the price that day and a numbered head on top */}
        {pinned.map((e) => {
          const i = e.i as number
          const on = hot === e.n
          const y = Y(ys[i])
          const stroke = on ? 'var(--accent)' : 'var(--ink-4)'
          const peek = newsHandlers(e.item)
          return (
            <g
              key={e.n}
              {...peek}
              onPointerEnter={(pe) => {
                setHot(e.n)
                peek.onPointerEnter(pe)
              }}
              onPointerLeave={(pe) => {
                setHot(null)
                peek.onPointerLeave(pe)
              }}
              style={{ cursor: 'pointer' }}
            >
              {/* head → its day (a short diagonal when the head had to step aside) → down to the price */}
              <polyline points={`${e.hx},18 ${X(i)},${TOP} ${X(i)},${y}`} fill="none" stroke={stroke} strokeDasharray="2 2" />
              <circle
                cx={X(i)}
                cy={y}
                r={on ? 4 : 3}
                fill="var(--surface)"
                stroke={on ? 'var(--accent)' : 'var(--ink)'}
                strokeWidth={1.5}
              />
              <circle cx={e.hx} cy={10} r={8} fill={on ? 'var(--accent)' : 'var(--ink)'} />
              <text
                x={e.hx}
                y={13.5}
                textAnchor="middle"
                style={{ fontSize: 10, fontWeight: 600, fill: '#fff', fontFamily: 'var(--font)' }}
              >
                {e.n}
              </text>
            </g>
          )
        })}
        {/* second pane: signed bars on the same dates */}
        {block.pane && (
          <g>
            <text x={0} y={paneTop - 6} style={AXIS}>
              {block.pane.label}
            </text>
            <line x1={0} x2={PW} y1={zero} y2={zero} stroke="var(--ink-4)" />
            {paneVals.map((v, i) =>
              v === undefined || !Number.isFinite(v) ? null : (
                <rect
                  key={dates[i]}
                  x={X(i) - Math.max(1.5, slot * 0.3)}
                  width={Math.max(3, slot * 0.6)}
                  y={v >= 0 ? zero - (v / pMax) * (PANE_H / 2) : zero}
                  height={Math.max(1, (Math.abs(v) / pMax) * (PANE_H / 2))}
                  fill={v >= 0 ? 'var(--up)' : 'var(--down)'}
                  opacity={0.85}
                  rx={1}
                />
              ),
            )}
            <text x={PW + 6} y={paneTop + 4} style={AXIS}>
              {pf(pMax)}
            </text>
            <text x={PW + 6} y={paneTop + PANE_H} style={AXIS}>
              {pf(-pMax)}
            </text>
          </g>
        )}
        {dates.map((d, i) =>
          // regular ticks, plus the last date; a regular tick too close to the last one is dropped
          (i % every === 0 && dates.length - 1 - i >= every * 0.6) || i === dates.length - 1 ? (
            <text key={d} x={X(i)} y={H - 2} textAnchor={i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'} style={AXIS}>
              {shortDate(d)}
            </text>
          ) : null,
        )}
      </svg>
      {ev.length > 0 && (
        <ol className="rm-events">
          {ev.map((e) => {
            const peek = newsHandlers(e.item)
            return (
              <li
                key={e.n}
                className="rm-row"
                data-hot={hot === e.n || undefined}
                {...peek}
                onPointerEnter={(pe) => {
                  setHot(e.n)
                  peek.onPointerEnter(pe)
                }}
                onPointerLeave={(pe) => {
                  setHot(null)
                  peek.onPointerLeave(pe)
                }}
              >
                <span className="rm-pin" data-off={e.i === undefined || undefined}>
                  {e.n}
                </span>
                <span className="num muted" style={{ width: 44, flexShrink: 0 }}>
                  {e.date ? shortDate(e.date) : '–'}
                </span>
                <span className="rm-ev-title">{e.title}</span>
                {e.d1 !== undefined ? (
                  <span className="num" style={{ flexShrink: 0, textAlign: 'right' }}>
                    <span style={{ color: e.d1 >= 0 ? 'var(--up)' : 'var(--down)', fontWeight: 500 }}>{pct(e.d1)}</span>
                    {e.d3 !== undefined && <span className="muted"> · 3h {pct(e.d3)}</span>}
                  </span>
                ) : (
                  <span className="muted" style={{ flexShrink: 0, fontSize: 11.5 }}>
                    di luar rentang
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
