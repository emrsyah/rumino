import { type CSSProperties, useState } from 'react'
import type { BlockOf } from '#/harness/blocks'
import type { Row } from '#/harness/data/sources'
import { lot, num, pct, price, rupiah, share, shortDate } from '#/lib/format'
import { type NewsItem, type RecordItem, type TipLine, fieldLabel, frameOf, openRecord, recordHandlers, rowLines, showTip } from './Detail'

// Renderers for live-data blocks: line, columns, bar-list, table, composition, news-list.
// Every number is formatted through lib/format; axes carry just enough labels to read values.

type ValueFormat = 'price' | 'pct' | 'share' | 'num' | 'rupiah' | 'lot'

export const fmtBy: Record<ValueFormat, (n: number) => string> = { price, pct: (n) => pct(n), share, num, rupiah, lot }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const ISO = /^\d{4}-\d{2}-\d{2}/

/** "2026-08-31" → "31 Agu 2026" (tables need the year; axes use shortDate). */
function fullDate(s: string): string {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/** An x value as an axis label: dates short, years as-is. */
function xLabel(v: Row[keyof Row]): string {
  const s = String(v ?? '')
  return ISO.test(s) ? shortDate(s.slice(0, 10)) : s
}

/** Rows ordered along x when x is a date or a year; otherwise as given. */
function alongX(rows: Row[], x: string): Row[] {
  const ordered = rows.every((r) => ISO.test(String(r[x])) || typeof r[x] === 'number')
  return ordered ? rows.toSorted((a, b) => String(a[x]).localeCompare(String(b[x]), 'en', { numeric: true })) : rows
}

const n = (v: Row[keyof Row]) => (typeof v === 'number' ? v : Number(v))

/** Labels as people read them: "BBCA.JK" → "BBCA". */
const label = (v: Row[keyof Row]) => String(v ?? '').replace(/\.JK$/i, '')

function Title({ text, note }: { text?: string; note?: string }) {
  if (!text && !note) return null
  return (
    <div className="muted" style={{ display: 'flex', gap: 8, fontSize: 12, marginBottom: 2 }}>
      {text && <span>{text}</span>}
      {note && <span style={{ marginLeft: 'auto' }}>{note}</span>}
    </div>
  )
}

const W = 376
const GUTTER = 64 // right side: value labels

/** A tooltip heading for an x value: dates in full, anything else as it is. */
const tipTitle = (v: Row[keyof Row]) => {
  const s = String(v ?? '')
  return ISO.test(s) ? fullDate(s) : s
}

/** A day (or period) on a chart as a full record: its date, the value shown, then every field. */
function pointRecord(r: Row, x: string, y: string, value: string, opts: { title?: string; source?: string }): RecordItem {
  const xv = String(r[x] ?? '')
  return {
    title: ISO.test(xv) ? fullDate(xv) : xv,
    subtitle: opts.title,
    key: [{ label: fieldLabel(y), value }],
    lines: rowLines(r, [x, y]),
    source: opts.source,
  }
}

/**
 * Scrubbing a chart: the point under the pointer is highlighted and described in a tooltip;
 * a click opens its full record. Mouse only for the hover part; a tap still opens the record.
 */
export function useScrub(
  viewWidth: number,
  len: number,
  indexAt: (x: number) => number,
  describe: (i: number) => { title: string; lines: TipLine[]; items?: NewsItem[] },
  record: (i: number) => RecordItem,
) {
  const [hover, setHover] = useState<number | null>(null)
  const at = (e: React.PointerEvent<Element> | React.MouseEvent<Element>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * viewWidth
    return Math.max(0, Math.min(len - 1, indexAt(x)))
  }
  return [
    hover,
    {
      onPointerMove: (e: React.PointerEvent<SVGSVGElement>) => {
        if (e.pointerType !== 'mouse' || !len) return
        const i = at(e)
        setHover(i)
        showTip({ x: e.clientX, y: e.clientY, ...describe(i) }, e.currentTarget)
      },
      onPointerLeave: () => {
        setHover(null)
        showTip(null)
      },
      // the canvas would start dragging the frame; on a chart, a press opens the point instead
      onPointerDown: (e: React.PointerEvent<SVGSVGElement>) => e.stopPropagation(),
      onClick: (e: React.MouseEvent<SVGSVGElement>) => {
        if (!len) return
        showTip(null)
        openRecord(record(at(e)), e.clientX, e.clientY, frameOf(e.currentTarget), e.currentTarget)
      },
      style: { cursor: 'crosshair' } as CSSProperties,
    },
  ] as const
}
const AXIS = { fontSize: 10.5, fill: 'var(--ink-3)', fontFamily: 'var(--font)', fontVariantNumeric: 'tabular-nums' } as CSSProperties

// ---------------------------------------------------------------------------
// line: one series, with last / max / min labelled in the right gutter
// ---------------------------------------------------------------------------

export function LineChart({ block, rows, source }: { block: BlockOf<'line'>; rows: Row[]; source?: string }) {
  const data = alongX(rows, block.x).filter((r) => Number.isFinite(n(r[block.y])))
  const f = fmtBy[block.format] ?? num
  const ys = data.map((r) => n(r[block.y]))
  const pw = W - GUTTER
  const [hover, scrub] = useScrub(
    W,
    data.length,
    (x) => Math.round((x / pw) * (data.length - 1)),
    (i) => {
      const lines: TipLine[] = [{ label: block.title ?? fieldLabel(block.y), value: f(ys[i]) }]
      if (i > 0 && ys[i - 1]) {
        const d = ys[i] / ys[i - 1] - 1
        lines.push({ label: 'vs sebelumnya', value: pct(d), tone: d >= 0 ? 'up' : 'down' })
      }
      if (i > 0 && ys[0]) {
        const d = ys[i] / ys[0] - 1
        lines.push({ label: 'vs awal', value: pct(d), tone: d >= 0 ? 'up' : 'down' })
      }
      return { title: tipTitle(data[i][block.x]), lines }
    },
    (i) => pointRecord(data[i], block.x, block.y, f(ys[i]), { title: block.title, source }),
  )
  if (data.length < 2) return <p className="muted">Data kurang untuk grafik.</p>
  const H = 140
  let lo = Math.min(...ys)
  let hi = Math.max(...ys)
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1]
  const X = (i: number) => (i / (data.length - 1)) * pw
  const Y = (v: number) => 8 + (1 - (v - lo) / (hi - lo)) * (H - 30)
  const pts = ys.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`)
  const last = ys[ys.length - 1]
  const up = last >= ys[0]
  const stroke = up ? 'var(--up)' : 'var(--down)'
  const zero = lo < 0 && hi > 0 ? Y(0) : undefined
  const labels = [
    { v: hi, y: Y(hi), k: 'max' },
    { v: lo, y: Y(lo), k: 'min' },
    { v: last, y: Y(last), k: 'last' },
  ]
    // keep the last value; drop max/min when they'd collide with it
    .filter((l, _, all) => l.k === 'last' || Math.abs(l.y - all[2].y) > 14)
  return (
    <div>
      <Title text={block.title} />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${block.title ?? block.y}: dari ${f(ys[0])} ke ${f(last)}, tertinggi ${f(hi)}, terendah ${f(lo)}`}
        {...scrub}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible', ...scrub.style }}
      >
        {/* transparent hit area so the whole plot scrubs, not just the line */}
        <rect x={0} y={0} width={pw} height={H} fill="transparent" />
        {zero !== undefined && <line x1={0} x2={pw} y1={zero} y2={zero} stroke="var(--ink-4)" strokeDasharray="2 3" />}
        <polygon points={`0,${H - 22} ${pts.join(' ')} ${pw},${H - 22}`} fill={stroke} opacity={0.07} />
        <polyline points={pts.join(' ')} fill="none" stroke={stroke} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={X(data.length - 1)} cy={Y(last)} r={3} fill={stroke} />
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={X(hover)} x2={X(hover)} y1={4} y2={H - 22} stroke="var(--ink-3)" strokeDasharray="2 2" />
            <circle cx={X(hover)} cy={Y(ys[hover])} r={4} fill="var(--surface)" stroke={stroke} strokeWidth={2} />
          </g>
        )}
        {labels.map((l) => (
          <text
            key={l.k}
            x={pw + 8}
            y={l.y + 3.5}
            style={{ ...AXIS, fill: l.k === 'last' ? 'var(--ink)' : AXIS.fill, fontWeight: l.k === 'last' ? 600 : 400 }}
          >
            {f(l.v)}
          </text>
        ))}
        <text x={0} y={H - 4} style={AXIS}>
          {xLabel(data[0][block.x])}
        </text>
        <text x={pw} y={H - 4} textAnchor="end" style={AXIS}>
          {xLabel(data[data.length - 1][block.x])}
        </text>
      </svg>
    </div>
  )
}

