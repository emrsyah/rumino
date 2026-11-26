import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Row } from '#/harness/data/sources'
import { longDate, num, pct, price, rupiah, share } from '#/lib/format'

// One floating layer for the whole board: a hover peek, a chart tooltip, or an opened detail panel,
// for a news item or any data row (a table row, a bar, a column, a day on a chart).
// It lives outside the canvas (fixed to the window), so frames never clip it and scrolling inside it
// never zooms the board. Only one thing shows at a time.

export interface NewsItem {
  n?: number
  title: string
  body?: string
  url?: string
  host?: string
  thumbnail?: string
  date?: string
  tags: string[]
  symbols?: string
  /** price move on the trading day the news landed on, and over three trading days */
  move?: { d1?: number; d3?: number }
}

export interface TipLine {
  label: string
  value: string
  tone?: 'up' | 'down'
}

/** Any data row: what it is, the numbers that matter first, then every field. */
export interface RecordItem {
  title: string
  subtitle?: string
  /** the numbers this view is about (shown large) */
  key?: TipLine[]
  /** every field of the row, formatted */
  lines: TipLine[]
  /** tool the row came from, e.g. fetch-daily-price */
  source?: string
}

type Item = { news: NewsItem } | { record: RecordItem }

type Layer =
  | { kind: 'peek'; rect: DOMRect; item: Item }
  | { kind: 'open'; rect: DOMRect; item: Item }
  | { kind: 'tip'; x: number; y: number; title: string; lines: TipLine[]; items?: NewsItem[] }
  | null

