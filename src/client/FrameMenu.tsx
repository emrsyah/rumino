import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { createShapeId, useEditor } from 'tldraw'
import type { Frame } from '#/harness/board'
import type { DataRef } from '#/harness/data/refs'
import { useDataRef } from './blocks'
import { useWatchlist } from './playbooks'
import { boardStore } from './store'

/** IDX codes are four letters. */
const CODE = /^[A-Z]{4}$/
const PERIODS = ['1 bulan', '3 bulan', '6 bulan', '1 tahun'] as const

type View = 'main' | 'ticker' | 'compare' | 'period'

/** Questions that fit what the frame shows. Never advice: they ask for explanation and evidence. */
function quickQuestions(frame: Frame): string[] {
  const types = new Set(frame.blocks.map((b) => b.type))
  const out: string[] = []
  if (types.has('candlestick') || types.has('line')) out.push('Apa yang menggerakkan harga di periode ini?')
  if (types.has('news-list')) out.push('Berita mana yang paling berdampak ke harga?')
  if (types.has('ownership')) out.push('Siapa yang mengubah porsinya, dan kapan?')
  if (types.has('bar-list')) out.push('Broker mana yang konsisten akumulasi atau distribusi?')
  if (types.has('columns')) out.push('Hari apa yang paling menonjol, dan kenapa?')
  if (types.has('table')) out.push('Bandingkan baris teratas dengan rata-ratanya')
  if (types.has('composition')) out.push('Bagaimana komposisi ini berubah dari bulan ke bulan?')
  if (types.has('overlay')) out.push('Berita mana yang diikuti pergerakan harga terbesar?')
  if (types.has('findings')) out.push('Tunjukkan bukti untuk tiap poin.')
  out.push('Jelaskan dengan bahasa sederhana.')
  return out.slice(0, 3)
}

/** The ticker a frame is about: from its data first, then its labels. */
function tickerOf(frame: Frame, ref: DataRef | undefined): string | undefined {
  const sym = ref?.params.symbol
  if (typeof sym === 'string' && CODE.test(sym.toUpperCase())) return sym.toUpperCase()
  return `${frame.subtitle ?? ''} ${frame.title}`.match(/\$([A-Z]{4})\b/)?.[1]
}

function csv(rows: DataRef['rows']): string {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell((r as Record<string, unknown>)[c])).join(','))].join('\n')
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(`${what} disalin`)
  } catch {
    toast('Tidak bisa menyalin', { description: 'Browser menolak akses clipboard.' })
  }
}

/**
 * "⋯" on a frame: ask about it, re-run it for another ticker or period, compare, fork, copy, sources, delete.
 * Rendered in a portal at screen size so it stays readable at any zoom.
 */
