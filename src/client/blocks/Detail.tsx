import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Row } from '#/harness/data/sources'
import { longDate, num, pct, price, rupiah, share } from '#/lib/format'
import { useBoard } from '../store'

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

/**
 * What the panel points at on the board: an element (a row, a pin), or a point inside one (a day on
 * a chart, as fractions of its box). Read every frame, so the panel moves with the board.
 */
type Anchor = { el: Element; fx?: number; fy?: number }

const anchorRect = (a: Anchor): DOMRect | undefined => {
  if (!a.el.isConnected) return undefined
  const r = a.el.getBoundingClientRect()
  return a.fx === undefined || a.fy === undefined ? r : new DOMRect(r.left + a.fx * r.width, r.top + a.fy * r.height, 0, 0)
}

/** `frame`: the board frame the item lives in, so asking about it builds on that frame */
type Layer =
  | { kind: 'peek'; rect: DOMRect; item: Item; frame?: string; anchor?: Anchor }
  | { kind: 'open'; rect: DOMRect; item: Item; frame?: string; anchor?: Anchor }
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
  const s = last
    .replaceAll('_', ' ')
    .replace(/\bidr\b/i, '(Rp)')
    .replace(/\bchg\b/i, 'change')
    .replace(/\bnum\b/i, 'count')
    .replace(/\bmcap\b/i, 'market cap')
    .trim()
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
  if (/change|chg|return|growth/.test(k) && Math.abs(v) < 5) return pct(v)
  if (/(pct|percent|percentage|yield|ratio|share$|share_)/.test(k) && Math.abs(v) <= 1.5) return share(v)
  if (
    /(idr|value|cap|revenue|earnings|income|assets|equity|cash|amount|inflow|outflow|net|pnl|dividend|expense|liabilit|debt|cost|profit|sales|loan|deposit)/.test(
      k,
    ) &&
    Math.abs(v) >= 1e5
  )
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
      const tone = typeof v === 'number' && /change|chg|net|inflow|return|growth/.test(k) ? (v >= 0 ? 'up' : 'down') : undefined
      return { label: fieldLabel(k), value, tone }
    })
}

// ---- handlers ------------------------------------------------------------------------------

let hoverTimer = 0
let leaveTimer = 0
let tipOwner: Element | null = null

// ---- the safe triangle -------------------------------------------------------------------------
// Moving from a row to its peek crosses other rows. While the pointer heads for the peek (inside the
// triangle from where it is to the peek's near edge), the peek stays and the rows it crosses do not
// take over, unless the pointer rests on one. Arriving on the peek keeps it; leaving the triangle
// hands over to whatever is under the pointer.

type Pt = { x: number; y: number }
/** where the pointer is while travelling to the peek; null when not travelling */
let apex: Pt | null = null
/** a row crossed on the way, shown if the pointer rests on it or leaves the triangle there */
let pending: (() => void) | null = null

const panel = () => document.querySelector<HTMLElement>('.rm-detail')?.getBoundingClientRect()
const within = (r: DOMRect, p: Pt) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom
const side = (p: Pt, a: Pt, b: Pt) => (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y)

function inTriangle(p: Pt) {
  const r = panel()
  if (!apex || !r) return false
  // the peek's near edge, a little taller so a slightly loose aim still counts
  const edge = r.left >= apex.x ? r.left : r.right
  const b = { x: edge, y: r.top - 16 }
  const c = { x: edge, y: r.bottom + 16 }
  const d1 = side(p, apex, b)
  const d2 = side(p, b, c)
  const d3 = side(p, c, apex)
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
}

function stopTravel() {
  apex = null
  pending = null
}

/** Window pointermove while a peek shows: arrived, still on the way, or gone elsewhere. */
function onTravel(e: PointerEvent) {
  if (!apex) return
  const p = { x: e.clientX, y: e.clientY }
  const r = panel()
  if (r && within(r, p)) return stopTravel()
  if (inTriangle(p)) {
    // the triangle narrows as the pointer advances, so drifting away leaves it quickly
    apex = p
    return
  }
  const next = pending
  stopTravel()
  window.clearTimeout(hoverTimer)
  if (next) next()
  else set(null)
}

