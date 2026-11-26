import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { Ticker } from '#/harness/tickers'

// Searching IDX tickers by code or company name: the "$" menu in the prompt and the watchlist's
// "Tambah emiten" share this list, its ranking and its keyboard behaviour.

export type { Ticker }

export function useTickers(): Ticker[] {
  const q = useQuery({
    queryKey: ['tickers'],
    queryFn: async () => ((await (await fetch('/api/tickers')).json()) as { list: Ticker[] }).list,
    staleTime: 60 * 60 * 1000,
  })
  return q.data ?? []
}

/**
 * Best matches first: the exact code, codes that start with the query, then names where a word
 * starts with it, then names that contain it. Within a rank, larger companies first (the list's order).
 */
export function searchTickers(list: Ticker[], query: string, limit = 6): Ticker[] {
  const q = query.trim().toLowerCase()
  if (!q) return list.slice(0, limit)
  const rank = (t: Ticker) => {
    const s = t.symbol.toLowerCase()
    const n = t.name.toLowerCase()
    if (s === q) return 0
    if (s.startsWith(q)) return 1
    if (n.split(/[\s.,()-]+/).some((w) => w.startsWith(q))) return 2
    if (n.includes(q)) return 3
    return 9
  }
  return list
    .map((t, i) => ({ t, i, r: rank(t) }))
    .filter((x) => x.r < 9)
    .toSorted((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.t)
}

/** The part of a name that matches the query, in strong ink. */
function Hl({ text, q }: { text: string; q: string }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <b>{text.slice(i, i + q.length)}</b>
      {text.slice(i + q.length)}
    </>
  )
}

/**
 * The result list. Focus stays in the field that drives it (combobox pattern): the field owns the
 * keys and points at the active option with aria-activedescendant.
 */
export function TickerOptions({
  id,
  items,
  active,
  query,
  onPick,
  onActive,
  empty,
  head,
}: {
  id: string
  items: Ticker[]
  active: number
  query: string
  onPick: (t: Ticker) => void
  onActive: (i: number) => void
  empty?: ReactNode
  head?: ReactNode
}) {
  return (
    // a custom listbox: a native datalist cannot show names, rank results or be styled
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
    <div id={id} role="listbox" aria-label="Emiten" className="tk-list">
      {head}
      {items.length === 0 && <span className="tk-empty">{empty ?? 'Tidak ada emiten yang cocok'}</span>}
      {items.map((t, i) => (
        // combobox pattern: the field keeps focus and handles the keys; options are pointed at, not focused
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
        <div
          key={t.symbol}
          id={`${id}-${t.symbol}`}
          tabIndex={-1}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
          role="option"
          aria-selected={i === active}
          className="tk-option"
          // keep focus in the field: a press here must not blur it before the click lands
          onPointerDown={(e) => e.preventDefault()}
          onPointerMove={() => i !== active && onActive(i)}
          onClick={() => onPick(t)}
        >
          <span className="tk-symbol">
            <Hl text={t.symbol} q={query} />
          </span>
          <span className="tk-name">
            <Hl text={t.name} q={query} />
          </span>
        </div>
      ))}
    </div>
  )
}

/** "$" followed by up to six letters, right before the caret, at the start or after a space. */
export function tickerQueryAt(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)\$([A-Za-z]{0,6})$/.exec(text.slice(0, caret))
  return m ? { start: caret - m[2].length - 1, query: m[2] } : null
}

/** Ticker mentions ($BBCA) marked inside the text, for the highlight layer under the prompt. */
export function markTickers(text: string, known: Set<string>): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(^|[^\w$])(\$[A-Za-z]{4})(?![A-Za-z])/g
  let last = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const start = m.index + m[1].length
    out.push(text.slice(last, start))
    const sym = m[2].slice(1).toUpperCase()
    out.push(
      <mark key={start} className="tk-mention" data-known={known.size === 0 || known.has(sym) || undefined}>
        {m[2]}
      </mark>,
    )
    last = start + m[2].length
  }
  out.push(text.slice(last))
  // a trailing newline needs a character after it to take up its line, as the textarea does
  out.push('​')
  return out
}