export function FrameMenu({ boardId, frame, onSources }: { boardId: string; frame: Frame; onSources: () => void }) {
  const editor = useEditor()
  const store = boardStore(boardId)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<View>('main')
  const [pos, setPos] = useState({ top: 0, right: 0 })
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const firstRef = frame.blocks.find((b) => 'ref' in b) as { ref: string } | undefined
  const { data: ref } = useDataRef(boardId, open ? firstRef?.ref : undefined)
  const ticker = tickerOf(frame, ref)
  const charts = frame.blocks.some((b) => b.type === 'candlestick' || b.type === 'line')

  const close = (refocus = false) => {
    setOpen(false)
    setView('main')
    if (refocus) button.current?.focus()
  }

  useLayoutEffect(() => {
    if (!open || !button.current) return
    const r = button.current.getBoundingClientRect()
    setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) })
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => {
      const t = e.target as Node
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close()
    }
    // the canvas moving under the menu would leave it pointing at nothing
    const moved = (e: Event) => !menu.current?.contains(e.target as Node) && close()
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('wheel', moved, true)
    window.addEventListener('resize', moved)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('wheel', moved, true)
      window.removeEventListener('resize', moved)
    }
  }, [open])

  // focus the first control whenever the view changes (the ask field on the main view)
  useEffect(() => {
    if (open)
      requestAnimationFrame(() =>
        (menu.current?.querySelector<HTMLElement>('input') ?? menu.current?.querySelector<HTMLElement>('button'))?.focus(),
      )
  }, [open, view])

  const ask = (question: string) => {
    void store.ask(question, [], frame.id, 'auto', [frame.id])
    close()
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation() // keep tldraw shortcuts and "Esc stops agents" out of the menu
    if (e.key === 'Escape') {
      e.preventDefault()
      if (view === 'main') close(true)
      else setView('main')
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('input, button:not(:disabled)') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
    items[next]?.focus()
  }

  const copyText = () => {
    const lines = [frame.title + (frame.subtitle ? ` · ${frame.subtitle}` : '')]
    for (const r of frame.resolved ?? []) for (const l of r) if (l.trim()) lines.push(`- ${l}`)
    // charts carry no text of their own: describe the data behind them instead
    if (ref?.rows.length && lines.length === 1) {
      const first = ref.rows[0] as Record<string, unknown>
      const last = ref.rows.at(-1) as Record<string, unknown>
      lines.push(`- ${ref.rows.length} baris data${first.date ? `, ${first.date} s.d. ${last.date}` : ''}`)
      if (typeof last.close === 'number') lines.push(`- Penutupan terakhir: ${last.close.toLocaleString('id-ID')}`)
    }
    if (frame.sources.length) lines.push(`Sumber: ${frame.sources.join(', ')}`)
    lines.push('Data ilustrasi · bukan rekomendasi investasi')
    void copy(lines.join('\n'), 'Teks')
    close()
  }

  const copyData = async () => {
    close()
    if (!firstRef) return
    const r = await fetch(`/api/boards/${encodeURIComponent(boardId)}/refs/${firstRef.ref}`)
    if (!r.ok) return toast('Data tidak ditemukan')
    const d = (await r.json()) as DataRef
    void copy(csv(d.rows), `${d.rows.length} baris data (CSV)`)
  }

  const fork = () => {
    close()
    void store
      .fork(frame.id)
      .then((r) =>
        r.ok
          ? toast('Cabang dibuat', { description: 'Pilih cabangnya lalu tanya, mis. “ganti periode ke 3 bulan”.' })
          : toast('Tidak bisa dicabangkan', { description: r.error }),
      )
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="ghost frame-more"
        aria-label={`Aksi untuk ${frame.title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        data-open={open}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="7" r="1.25" />
          <circle cx="7" cy="7" r="1.25" />
          <circle cx="11" cy="7" r="1.25" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            className="frame-menu"
            role="menu"
            tabIndex={-1}
            aria-label={`Aksi untuk ${frame.title}`}
            style={{ top: pos.top, right: pos.right }}
            onKeyDown={onKey}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {view === 'main' && (
              <>
                <AskField title={frame.title} onAsk={ask} />
                <div className="fm-quick">
                  {quickQuestions(frame).map((q) => (
                    <button key={q} type="button" className="fm-chip" onClick={() => ask(q)}>
                      {q}
                    </button>
                  ))}
                </div>
                <Sep />
                {ticker && <Item icon={<IconSwap />} label="Ganti emiten" hint={`$${ticker}`} more onClick={() => setView('ticker')} />}
                {ticker && <Item icon={<IconCompare />} label="Bandingkan dengan…" more onClick={() => setView('compare')} />}
                {charts && <Item icon={<IconCalendar />} label="Ubah periode" more onClick={() => setView('period')} />}
                {frame.blocks.length > 0 && <Item icon={<IconFork />} label="Cabangkan" onClick={fork} />}
                <Sep />
                <Item icon={<IconCopy />} label="Salin sebagai teks" onClick={copyText} />
                {firstRef && <Item icon={<IconTable />} label="Salin data (CSV)" onClick={() => void copyData()} />}
                {frame.sources.length > 0 && (
                  <Item
                    icon={<IconSource />}
                    label="Lihat sumber"
                    onClick={() => {
                      close()
                      onSources()
                    }}
                  />
                )}
                <Item
                  icon={<IconFocus />}
                  label="Fokuskan"
                  onClick={() => {
                    close()
                    const b = editor.getShapePageBounds(createShapeId(frame.id))
                    if (b) editor.zoomToBounds(b, { inset: 120, targetZoom: 1, animation: { duration: 280 } })
                  }}
                />
                <Sep />
                <Item
                  icon={<IconTrash />}
                  label="Hapus"
                  danger
                  onClick={() => {
                    close()
                    void store.removeFrame(frame.id)
                  }}
                />
              </>
            )}
            {(view === 'ticker' || view === 'compare') && ticker && (
              <TickerPicker
                current={ticker}
                title={view === 'ticker' ? 'Ganti emiten' : `Bandingkan $${ticker} dengan`}
                onBack={() => setView('main')}
                onPick={(code) =>
                  ask(
                    view === 'ticker'
                      ? `Buat ulang “${frame.title}” untuk $${code}: blok, periode dan tampilan sama seperti frame ini.`
                      : `Bandingkan “${frame.title}” $${ticker} dengan $${code} dalam satu frame, periode yang sama.`,
                  )
                }
              />
            )}
            {view === 'period' && (
              <>
                <Back label="Ubah periode" onBack={() => setView('main')} />
                {PERIODS.map((p) => (
                  <Item key={p} label={`${p} terakhir`} onClick={() => ask(`Tampilkan “${frame.title}” untuk ${p} terakhir.`)} />
                ))}
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  )
}

function AskField({ title, onAsk }: { title: string; onAsk: (q: string) => void }) {
  const [q, setQ] = useState('')
  return (
    <form
      className="fm-ask"
      onSubmit={(e) => {
        e.preventDefault()
        if (q.trim()) onAsk(q.trim())
      }}
    >
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={`Tanya tentang “${title}”…`}
        aria-label={`Tanya tentang ${title}`}
      />
      <button type="submit" className="fm-send" disabled={!q.trim()} aria-label="Kirim">
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M6 10 V2" />
          <path d="M2.5 5.5 L6 2 L9.5 5.5" />
        </svg>
      </button>
    </form>
  )
}

function TickerPicker({
  current,
  title,
  onBack,
  onPick,
}: {
  current: string
  title: string
  onBack: () => void
  onPick: (code: string) => void
}) {
  const watch = useWatchlist().filter((t) => t !== current)
  const [code, setCode] = useState('')
  const valid = CODE.test(code) && code !== current
  return (
    <>
      <Back label={title} onBack={onBack} />
      <form
        className="fm-ask"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) onPick(code)
        }}
      >
        <span className="mono muted" style={{ paddingLeft: 2 }}>
          $
        </span>
        <input
          className="mono"
          value={code}
          maxLength={4}
          onChange={(e) => setCode(e.target.value.toUpperCase().replaceAll(/[^A-Z]/g, ''))}
          placeholder="KODE"
          aria-label="Kode emiten, 4 huruf"
        />
        <button type="submit" className="fm-send" disabled={!valid} aria-label="Pakai kode ini">
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M2 6 H10" />
            <path d="M6.5 2.5 L10 6 L6.5 9.5" />
          </svg>
        </button>
      </form>
      {watch.length > 0 && (
        <>
          <div className="fm-label">Watchlist</div>
          {watch.slice(0, 6).map((t) => (
            <Item key={t} label={`$${t}`} mono onClick={() => onPick(t)} />
          ))}
        </>
      )}
    </>
  )
}

function Back({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button type="button" className="fm-back" onClick={onBack}>
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M7.5 2.5 L4 6 L7.5 9.5" />
      </svg>
      {label}
    </button>
  )
}

function Sep() {
  return <hr className="fm-sep" />
}

function Item({
  icon,
  label,
  hint,
  more,
  danger,
  mono,
  onClick,
}: {
  icon?: ReactNode
  label: string
  hint?: string
  more?: boolean
  danger?: boolean
  mono?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" role="menuitem" className={`fm-item${danger ? ' is-danger' : ''}`} onClick={onClick}>
      <span className="fm-icon">{icon}</span>
      <span className={mono ? 'mono' : undefined}>{label}</span>
      {hint && <span className="fm-hint mono">{hint}</span>}
      {more && (
        <svg
          className="fm-more"
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3.5 2 L6.5 5 L3.5 8" />
        </svg>
      )}
    </button>
  )
}

// ---- icons: 14px, 1.5 stroke, currentColor ---------------------------------------

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}
const IconSwap = () => (
  <Svg>
    <path d="M2.5 4.5 H11 L9 2.5" />
    <path d="M11.5 9.5 H3 L5 11.5" />
  </Svg>
)
const IconCompare = () => (
  <Svg>
    <rect x="1.75" y="2.5" width="4.5" height="9" rx="1" />
    <rect x="7.75" y="2.5" width="4.5" height="9" rx="1" />
  </Svg>
)
const IconCalendar = () => (
  <Svg>
    <rect x="2" y="3" width="10" height="9" rx="1.5" />
    <path d="M2 6 H12" />
    <path d="M5 1.75 V4" />
    <path d="M9 1.75 V4" />
  </Svg>
)
const IconFork = () => (
  <Svg>
    <circle cx="3.5" cy="3" r="1.5" />
    <circle cx="3.5" cy="11" r="1.5" />
    <circle cx="10.5" cy="5" r="1.5" />
    <path d="M3.5 4.5 V9.5" />
    <path d="M10.5 6.5 C10.5 9 3.5 8 3.5 9.5" />
  </Svg>
)
const IconCopy = () => (
  <Svg>
    <rect x="4.5" y="4.5" width="7.5" height="7.5" rx="1.5" />
    <path d="M9.5 2.5 H3.5 A1.5 1.5 0 0 0 2 4 V9.5" />
  </Svg>
)
const IconTable = () => (
  <Svg>
    <rect x="2" y="2.5" width="10" height="9" rx="1.5" />
    <path d="M2 5.5 H12" />
    <path d="M2 8.5 H12" />
    <path d="M6 5.5 V11.5" />
  </Svg>
)
const IconSource = () => (
  <Svg>
    <ellipse cx="7" cy="3.5" rx="4.5" ry="1.75" />
    <path d="M2.5 3.5 V10.5 C2.5 11.5 4.5 12.25 7 12.25 C9.5 12.25 11.5 11.5 11.5 10.5 V3.5" />
    <path d="M2.5 7 C2.5 8 4.5 8.75 7 8.75 C9.5 8.75 11.5 8 11.5 7" />
  </Svg>
)
const IconFocus = () => (
  <Svg>
    <path d="M2 5 V3 A1 1 0 0 1 3 2 H5" />
    <path d="M9 2 H11 A1 1 0 0 1 12 3 V5" />
    <path d="M12 9 V11 A1 1 0 0 1 11 12 H9" />
    <path d="M5 12 H3 A1 1 0 0 1 2 11 V9" />
  </Svg>
)
const IconTrash = () => (
  <Svg>
    <path d="M2.5 4 H11.5" />
    <path d="M5.5 4 V2.75 H8.5 V4" />
    <path d="M3.5 4 L4.25 12 H9.75 L10.5 4" />
  </Svg>
)