let layer: Layer = null
const listeners = new Set<() => void>()
const set = (l: Layer) => {
  layer = l
  for (const f of listeners) f()
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

const ISO = /^\d{4}-\d{2}-\d{2}/

/** A news row (from fetch-news) as something the detail layer can show. */
export function newsItem(r: Row, extra: Partial<NewsItem> = {}): NewsItem {
  const url = typeof r.source === 'string' && /^https?:/.test(r.source) ? r.source : undefined
  const tags = typeof r.tags === 'string' ? r.tags.split(', ').filter(Boolean) : []
  return {
    title: String(r.title ?? r.holder_name ?? ''),
    body: typeof r.body === 'string' ? r.body : undefined,
    url,
    host: url ? host(url) : undefined,
    thumbnail: typeof r.thumbnail === 'string' && /^https?:/.test(r.thumbnail) ? r.thumbnail : undefined,
    date: String(r.date ?? r.timestamp ?? '').slice(0, 10) || undefined,
    tags,
    symbols: typeof r.symbols === 'string' ? r.symbols.replaceAll('.JK', '') : undefined,
    ...extra,
  }
}

/** Sentiment Sectors puts in the tags (Bullish / Bearish / Neutral), if any. */
export function sentiment(tags: string[]): 'up' | 'down' | 'flat' | undefined {
  const t = tags.map((x) => x.toLowerCase())
  if (t.includes('bullish')) return 'up'
  if (t.includes('bearish')) return 'down'
  if (t.includes('neutral')) return 'flat'
  return undefined
}

// ---- formatting any field by what its name says it is --------------------------------------

/** "net_foreign_inflow" → "Net foreign inflow"; "overview.market_cap" → "Market cap". */
export function fieldLabel(key: string): string {
  const last = key.split('.').at(-1) ?? key
  const s = last.replaceAll('_', ' ').trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** A value formatted by its field name: prices, rupiah amounts, fractions, dates, counts. */
export function fieldValue(key: string, v: Row[keyof Row]): string {
  if (v === null || v === undefined || v === '') return '–'
  if (typeof v === 'string') return ISO.test(v) ? longDate(v.slice(0, 10)) : v.replace(/\.JK$/i, '')
  if (typeof v !== 'number' || !Number.isFinite(v)) return String(v)
  const k = key.toLowerCase().split('.').at(-1) ?? ''
  if (/(^|_)(year)$/.test(k)) return String(v)
  if (/(^|_)(open|high|low|close|price|last_close_price|eps)$/.test(k)) return price(v)
  if (/change|return|growth/.test(k) && Math.abs(v) < 5) return pct(v)
  if (/(pct|percent|percentage|yield|ratio|share$|share_)/.test(k) && Math.abs(v) <= 1.5) return share(v)
  if (/(idr|value|cap|revenue|earnings|income|assets|equity|cash|amount|inflow|outflow|net|pnl|dividend)/.test(k) && Math.abs(v) >= 1e5)
    return rupiah(v)
  return num(v)
}

/** Every field of a row as lines, the ones already shown first left out. */
export function rowLines(r: Row, skip: string[] = []): TipLine[] {
  return Object.entries(r)
    .filter(([k, v]) => !skip.includes(k) && v !== null && v !== undefined && v !== '' && typeof v !== 'object')
    .slice(0, 40)
    .map(([k, v]) => {
      const value = fieldValue(k, v)
      const tone = typeof v === 'number' && /change|net|inflow|return|growth/.test(k) ? (v >= 0 ? 'up' : 'down') : undefined
      return { label: fieldLabel(k), value, tone }
    })
}

// ---- handlers ------------------------------------------------------------------------------

let hoverTimer = 0
let leaveTimer = 0

function handlers(item: Item, name: string) {
  return {
    onPointerEnter: (e: React.PointerEvent<Element>) => {
      if (e.pointerType !== 'mouse') return
      window.clearTimeout(leaveTimer)
      window.clearTimeout(hoverTimer)
      if (layer?.kind === 'open') return
      const rect = e.currentTarget.getBoundingClientRect()
      // already peeking: follow instantly; the first peek waits a beat so sweeping across a list does not flicker
      hoverTimer = window.setTimeout(() => set({ kind: 'peek', rect, item }), layer?.kind === 'peek' ? 0 : 260)
    },
    onPointerLeave: () => {
      window.clearTimeout(hoverTimer)
      leaveTimer = window.setTimeout(() => layer?.kind === 'peek' && set(null), 120)
    },
    // the canvas would start a drag or selection on pointerdown; here a click opens the item
    onPointerDown: (e: React.PointerEvent<Element>) => e.stopPropagation(),
    onClick: (e: React.MouseEvent<Element>) => {
      // a pin inside a scrubbable chart opens itself, not the day under it
      e.stopPropagation()
      window.clearTimeout(hoverTimer)
      set({ kind: 'open', rect: e.currentTarget.getBoundingClientRect(), item })
    },
    onKeyDown: (e: React.KeyboardEvent<Element>) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      set({ kind: 'open', rect: e.currentTarget.getBoundingClientRect(), item })
    },
    role: 'button' as const,
    tabIndex: 0,
    'aria-label': `${name}. Buka detail`,
    'data-peekable': true,
  }
}

/** Hover for a peek, click (or Enter) for the full news item. */
export function newsHandlers(item: NewsItem) {
  return handlers({ news: item }, item.title)
}

/** Hover for a peek, click (or Enter) for every field of a data row. */
export function recordHandlers(rec: RecordItem) {
  return handlers({ record: rec }, rec.title)
}

/** Open a data row's detail at a screen point (charts: clicking a day or a bar). */
export function openRecord(rec: RecordItem, x: number, y: number) {
  set({ kind: 'open', rect: new DOMRect(x, y, 0, 0), item: { record: rec } })
}

/** A chart's hover tooltip at a screen point (null hides it). Never replaces an open panel. */
export function showTip(tip: { x: number; y: number; title: string; lines: TipLine[]; items?: NewsItem[] } | null) {
  if (layer?.kind === 'open' || (layer?.kind === 'peek' && tip)) return
  if (!tip && layer?.kind !== 'tip') return
  set(tip ? { kind: 'tip', ...tip } : null)
}

export function closeDetail() {
  set(null)
}

// ---- the layer ---------------------------------------------------------------------------------

/** Mounted once, outside the canvas. */
export function DetailLayer() {
  const l = useSyncExternalStore(
    subscribe,
    () => layer,
    () => null,
  )
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!l || l.kind !== 'open') return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && set(null)
    const outside = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return
      set(null)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', outside, true)
    // panning or zooming the board moves the item away from its panel
    window.addEventListener('wheel', outside, { capture: true, passive: true })
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('wheel', outside, true)
    }
  }, [l])
  if (!l) return null
  if (l.kind === 'tip') return <Tip x={l.x} y={l.y} title={l.title} lines={l.lines} items={l.items} />
  const open = l.kind === 'open'
  const news = 'news' in l.item ? l.item.news : undefined
  const record = 'record' in l.item ? l.item.record : undefined
  return (
    <Placed rect={l.rect} width={open ? (news ? 440 : 360) : news ? 320 : 280} refEl={ref} interactive={open}>
      {news && (open ? <NewsDetail item={news} /> : <NewsPeek item={news} />)}
      {record && <RecordView rec={record} open={open} />}
    </Placed>
  )
}