// ---------------------------------------------------------------------------
// columns: per-period values; signed data diverges around a zero line
// ---------------------------------------------------------------------------

export function Columns({ block, rows, source }: { block: BlockOf<'columns'>; rows: Row[]; source?: string }) {
  const data = alongX(rows, block.x).filter((r) => Number.isFinite(n(r[block.y])))
  const f = fmtBy[block.format] ?? num
  const ys = data.map((r) => n(r[block.y]))
  const pw = W - GUTTER
  const slot = pw / Math.max(1, data.length)
  const signed = ys.some((v) => v < 0)
  const [hover, scrub] = useScrub(
    W,
    data.length,
    (x) => Math.floor(x / slot),
    (i) => {
      const v = ys[i]
      const lines: TipLine[] = [
        { label: block.title ?? fieldLabel(block.y), value: f(v), tone: signed ? (v >= 0 ? 'up' : 'down') : undefined },
      ]
      // cumulative so far: what a run of days added up to
      if (signed && i > 0) {
        const sum = ys.slice(0, i + 1).reduce((a, b) => a + b, 0)
        lines.push({ label: 'Kumulatif', value: f(sum), tone: sum >= 0 ? 'up' : 'down' })
      }
      return { title: tipTitle(data[i][block.x]), lines }
    },
    (i) => pointRecord(data[i], block.x, block.y, f(ys[i]), { title: block.title, source }),
  )
  if (!data.length) return <p className="muted">Tidak ada data.</p>
  const H = 140
  const hi = Math.max(0, ...ys)
  const lo = Math.min(0, ...ys)
  const span = hi - lo || 1
  const top = 8
  const bottom = H - 22
  const Y = (v: number) => top + ((hi - v) / span) * (bottom - top)
  const bw = Math.max(2, Math.min(28, slot * 0.68))
  const zero = Y(0)
  const total = ys.reduce((a, b) => a + b, 0)
  const lastI = data.length - 1
  // label every column when few, else first and last
  const labelEvery = data.length <= 8
  return (
    <div>
      <Title text={block.title} note={signed ? `Total ${f(total)}` : undefined} />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${block.title ?? block.y}: ${data.map((r) => `${xLabel(r[block.x])} ${f(n(r[block.y]))}`).join(', ')}`}
        {...scrub}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible', ...scrub.style }}
      >
        <rect x={0} y={0} width={pw} height={H} fill="transparent" />
        {hover !== null && <rect x={hover * slot} y={2} width={slot} height={H - 22} rx={3} fill="var(--ink)" opacity={0.05} />}
        {data.map((r, i) => {
          const v = n(r[block.y])
          const y = Math.min(Y(v), zero)
          const h = Math.max(1, Math.abs(Y(v) - zero))
          const fill = signed ? (v < 0 ? 'var(--down)' : 'var(--up)') : i === lastI ? 'var(--ink)' : 'var(--ink-4)'
          return (
            <rect
              key={`${String(r[block.x])}-${i}`}
              x={i * slot + (slot - bw) / 2}
              y={y}
              width={bw}
              height={h}
              rx={Math.min(3, bw / 3)}
              fill={fill}
              opacity={hover === null || hover === i ? 1 : 0.55}
            />
          )
        })}
        <line x1={0} x2={pw} y1={zero} y2={zero} stroke="var(--ink-4)" />
        <text x={pw + 8} y={Y(hi) + 3.5} style={AXIS}>
          {f(hi)}
        </text>
        {signed && (
          <text x={pw + 8} y={Y(lo) + 3.5} style={AXIS}>
            {f(lo)}
          </text>
        )}
        {data.map((r, i) =>
          labelEvery || i === 0 || i === lastI ? (
            <text
              key={`x-${String(r[block.x])}-${i}`}
              x={labelEvery ? i * slot + slot / 2 : i === 0 ? 0 : pw}
              y={H - 4}
              textAnchor={labelEvery ? 'middle' : i === 0 ? 'start' : 'end'}
              style={AXIS}
            >
              {xLabel(r[block.x])}
            </text>
          ) : null,
        )}
      </svg>
      {!labelEvery || signed ? null : (
        <div className="num" style={{ display: 'flex', justifyContent: 'flex-end', fontSize: 12, marginTop: 2 }}>
          Terakhir&nbsp;<strong style={{ fontWeight: 600 }}>{f(ys[lastI])}</strong>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// bar-list: ranked bars; signed values diverge from a centre line
// ---------------------------------------------------------------------------

export function BarList({ block, rows, source }: { block: BlockOf<'bar-list'>; rows: Row[]; source?: string }) {
  let list = rows.filter((r) => !block.filter || r[block.filter.field] === block.filter.equals)
  const val = (r: Row) => n(r[block.value]) || 0
  if (block.sort === 'desc') list = list.toSorted((a, b) => val(b) - val(a))
  if (block.sort === 'asc') list = list.toSorted((a, b) => val(a) - val(b))
  if (block.sort === 'abs') list = list.toSorted((a, b) => Math.abs(val(b)) - Math.abs(val(a)))
  list = list.slice(0, block.limit)
  const f = fmtBy[block.format as ValueFormat] ?? num
  const signed = list.some((r) => val(r) < 0)
  const max = Math.max(...list.map((r) => Math.abs(val(r))), 1e-9)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <Title text={block.title} note={block.note} />
      {list.map((r, i) => {
        const v = val(r)
        const w = `${(Math.abs(v) / max) * (signed ? 50 : 100)}%`
        const color = signed ? (v < 0 ? 'var(--down)' : 'var(--up)') : ['var(--ink)', 'var(--ink-3)', 'var(--ink-4)'][Math.min(i, 2)]
        return (
          <div
            key={`${String(r[block.label])}-${i}`}
            className="rm-row"
            {...recordHandlers({
              title: label(r[block.label]),
              subtitle: [block.title, `peringkat ${i + 1} dari ${list.length}`].filter(Boolean).join(' · '),
              key: [
                { label: fieldLabel(block.value), value: f(v), tone: signed ? (v < 0 ? 'down' : 'up') : undefined },
                { label: 'Porsi dari terbesar', value: share(Math.abs(v) / max) },
              ],
              lines: rowLines(r, [block.label, block.value]),
              source,
            })}
            style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 112px) 1fr auto', alignItems: 'center', gap: 8, fontSize: 12.5 }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={label(r[block.label])}>
              {label(r[block.label])}
              {block.sub && r[block.sub] != null ? <span className="muted"> · {String(r[block.sub])}</span> : null}
            </span>
            <span style={{ position: 'relative', height: 6 }}>
              {signed && <span style={{ position: 'absolute', left: '50%', top: -3, bottom: -3, width: 1, background: 'var(--ink-4)' }} />}
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  height: 6,
                  borderRadius: 3,
                  background: color,
                  width: w,
                  ...(signed ? (v < 0 ? { right: '50%' } : { left: '50%' }) : { left: 0 }),
                }}
              />
            </span>
            <span className="num" style={{ textAlign: 'right', minWidth: 52, color: signed ? color : undefined }}>
              {f(v)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// table
// ---------------------------------------------------------------------------

function cell(v: Row[keyof Row], format: BlockOf<'table'>['columns'][number]['format']): string {
  if (v === null || v === undefined || v === '') return '–'
  if (format === 'text') return label(v)
  if (format === 'date') return ISO.test(String(v)) ? fullDate(String(v)) : String(v)
  const x = n(v)
  return Number.isFinite(x) ? fmtBy[format](x) : String(v)
}

export function Table({ block, rows, source }: { block: BlockOf<'table'>; rows: Row[]; source?: string }) {
  let list = rows
  if (block.sort) {
    const { field, desc } = block.sort
    list = list.toSorted((a, b) => {
      const av = a[field]
      const bv = b[field]
      const c =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av ?? '').localeCompare(String(bv ?? ''), 'en', { numeric: true })
      return desc ? -c : c
    })
  }
  list = list.slice(0, block.limit)
  const numeric = (c: BlockOf<'table'>['columns'][number]) => c.format !== 'text' && c.format !== 'date'
  const hl = block.highlight
  return (
    <div style={{ minWidth: 0 }}>
      <Title text={block.title} />
      <table className="rm-table">
        <thead>
          <tr>
            {block.columns.map((c) => (
              <th key={c.field} style={{ textAlign: numeric(c) ? 'right' : 'left' }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((r, i) => {
            const mark = hl && String(r[hl.field]) === String(hl.equals)
            return (
              <tr
                key={`${String(r[block.columns[0].field])}-${i}`}
                data-hl={mark || undefined}
                {...recordHandlers({
                  title: cell(r[block.columns[0].field], block.columns[0].format),
                  subtitle: block.title,
                  key: block.columns.slice(1).map((c) => ({ label: c.label, value: cell(r[c.field], c.format) })),
                  lines: rowLines(
                    r,
                    block.columns.map((c) => c.field),
                  ),
                  source,
                })}
              >
                {block.columns.map((c, ci) => {
                  const text = cell(r[c.field], c.format)
                  return (
                    <td
                      key={c.field}
                      className={numeric(c) ? 'num' : undefined}
                      style={{ textAlign: numeric(c) ? 'right' : 'left' }}
                      title={ci === 0 ? text : undefined}
                    >
                      {text}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// composition: parts of one row as a stacked bar with a legend
// ---------------------------------------------------------------------------

// Series colours: distinct in hue and lightness, none of them red/green (those mean down/up here).
export const SERIES = ['#1f2a44', '#006bcd', '#7fb2ea', '#8e6bd1', '#e0782c', '#f2c08a', '#5f6b7a', '#c4c7cf']

function pickRow(rows: Row[], sel: string): Row | undefined {
  if (sel === 'first') return rows[0]
  if (sel === 'last') return rows[rows.length - 1]
  if (/^\d+$/.test(sel)) return rows[Number(sel)]
  if (ISO.test(sel)) return rows.find((r) => String(r.date ?? '').startsWith(sel))
  return rows[rows.length - 1]
}

export function Composition({ block, rows, source }: { block: BlockOf<'composition'>; rows: Row[]; source?: string }) {
  const row = pickRow(rows, block.row)
  if (!row) return <p className="muted">Baris tidak ditemukan.</p>
  const parts = block.parts.map((p, i) => ({ ...p, v: Math.max(0, n(row[p.field]) || 0), color: SERIES[i % SERIES.length] }))
  const total = parts.reduce((a, p) => a + p.v, 0) || 1
  const f = block.format ? fmtBy[block.format] : undefined
  const asOf = typeof row.date === 'string' ? fullDate(row.date) : undefined
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Title text={block.title} note={asOf ? `per ${asOf}` : undefined} />
      {/* the legend below carries the same numbers as text, so the bar itself stays decorative */}
      <div aria-hidden="true" style={{ display: 'flex', height: 10, gap: 2, borderRadius: 5, overflow: 'hidden' }}>
        {parts
          .filter((p) => p.v > 0)
          .map((p) => (
            <span
              key={p.field}
              title={`${p.label}: ${share(p.v / total)}`}
              style={{ width: `${(p.v / total) * 100}%`, minWidth: 2, background: p.color }}
            />
          ))}
      </div>
      {/* values shown too: one part per line, so label, share and value never squeeze each other */}
      <div
        style={{ display: 'grid', gridTemplateColumns: f ? '1fr' : 'repeat(2, minmax(0, 1fr))', columnGap: 12, rowGap: 4, fontSize: 12 }}
      >
        {parts.map((p) => (
          <div
            key={p.field}
            className="rm-row"
            {...recordHandlers({
              title: p.label,
              subtitle: [block.title, asOf && `per ${asOf}`].filter(Boolean).join(' · '),
              key: [{ label: 'Porsi', value: share(p.v / total) }, ...(f ? [{ label: 'Nilai', value: f(p.v) }] : [])],
              lines: parts.map((q) => ({ label: q.label, value: `${share(q.v / total)}${f ? ` · ${f(q.v)}` : ''}` })),
              source,
            })}
            style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}
          >
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: p.color, flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{p.label}</span>
            <span className="num" style={{ marginLeft: 'auto', fontWeight: 500 }}>
              {share(p.v / total)}
            </span>
            {f && (
              <span className="num muted" style={{ fontSize: 11 }}>
                {f(p.v)}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// news / filings
// ---------------------------------------------------------------------------

function host(s: string): string {
  try {
    return new URL(s).hostname.replace(/^www\./, '')
  } catch {
    return s
  }
}

/** Kept in fetched order: candlestick event flags are numbered by position in this list. */
export function newsRows(rows: Row[], limit: number) {
  return rows
    .map((r) => ({
      r,
      date: String(r.date ?? r.timestamp ?? '').slice(0, 10),
      source: r.source ? host(String(r.source)) : '',
      tag: typeof r.tags === 'string' ? r.tags.split(', ')[0] : typeof r.transaction_type === 'string' ? r.transaction_type : '',
    }))
    .slice(0, limit)
}

export { fullDate, xLabel }