/** The frame an element sits in on the board. */
export const frameOf = (el: Element) => el.closest('[data-frame]')?.getAttribute('data-frame') ?? undefined

function handlers(item: Item, name: string) {
  return {
    onPointerEnter: (e: React.PointerEvent<Element>) => {
      if (e.pointerType !== 'mouse') return
      window.clearTimeout(leaveTimer)
      window.clearTimeout(hoverTimer)
      if (layer?.kind === 'open') return
      const el = e.currentTarget
      const rect = el.getBoundingClientRect()
      const frame = frameOf(el)
      const show = () => set({ kind: 'peek', rect, item, frame, anchor: { el } })
      if (layer?.kind === 'peek' && apex && inTriangle({ x: e.clientX, y: e.clientY })) {
        // crossed on the way to the open peek: only take over if the pointer rests here
        pending = show
        hoverTimer = window.setTimeout(() => {
          stopTravel()
          show()
        }, 380)
        return
      }
      stopTravel()
      // already peeking: follow instantly; the first peek waits a beat so sweeping across a list does not flicker
      hoverTimer = window.setTimeout(show, layer?.kind === 'peek' ? 0 : 260)
    },
    onPointerLeave: (e: React.PointerEvent<Element>) => {
      window.clearTimeout(hoverTimer)
      if (layer?.kind !== 'peek') return
      if (e.pointerType === 'mouse' && !apex) {
        apex = { x: e.clientX, y: e.clientY }
        if (inTriangle(apex)) return
      }
      if (!apex) leaveTimer = window.setTimeout(() => layer?.kind === 'peek' && set(null), 120)
    },
    // the canvas would start a drag or selection on pointerdown; here a click opens the item
    onPointerDown: (e: React.PointerEvent<Element>) => e.stopPropagation(),
    onClick: (e: React.MouseEvent<Element>) => {
      // a pin inside a scrubbable chart opens itself, not the day under it
      e.stopPropagation()
      window.clearTimeout(hoverTimer)
      const el = e.currentTarget
      set({ kind: 'open', rect: el.getBoundingClientRect(), item, frame: frameOf(el), anchor: { el } })
    },
    onKeyDown: (e: React.KeyboardEvent<Element>) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      const el = e.currentTarget
      set({ kind: 'open', rect: el.getBoundingClientRect(), item, frame: frameOf(el), anchor: { el } })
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
export function openRecord(rec: RecordItem, x: number, y: number, frame?: string, el?: Element) {
  const r = el?.getBoundingClientRect()
  const anchor = el && r && r.width && r.height ? { el, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height } : undefined
  set({ kind: 'open', rect: new DOMRect(x, y, 0, 0), item: { record: rec }, frame, anchor })
}

/** A chart's hover tooltip at a screen point (null hides it). Never replaces an open panel. */
export function showTip(
  tip: { x: number; y: number; title: string; lines: TipLine[]; items?: NewsItem[] } | null,
  /** the element the tip belongs to: the pointer anywhere else hides it, even if no leave event came */
  owner?: Element,
) {
  tipOwner = tip ? (owner ?? null) : null
  if (layer?.kind === 'open' || (layer?.kind === 'peek' && tip)) return
  if (!tip && layer?.kind !== 'tip') return
  set(tip ? { kind: 'tip', ...tip } : null)
}

export function closeDetail() {
  set(null)
}

// ---- the layer ---------------------------------------------------------------------------------

/** Where the panel's item is right now: its anchor read every frame, so zooming or panning carries the panel along. */
function useLiveRect(l: Layer): DOMRect | undefined {
  const anchor = l && l.kind !== 'tip' ? l.anchor : undefined
  const [live, setLive] = useState<{ anchor: Anchor; rect: DOMRect } | null>(null)
  useEffect(() => {
    if (!anchor) return
    let raf = 0
    let last = ''
    const tick = () => {
      const r = anchorRect(anchor)
      if (r) {
        const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`
        if (key !== last) {
          last = key
          setLive({ anchor, rect: r })
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [anchor])
  if (!l || l.kind === 'tip') return undefined
  return live && live.anchor === anchor ? live.rect : l.rect
}

/** Mounted once, outside the canvas. */
export function DetailLayer({ boardId }: { boardId: string }) {
  const l = useSyncExternalStore(
    subscribe,
    () => layer,
    () => null,
  )
  const ref = useRef<HTMLDivElement>(null)
  const liveRect = useLiveRect(l)
  const peeking = l?.kind === 'peek'
  const tipping = l?.kind === 'tip'
  useEffect(() => {
    if (!tipping) return
    // a pointer that jumped (or a press) outside the tip's owner hides it
    const check = (e: PointerEvent) => {
      if (tipOwner && e.target instanceof Node && tipOwner.contains(e.target)) return
      tipOwner = null
      set(null)
    }
    window.addEventListener('pointermove', check, true)
    window.addEventListener('pointerdown', check, true)
    return () => {
      window.removeEventListener('pointermove', check, true)
      window.removeEventListener('pointerdown', check, true)
    }
  }, [tipping])
  useEffect(() => {
    if (!peeking) return
    window.addEventListener('pointermove', onTravel)
    // the board moved under the peek: the row it describes is somewhere else now
    const away = () => set(null)
    window.addEventListener('wheel', away, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onTravel)
      window.removeEventListener('wheel', away)
      stopTravel()
    }
  }, [peeking])
  useEffect(() => {
    if (!l || l.kind !== 'open') return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && set(null)
    // An open panel is something the user is reading: zooming or dragging the board to see more
    // keeps it. Only a plain click outside (pressed and released without moving) closes it.
    let down: { x: number; y: number } | null = null
    const inside = (e: Event) => Boolean(ref.current && e.target instanceof Node && ref.current.contains(e.target))
    const press = (e: PointerEvent) => {
      down = inside(e) ? null : { x: e.clientX, y: e.clientY }
    }
    const release = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5 && !inside(e)) set(null)
      down = null
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('pointerup', release, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointerup', release, true)
    }
  }, [l])
  if (!l) return null
  if (l.kind === 'tip') return <Tip x={l.x} y={l.y} title={l.title} lines={l.lines} items={l.items} />
  const open = l.kind === 'open'
  const news = 'news' in l.item ? l.item.news : undefined
  const record = 'record' in l.item ? l.item.record : undefined
  return (
    <Placed
      rect={liveRect ?? l.rect}
      width={open ? (news ? 440 : 360) : news ? 320 : 280}
      refEl={ref}
      interactive={open}
      // the peek can be reached: resting on it keeps it, clicking it opens the full detail
      peek={open ? undefined : () => set({ kind: 'open', rect: l.rect, item: l.item, frame: l.frame, anchor: l.anchor })}
    >
      {news && (open ? <NewsDetail item={news} /> : <NewsPeek item={news} />)}
      {record && <RecordView rec={record} open={open} />}
      {open && <Actions boardId={boardId} item={l.item} frame={l.frame} />}
    </Placed>
  )
}

// ---- acting on an item, as on a frame: ask about it, research its ticker, copy it ----------------

/** The item in words: the context a question about it carries to the agents. */
function describe(item: Item): string {
  if ('news' in item) {
    const n = item.news
    return `Berita "${n.title}"${n.date ? ` (${n.date}${n.host ? `, ${n.host}` : ''})` : ''}`
  }
  const r = item.record
  const nums = [...(r.key ?? []), ...r.lines.slice(0, 8)].map((l) => `${l.label} ${l.value}`).join(', ')
  return `Baris "${r.title}"${r.subtitle ? ` dari "${r.subtitle}"` : ''}: ${nums}`
}

/** The ticker an item is about, when it is about one. */
function tickerOf(item: Item): string | undefined {
  const four = (s?: string) => (s && /^[A-Z]{4}$/.test(s.trim()) ? s.trim() : undefined)
  if ('news' in item) return four(item.news.symbols?.split(/[,\s]+/)[0]?.replace(/\.JK$/i, ''))
  const r = item.record
  return four(r.title) ?? four(r.lines.find((l) => /^symbol$/i.test(l.label))?.value)
}

function asText(item: Item): string {
  if ('news' in item) return [item.news.title, item.news.url].filter(Boolean).join('\n')
  const r = item.record
  return [r.title, ...[...(r.key ?? []), ...r.lines].map((l) => `${l.label}: ${l.value}`)].join('\n')
}

function Actions({ boardId, item, frame }: { boardId: string; item: Item; frame?: string }) {
  const { store } = useBoard(boardId)
  const [q, setQ] = useState('')
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)
  const ticker = tickerOf(item)
  const ask = (question: string) => {
    if (!question.trim()) return
    // a follow-up of the frame the item lives in: linked to it, with the item as context
    void store.ask(question.trim(), [describe(item)], frame, 'auto', frame ? [frame] : [])
    set(null)
  }
  const quick =
    'news' in item
      ? ['Apa dampak berita ini ke harganya?', ticker && `Berita lain soal ${ticker} bulan ini?`]
      : [ticker && `Ringkas kondisi ${ticker}`, ticker ? `Bandingkan ${ticker} dengan rata-rata grupnya` : 'Kenapa angka ini menonjol?']
  return (
    <div className="rm-detail-actions">
      <form
        className="rm-detail-ask"
        onSubmit={(e) => {
          e.preventDefault()
          ask(q)
        }}
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={ticker ? `Tanya soal ${ticker}…` : 'Tanya soal ini…'}
          aria-label="Tanya agen tentang item ini"
        />
        <button type="submit" className="rm-detail-send" disabled={!q.trim()} aria-label="Kirim pertanyaan">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M6 10 V2.5 M2.5 6 L6 2.5 L9.5 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </form>
      <div className="rm-detail-chips">
        {quick.filter(Boolean).map((s) => (
          <button key={s as string} type="button" className="rm-detail-chip" onClick={() => ask(s as string)}>
            {s}
          </button>
        ))}
        <button
          type="button"
          className="rm-detail-chip"
          style={{ marginLeft: 'auto' }}
          onClick={() => {
            // the tick shows on the click; it only reverts if the clipboard refuses
            setCopied('ok')
            navigator.clipboard.writeText(asText(item)).catch(() => setCopied('fail'))
            window.setTimeout(() => setCopied(null), 1400)
          }}
        >
          {copied === 'ok' ? 'Tersalin' : copied === 'fail' ? 'Gagal menyalin' : 'Salin'}
        </button>
      </div>
    </div>
  )
}

/** Beside the anchor (right if it fits, else left), kept inside the window. */
function Placed({
  rect,
  width,
  children,
  refEl,
  interactive,
  peek,
}: {
  rect: DOMRect
  width: number
  children: ReactNode
  refEl: React.RefObject<HTMLDivElement | null>
  interactive: boolean
  peek?: () => void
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
    // a dialog when open, a tooltip when peeking; clicking a peek is a mouse shortcut (Enter on the row opens it from the keyboard)
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      ref={refEl}
      className={`rm-detail${interactive ? ' is-open' : ' is-peek'}`}
      role={interactive ? 'dialog' : 'tooltip'}
      aria-label={interactive ? 'Detail' : undefined}
      onPointerEnter={
        peek &&
        (() => {
          window.clearTimeout(leaveTimer)
          window.clearTimeout(hoverTimer)
          stopTravel()
        })
      }
      onPointerLeave={peek && (() => (leaveTimer = window.setTimeout(() => layer?.kind === 'peek' && set(null), 160)))}
      onClick={peek}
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
