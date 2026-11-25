import { type CSSProperties, useEffect, useId, useMemo, useState } from 'react'
import type { BlockOf } from '#/harness/blocks'
import type { Row } from '#/harness/data/sources'
import { dayDate, lot, pct, price, shortDate, signedInt } from '#/lib/format'
import { setHot, useFirstTime, useHot, waveDelay } from '../fx'
import { boardStore } from '../store'
import type { FrameRef } from './index'

// IDX price chart. Everything here is computed from the data ref: the agent only
// says which dates are ARA/ARB/events/suspended and which range to highlight.

const W = 528
const PLOT_R = 488 // plot right edge; axis labels live in 488..528
const P_TOP = 8
const P_BOT = 168
const V_TOP = 186
const V_BOT = 226
const AX_Y = 242

interface Candle {
  date: string
  open: number
  high: number
  low: number
  close: number
  volume: number
}

function niceStep(span: number, target = 3) {
  const raw = span / target
  const pow = 10 ** Math.floor(Math.log10(raw))
  const n = raw / pow
  return (n >= 5 ? 5 : n >= 2.5 ? 2.5 : n >= 2 ? 2 : 1) * pow
}

export function Candlestick({
  block,
  rows,
  boardId,
  frame,
}: {
  block: BlockOf<'candlestick'>
  rows: Row[]
  boardId: string
  frame?: FrameRef
}) {
  const hatchId = useId().replace(/:/g, '')
  const [hover, setHover] = useState<number | null>(null)
  // Brush to ask: drag across candles, see a live band with the computed move, release, ask agents about it.
  const [brush, setBrush] = useState<{ a: number; b: number; dragging: boolean } | null>(null)
  useEffect(() => {
    if (!brush || brush.dragging) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation() // Esc clears the brush, not "stop all agents"
      setBrush(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [brush])
  // First draw is an explanation (once per data ref): candles sweep in left→right with
  // shrinking gaps, then flags drop, the range fades in and its label lands.
  const intro = useFirstTime(`chart:${boardId}:${block.ref}`)
  const hotN = useHot(boardId)
  const fx = (cls: string, delay: number) => (intro ? { className: cls, style: { '--d': `${delay}ms` } as CSSProperties } : {})
  const SWEEP = 520

  const m = useMemo(() => {
    const candles = rows.map((r) => ({
      date: String(r.date),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: Number(r.volume),
    })) as Candle[]
    const lastDate = candles.at(-1)?.date ?? ''
    const extra = block.suspended.filter((d) => d > lastDate).toSorted()
    const slots = candles.length + extra.length
    const slot = (PLOT_R - 8) / Math.max(slots, 1)
    const xOf = (i: number) => 8 + slot * i + slot / 2
    const dateIndex = new Map<string, number>()
    candles.forEach((c, i) => dateIndex.set(c.date, i))
    extra.forEach((d, i) => dateIndex.set(d, candles.length + i))

    const lo = Math.min(...candles.map((c) => c.low))
    const hi = Math.max(...candles.map((c) => c.high))
    const step = niceStep(hi - lo)
    const dMin = Math.floor(lo / step) * step
    const dMax = Math.ceil(hi / step) * step
    const yOf = (p: number) => P_BOT - ((p - dMin) / (dMax - dMin || 1)) * (P_BOT - P_TOP)
    const ticks: number[] = []
    for (let t = dMin; t <= dMax + 1e-9; t += step) ticks.push(t)
    const vMax = Math.max(...candles.map((c) => c.volume), 1)
    const bodyW = Math.max(3, Math.min(9, slot * 0.55))
    const xEvery = Math.max(1, Math.round(slots / 5))
    return { candles, extra, slot, xOf, yOf, ticks, vMax, bodyW, dateIndex, xEvery }
  }, [rows, block.suspended])

  const { candles, slot, xOf, yOf, ticks, bodyW, dateIndex, xEvery } = m
  if (!candles.length) return <p className="muted">Data harga kosong.</p>

  const last = candles[candles.length - 1]
  const prev = candles[candles.length - 2] ?? last
  const lastChange = last.close - prev.close
  const nextSusp = m.extra[0]
  const markers = new Map(block.markers.map((mk) => [mk.date, mk.kind]))

  // Range label is computed from the data: change from the close before the range to its last close.
  let rangeBox: { x0: number; x1: number; label: string } | null = null
  if (block.range) {
    const s = dateIndex.get(block.range.start)
    const e = dateIndex.get(block.range.end)
    if (s !== undefined && e !== undefined) {
      const before = candles[Math.max(0, s - 1)].close
      const end = candles[Math.min(e, candles.length - 1)].close
      const n = block.markers.filter(
        (mk) => mk.kind === block.range?.label && mk.date >= block.range.start && mk.date <= block.range.end,
      ).length
      const kind = block.range.label === 'move' ? '' : `${block.range.label.toUpperCase()} ×${n} · `
      rangeBox = { x0: 8 + slot * s, x1: 8 + slot * (e + 1), label: `${kind}${pct(end / before - 1)}` }
    }
  }

  const h = hover !== null ? candles[hover] : null
  const hPrev = hover !== null && hover > 0 ? candles[hover - 1] : null
  const tagY = yOf(last.close)
  const hiddenTicks = new Set(ticks.filter((t) => Math.abs(yOf(t) - tagY) < 14 || (h && Math.abs(yOf(t) - yOf(h.close)) < 14)))

  const indexAt = (ev: React.PointerEvent<SVGSVGElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect()
    const x = ((ev.clientX - rect.left) / rect.width) * W
    return Math.floor((x - 8) / slot)
  }
  const onMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    const i = indexAt(ev)
    if (brush?.dragging) {
      setBrush({ ...brush, b: Math.max(0, Math.min(candles.length - 1, i)) })
      return
    }
    setHover(i >= 0 && i < candles.length ? i : null)
  }
  const onDown = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (ev.button !== 0) return
    const i = indexAt(ev)
    if (i < 0 || i >= candles.length) return
    ev.stopPropagation() // the chart is a surface you brush, not a handle to drag the frame
    ev.currentTarget.setPointerCapture(ev.pointerId)
    setHover(null)
    setBrush({ a: i, b: i, dragging: true })
  }
  const onUp = () => {
    if (!brush?.dragging) return
    setBrush(brush.a === brush.b ? null : { ...brush, dragging: false })
  }
  // live numbers for the brushed range, from the data: close before the range to the last close in it
  const sel = brush ? { lo: Math.min(brush.a, brush.b), hi: Math.max(brush.a, brush.b) } : null
  const selMove = sel ? candles[sel.hi].close / candles[Math.max(0, sel.lo - 1)].close - 1 : 0
  const selLabel = sel ? `${shortDate(candles[sel.lo].date)}–${shortDate(candles[sel.hi].date)} · ${pct(selMove)}` : ''
  const askRange = () => {
    if (!sel) return
    const sym = String(rows[0]?.symbol ?? '').toUpperCase()
    const from = candles[sel.lo].date
    const to = candles[sel.hi].date
    void boardStore(boardId).ask(
      `Kenapa ${sym ? `$${sym} ` : ''}bergerak ${pct(selMove)} pada ${shortDate(from)}–${shortDate(to)}?`,
      [`${frame?.title ?? 'Grafik'}: rentang ${from} sampai ${to}`],
      frame?.id,
    )
    setBrush(null)
  }

  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, height: 30 }}>
        <span style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em' }}>{price(last.close)}</span>
        <span
          className="num"
          style={{ fontWeight: 500, color: lastChange < 0 ? 'var(--down)' : lastChange > 0 ? 'var(--up)' : 'var(--ink-2)' }}
        >
          {signedInt(lastChange)} ({pct(last.close / prev.close - 1)})
        </span>
        <span className="num muted" style={{ fontSize: 12 }}>
          Penutupan {shortDate(last.date)}
          {nextSusp ? ` · disuspensi ${shortDate(nextSusp)}` : ''}
        </span>
      </div>
      <svg
        role="img"
        aria-label={`Harga ${shortDate(candles[0].date)} sampai ${shortDate(last.date)}: dari ${price(candles[0].close)} ke ${price(last.close)}, tertinggi ${price(Math.max(...candles.map((c) => c.high)))}`}
        viewBox={`0 0 ${W} 248`}
        style={{
          width: '100%',
          height: 'auto',
          display: 'block',
          overflow: 'visible',
          touchAction: 'none',
          cursor: brush?.dragging ? 'ew-resize' : 'crosshair',
        }}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onPointerCancel={() => setBrush(null)}
      >
        <defs>
          <pattern id={hatchId} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="5" stroke="#DDDDDA" strokeWidth="1.5" />
          </pattern>
        </defs>
        {ticks.map((t) => (
          <line key={t} x1={8} x2={PLOT_R} y1={yOf(t)} y2={yOf(t)} stroke="#F1F1F0" />
        ))}
        <line x1={8} x2={PLOT_R} y1={178} y2={178} stroke="#E9E9E7" />
        <line x1={8} x2={PLOT_R} y1={V_BOT + 0.5} y2={V_BOT + 0.5} stroke="#E2E2E0" />
        <g fontFamily="var(--mono)" fontSize="10" fill="var(--ink-3)" textAnchor="end">
          {ticks
            .filter((t) => !hiddenTicks.has(t))
            .map((t) => (
              <text key={t} x={W - 2} y={yOf(t) + 3.5}>
                {price(t)}
              </text>
            ))}
          <text x={W - 2} y={V_TOP + 28}>
            lot
          </text>
        </g>
        <g fontSize="10.5" fill="var(--ink-3)">
          {candles.map((c, i) =>
            i % xEvery === 0 && i < candles.length - 1 ? (
              <text key={c.date} x={xOf(i)} y={AX_Y} textAnchor={i === 0 ? 'start' : 'middle'} dx={i === 0 ? -slot / 2 + 2 : 0}>
                {shortDate(c.date)}
              </text>
            ) : null,
          )}
        </g>
        {block.suspended.map((d) => {
          const i = dateIndex.get(d)
          return i === undefined ? null : (
            <rect key={d} x={8 + slot * i} y={P_TOP} width={slot} height={V_BOT - P_TOP} fill={`url(#${hatchId})`} />
          )
        })}
        {block.events.map((ev) => {
          const i = dateIndex.get(ev.date)
          return i === undefined || hotN !== ev.n ? null : (
            <rect key={`hot-${ev.n}`} x={8 + slot * i} y={P_TOP} width={slot} height={V_BOT - P_TOP} fill="rgba(0,107,205,0.1)" />
          )
        })}
        {rangeBox && (
          <g {...fx('rm-fade', SWEEP + 80)}>
            <rect x={rangeBox.x0} y={P_TOP} width={rangeBox.x1 - rangeBox.x0} height={V_BOT - P_TOP} fill="rgba(0,107,205,0.06)" />
            <line x1={rangeBox.x0} x2={rangeBox.x0} y1={P_TOP} y2={V_BOT} stroke="var(--accent)" />
            <line x1={rangeBox.x1} x2={rangeBox.x1} y1={P_TOP} y2={V_BOT} stroke="var(--accent)" />
            <rect x={rangeBox.x0 - 2} y={80} width={4} height={16} rx={2} fill="#fff" stroke="var(--accent)" />
            <rect x={rangeBox.x1 - 2} y={80} width={4} height={16} rx={2} fill="#fff" stroke="var(--accent)" />
          </g>
        )}
        {candles.map((c, i) => {
          const up = c.close >= c.open
          const col = up ? 'var(--up)' : 'var(--down)'
          const x = xOf(i)
          const top = yOf(Math.max(c.open, c.close))
          const bh = Math.max(1.5, yOf(Math.min(c.open, c.close)) - top)
          const vh = (c.volume / m.vMax) * (V_BOT - V_TOP - 4)
          return (
            <g key={c.date} opacity={hover !== null && hover !== i ? 0.55 : 1} {...fx('rm-candle', waveDelay(i, candles.length, SWEEP))}>
              <line x1={x} x2={x} y1={yOf(c.high)} y2={yOf(c.low)} stroke={col} />
              <rect x={x - bodyW / 2} y={top} width={bodyW} height={bh} rx={1.5} fill={col} />
              <rect x={x - bodyW / 2} y={V_BOT - vh} width={bodyW} height={vh} rx={1.5} fill={col} opacity={0.32} />
              {markers.get(c.date) === 'ara' && (
                <path
                  d={`M${x} ${yOf(c.low) + 5} l3.8 6 h-7.6 Z`}
                  fill="var(--up)"
                  {...fx('rm-pop', waveDelay(i, candles.length, SWEEP) + 220)}
                />
              )}
            </g>
          )
        })}
        {(() => {
          const first = block.markers.find((mk) => mk.kind === 'ara')
          const i = first ? dateIndex.get(first.date) : undefined
          if (i === undefined || !first) return null
          return (
            <text
              x={xOf(i) + 6}
              y={yOf(candles[i].low) + 11}
              fontSize="9.5"
              fontWeight="500"
              fill="var(--ink-2)"
              {...fx('rm-fade', waveDelay(i, candles.length, SWEEP) + 260)}
            >
              ARA
            </text>
          )
        })()}
        {block.events.map((ev) => {
          const i = dateIndex.get(ev.date)
          if (i === undefined) return null
          const x = xOf(i)
          const c = candles[i]
          const isHot = hotN === ev.n
          return (
            <g
              key={ev.n}
              {...fx('rm-flag', SWEEP + 40 + (ev.n - 1) * 60)}
              onPointerEnter={() => setHot(boardId, ev.n)}
              onPointerLeave={() => setHot(boardId, null)}
              style={{ ...fx('rm-flag', SWEEP + 40 + (ev.n - 1) * 60).style, cursor: 'default' }}
            >
              <line x1={x} x2={x} y1={15} y2={c ? Math.max(15, yOf(c.high) - 2) : 22} stroke={isHot ? 'var(--accent)' : '#C9CACF'} />
              <rect
                x={x - 6}
                y={2}
                width={12}
                height={13}
                rx={3}
                fill={isHot ? 'var(--accent)' : 'var(--ink)'}
                style={{
                  transformBox: 'fill-box',
                  transformOrigin: '50% 100%',
                  transform: isHot ? 'scale(1.2)' : 'none',
                  transition: 'transform 150ms var(--ease-out), fill 150ms ease',
                }}
              />
              <text x={x} y={11.6} fontSize="9" fontWeight="600" fill="#fff" textAnchor="middle">
                {ev.n}
              </text>
            </g>
          )
        })}
        {rangeBox && (
          <g {...fx('rm-pop', SWEEP + 200)}>
            <rect
              x={(rangeBox.x0 + rangeBox.x1) / 2 - (rangeBox.label.length * 5.6 + 14) / 2}
              y={130}
              width={rangeBox.label.length * 5.6 + 14}
              height={17}
              rx={4}
              fill="var(--accent)"
            />
            <text x={(rangeBox.x0 + rangeBox.x1) / 2} y={142} fontSize="10" fontWeight="600" fill="#fff" textAnchor="middle">
              {rangeBox.label}
            </text>
          </g>
        )}
        <g {...fx('rm-slide-in-left', SWEEP + 120)}>
          <line
            x1={xOf(candles.length - 1) + bodyW / 2}
            x2={PLOT_R + 1}
            y1={tagY}
            y2={tagY}
            stroke={lastChange < 0 ? 'var(--down)' : 'var(--up)'}
            opacity={0.5}
          />
          <rect x={PLOT_R + 2} y={tagY - 7} width={38} height={14} rx={3} fill={lastChange < 0 ? 'var(--down)' : 'var(--up)'} />
          <text x={PLOT_R + 21} y={tagY + 3.5} fontFamily="var(--mono)" fontSize="10" fontWeight="500" fill="#fff" textAnchor="middle">
            {price(last.close)}
          </text>
        </g>
        {sel && (
          <g pointerEvents="none">
            <rect x={8 + slot * sel.lo} y={P_TOP} width={slot * (sel.hi - sel.lo + 1)} height={V_BOT - P_TOP} fill="rgba(0,107,205,0.12)" />
            <line x1={8 + slot * sel.lo} x2={8 + slot * sel.lo} y1={P_TOP} y2={V_BOT} stroke="var(--accent)" strokeWidth={1.5} />
            <line
              x1={8 + slot * (sel.hi + 1)}
              x2={8 + slot * (sel.hi + 1)}
              y1={P_TOP}
              y2={V_BOT}
              stroke="var(--accent)"
              strokeWidth={1.5}
            />
            {brush?.dragging && (
              <g>
                <rect
                  x={8 + slot * ((sel.lo + sel.hi + 1) / 2) - (selLabel.length * 5.6 + 14) / 2}
                  y={P_TOP + 4}
                  width={selLabel.length * 5.6 + 14}
                  height={17}
                  rx={4}
                  fill="var(--ink)"
                />
                <text
                  x={8 + slot * ((sel.lo + sel.hi + 1) / 2)}
                  y={P_TOP + 16}
                  fontSize="10"
                  fontWeight="600"
                  fill="#fff"
                  textAnchor="middle"
                >
                  {selLabel}
                </text>
              </g>
            )}
          </g>
        )}
        {h && hover !== null && (
          <g pointerEvents="none">
            <line x1={xOf(hover)} x2={xOf(hover)} y1={P_TOP} y2={V_BOT} stroke="var(--ink)" opacity={0.4} />
            <line x1={8} x2={PLOT_R} y1={yOf(h.close)} y2={yOf(h.close)} stroke="var(--ink)" opacity={0.4} />
            <rect x={PLOT_R + 2} y={yOf(h.close) - 7} width={38} height={14} rx={3} fill="var(--ink)" />
            <text
              x={PLOT_R + 21}
              y={yOf(h.close) + 3.5}
              fontFamily="var(--mono)"
              fontSize="10"
              fontWeight="500"
              fill="#fff"
              textAnchor="middle"
            >
              {price(h.close)}
            </text>
            <rect x={xOf(hover) - 23} y={231} width={46} height={15} rx={3} fill="var(--ink)" />
            <text x={xOf(hover)} y={241.6} fontSize="10.5" fontWeight="500" fill="#fff" textAnchor="middle">
              {shortDate(h.date)}
            </text>
          </g>
        )}
      </svg>
      {sel && !brush?.dragging && (
        <div
          className="rm-brush-chip"
          style={{ left: `${((8 + slot * ((sel.lo + sel.hi + 1) / 2)) / W) * 100}%`, top: 34 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span className="num" style={{ color: selMove < 0 ? 'var(--down)' : 'var(--up)', fontWeight: 500 }}>
            {selLabel}
          </span>
          <button type="button" className="btn-primary" style={{ height: 26 }} onClick={askRange}>
            Tanya agen
          </button>
          <button
            type="button"
            className="ghost icon-btn"
            aria-label="Batal"
            style={{ height: 26, width: 26 }}
            onClick={() => setBrush(null)}
          >
            <svg
              width="9"
              height="9"
              viewBox="0 0 10 10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M2 2 L8 8" />
              <path d="M8 2 L2 8" />
            </svg>
          </button>
        </div>
      )}
      {h && (
        <div
          className="num"
          style={{
            position: 'absolute',
            left: 12,
            top: 42,
            display: 'flex',
            flexWrap: 'wrap',
            gap: '2px 10px',
            maxWidth: 300,
            fontSize: 11.5,
            color: 'var(--ink-3)',
            pointerEvents: 'none',
          }}
        >
          <span style={{ color: 'var(--ink)', fontWeight: 500 }}>{dayDate(h.date)}</span>
          <span>
            B <span style={{ color: 'var(--ink)' }}>{price(h.open)}</span>
          </span>
          <span>
            T <span style={{ color: 'var(--ink)' }}>{price(h.high)}</span>
          </span>
          <span>
            R <span style={{ color: 'var(--ink)' }}>{price(h.low)}</span>
          </span>
          <span>
            P <span style={{ color: 'var(--ink)' }}>{price(h.close)}</span>
          </span>
          {hPrev && (
            <span style={{ color: h.close >= hPrev.close ? 'var(--up)' : 'var(--down)', fontWeight: 500 }}>
              {pct(h.close / hPrev.close - 1)}
              {markers.get(h.date) ? ` · ${markers.get(h.date)?.toUpperCase()}` : ''}
            </span>
          )}
          <span>
            Vol <span style={{ color: 'var(--ink)' }}>{lot(h.volume)}</span>
          </span>
        </div>
      )}
    </div>
  )
}