/** Beside the anchor (right if it fits, else left), kept inside the window. */
function Placed({
  rect,
  width,
  children,
  refEl,
  interactive,
}: {
  rect: DOMRect
  width: number
  children: ReactNode
  refEl: React.RefObject<HTMLDivElement | null>
  interactive: boolean
}) {
  const [h, setH] = useState(0)
  useLayoutEffect(() => {
    setH(refEl.current?.offsetHeight ?? 0)
  }, [refEl, rect, children])
  const vw = window.innerWidth
  const vh = window.innerHeight
  const right = rect.right + 10 + width < vw - 8
  const left = right ? rect.right + 10 : Math.max(8, rect.left - 10 - width)
  const top = Math.min(Math.max(8, rect.top - 8), Math.max(8, vh - h - 8))
  return (
    <div
      ref={refEl}
      className={`rm-detail${interactive ? ' is-open' : ''}`}
      role={interactive ? 'dialog' : 'tooltip'}
      aria-label={interactive ? 'Detail' : undefined}
      style={{ left, top, width, maxHeight: vh - 16, transformOrigin: right ? 'left top' : 'right top' }}
    >
      {children}
    </div>
  )
}

function Close() {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <button ref={ref} type="button" className="rm-detail-close" aria-label="Tutup" onClick={() => set(null)}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M3 3 L9 9 M9 3 L3 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </button>
  )
}

function Thumb({ src, ratio, alt }: { src?: string; ratio: string; alt: string }) {
  const [ok, setOk] = useState(true)
  if (!src || !ok) return null
  return (
    <div className="rm-thumb" style={{ aspectRatio: ratio }}>
      <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setOk(false)} />
    </div>
  )
}

function Tags({ item }: { item: NewsItem }) {
  const mood = sentiment(item.tags)
  const rest = item.tags.filter((t) => !['bullish', 'bearish', 'neutral'].includes(t.toLowerCase()))
  if (!mood && !rest.length) return null
  return (
    <div className="rm-tags">
      {mood && (
        <span className="rm-tag" data-mood={mood}>
          {mood === 'up' ? 'Sentimen positif' : mood === 'down' ? 'Sentimen negatif' : 'Sentimen netral'}
        </span>
      )}
      {rest.slice(0, 4).map((t) => (
        <span key={t} className="rm-tag">
          {t}
        </span>
      ))}
    </div>
  )
}

function Move({ move }: { move?: NewsItem['move'] }) {
  if (move?.d1 === undefined) return null
  const tone = (v: number) => (v >= 0 ? 'var(--up)' : 'var(--down)')
  return (
    <div className="rm-move">
      <span>
        Harga hari itu{' '}
        <b className="num" style={{ color: tone(move.d1) }}>
          {pct(move.d1)}
        </b>
      </span>
      {move.d3 !== undefined && (
        <span>
          3 hari bursa{' '}
          <b className="num" style={{ color: tone(move.d3) }}>
            {pct(move.d3)}
          </b>
        </span>
      )}
    </div>
  )
}

function Meta({ item }: { item: NewsItem }) {
  return (
    <div className="rm-detail-meta num">
      {item.n !== undefined && <span className="rm-pin">{item.n}</span>}
      {[item.date && longDate(item.date), item.host].filter(Boolean).join(' · ')}
    </div>
  )
}

function NewsPeek({ item }: { item: NewsItem }) {
  return (
    <div className="rm-detail-stack">
      <Thumb src={item.thumbnail} ratio="16 / 7" alt="" />
      <Meta item={item} />
      <div className="rm-detail-title rm-clamp-2">{item.title}</div>
      {item.body && <p className="rm-detail-body rm-clamp-3">{item.body}</p>}
      <Tags item={item} />
      <Move move={item.move} />
      <div className="rm-detail-hint">Klik untuk baca detail</div>
    </div>
  )
}

function NewsDetail({ item }: { item: NewsItem }) {
  return (
    <div className="rm-detail-stack" style={{ gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <Meta item={item} />
        <Close />
      </div>
      <Thumb src={item.thumbnail} ratio="16 / 9" alt={item.title} />
      <div className="rm-detail-title" style={{ fontSize: 15, lineHeight: '21px' }}>
        {item.title}
      </div>
      <Tags item={item} />
      <Move move={item.move} />
      {item.body ? (
        <p className="rm-detail-body rm-detail-scroll">{item.body}</p>
      ) : (
        <p className="rm-detail-body muted">Ringkasan tidak tersedia dari sumber data.</p>
      )}
      {item.symbols && <div className="rm-detail-meta">Emiten terkait: {item.symbols}</div>}
      {item.url && (
        <a className="rm-detail-link" href={item.url} target="_blank" rel="noopener noreferrer">
          Baca di {item.host ?? 'sumber'}
          <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M4 2 H10 V8 M10 2 L3 9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </a>
      )}
    </div>
  )
}

function Lines({ lines }: { lines: TipLine[] }) {
  return (
    <dl className="rm-fields">
      {lines.map((l) => (
        <div key={l.label}>
          <dt>{l.label}</dt>
          <dd className="num" style={l.tone ? { color: l.tone === 'up' ? 'var(--up)' : 'var(--down)' } : undefined}>
            {l.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function RecordView({ rec, open }: { rec: RecordItem; open: boolean }) {
  const lines = open ? rec.lines : rec.lines.slice(0, 6)
  return (
    <div className="rm-detail-stack">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
          <div className="rm-detail-title">{rec.title}</div>
          {rec.subtitle && <div className="rm-detail-meta">{rec.subtitle}</div>}
        </div>
        {open && <Close />}
      </div>
      {rec.key && rec.key.length > 0 && (
        <div className="rm-keys">
          {rec.key.map((k) => (
            <div key={k.label}>
              <span>{k.label}</span>
              <b className="num" style={k.tone ? { color: k.tone === 'up' ? 'var(--up)' : 'var(--down)' } : undefined}>
                {k.value}
              </b>
            </div>
          ))}
        </div>
      )}
      {lines.length > 0 && (open ? <div className="rm-detail-scroll">{<Lines lines={lines} />}</div> : <Lines lines={lines} />)}
      {open
        ? rec.source && <div className="rm-detail-meta mono">Sumber: {rec.source}</div>
        : rec.lines.length > 0 && (
            <div className="rm-detail-hint">
              {rec.lines.length > 6 ? `Klik untuk semua ${rec.lines.length} kolom` : 'Klik untuk buka detail'}
            </div>
          )}
    </div>
  )
}

function Tip({ x, y, title, lines, items }: { x: number; y: number; title: string; lines: TipLine[]; items?: NewsItem[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    if (ref.current) setSize({ w: ref.current.offsetWidth, h: ref.current.offsetHeight })
  }, [title, lines, items])
  // next to the pointer, flipped to stay on screen
  const left = x + 16 + size.w > window.innerWidth - 8 ? x - 16 - size.w : x + 16
  const top = Math.min(Math.max(8, y - size.h / 2), window.innerHeight - size.h - 8)
  return (
    <div ref={ref} className="rm-tip" role="tooltip" style={{ left, top }}>
      <div className="rm-tip-title num">{title}</div>
      {lines.map((l) => (
        <div key={l.label} className="rm-tip-line">
          <span>{l.label}</span>
          <b className="num" style={l.tone ? { color: l.tone === 'up' ? 'var(--up)' : 'var(--down)' } : undefined}>
            {l.value}
          </b>
        </div>
      ))}
      {items?.map((it) => (
        <div key={`${it.n}-${it.title}`} className="rm-tip-news">
          {it.n !== undefined && <span className="rm-pin">{it.n}</span>}
          <span className="rm-clamp-2">{it.title}</span>
        </div>
      ))}
    </div>
  )
}
