import { useQuery } from '@tanstack/react-query'
import type { Block, BlockOf } from '#/harness/blocks'
import type { DataRef } from '#/harness/data/refs'
import type { Row } from '#/harness/data/sources'
import { lot, num, price, rupiah, share, shortDate } from '#/lib/format'
import { Candlestick } from './Candlestick'
import { setHot, setSpotlight, useFirstTime, useHot, waveDelay } from '../fx'

export function useDataRef(boardId: string, refId: string | undefined) {
  return useQuery({
    queryKey: ['ref', boardId, refId],
    enabled: Boolean(refId),
    staleTime: Number.POSITIVE_INFINITY, // refs are immutable once created
    queryFn: async () => {
      const r = await fetch(`/api/boards/${encodeURIComponent(boardId)}/refs/${refId}`)
      if (!r.ok) throw new Error('Data ref tidak ditemukan')
      return (await r.json()) as DataRef
    },
  })
}

const fmtBy: Record<string, (n: number) => string> = { pct: share, price, num, rupiah, lot }

function BarList({ block, rows }: { block: BlockOf<'bar-list'>; rows: Row[] }) {
  const list = rows.filter((r) => !block.filter || r[block.filter.field] === block.filter.equals)
  const max = Math.max(...list.map((r) => Number(r[block.value]) || 0), 1)
  const f = fmtBy[block.format] ?? num
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {block.title && (
        <div style={{ display: 'flex', fontSize: 12 }} className="muted">
          <span>{block.title}</span>
          {block.note && <span style={{ marginLeft: 'auto' }}>{block.note}</span>}
        </div>
      )}
      {list.map((r, i) => {
        const v = Number(r[block.value]) || 0
        const shade = ['var(--ink)', 'var(--ink-3)', 'var(--ink-4)'][Math.min(i, 2)]
        return (
          <div
            key={`${String(r[block.label])}-${i}`}
            style={{ display: 'grid', gridTemplateColumns: '104px 1fr 40px', alignItems: 'center', gap: 8, fontSize: 12.5 }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {String(r[block.label])}
              {typeof r.type === 'string' ? <span className="muted"> · {r.type}</span> : null}
            </span>
            <span style={{ height: 6, borderRadius: 3, background: shade, width: `${(v / max) * 100}%` }} />
            <span className="num" style={{ textAlign: 'right' }}>
              {f(v)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function NewsList({ block, rows, boardId }: { block: BlockOf<'news-list'>; rows: Row[]; boardId: string }) {
  const hotN = useHot(boardId)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {rows.map((r, i) => (
        <div
          key={`${String(r.date)}-${i}`}
          className="rm-news-item"
          data-hot={block.numbered && hotN === i + 1}
          onPointerEnter={() => block.numbered && setHot(boardId, i + 1)}
          onPointerLeave={() => setHot(boardId, null)}
          style={{ display: 'flex', gap: 10 }}
        >
          {block.numbered && (
            <span
              style={{
                flexShrink: 0,
                width: 16,
                height: 16,
                marginTop: 1,
                borderRadius: '50%',
                background: 'var(--ink)',
                color: '#fff',
                fontSize: 9.5,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {i + 1}
            </span>
          )}
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontWeight: 500, textWrap: 'pretty' }}>{String(r.title)}</span>
            <span className="num muted" style={{ fontSize: 12 }}>
              {shortDate(String(r.date))}
              {r.source ? ` · ${String(r.source)}` : ''}
            </span>
          </span>
        </div>
      ))}
    </div>
  )
}

function Ownership({ block, rows }: { block: BlockOf<'ownership'>; rows: Row[] }) {
  const ctrl = rows.find((r) => r.role === 'pengendali') ?? rows[0]
  const pub = rows.find((r) => r.role === 'publik')
  const tones = ['var(--ink)', 'var(--ink-4)', 'var(--accent)']
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        style={{
          height: 38,
          padding: '0 10px',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'var(--sidebar)',
          borderRadius: 8,
          fontSize: 12.5,
        }}
      >
        <span style={{ fontWeight: 500 }}>{String(ctrl.holder)}</span>
        <span className="muted">{String(ctrl.role ?? '')}</span>
      </div>
      <div className="num" style={{ display: 'flex', alignItems: 'center', gap: 8, paddingLeft: 14, fontSize: 12, color: 'var(--ink-2)' }}>
        <svg width="8" height="22" aria-hidden="true">
          <path d="M4 0 V18" stroke="var(--ink-4)" strokeWidth="1.5" />
          <path d="M1 15 L4 20 L7 15" fill="none" stroke="var(--ink-4)" strokeWidth="1.5" />
        </svg>
        <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{share(Number(ctrl.share))}</span>
        {typeof ctrl.change_pp === 'number' && ctrl.change_pp !== 0 && (
          <span style={{ color: ctrl.change_pp < 0 ? 'var(--down)' : 'var(--up)' }}>
            {ctrl.change_pp < 0 ? '−' : '+'}
            {num(Math.abs(ctrl.change_pp))} pp
          </span>
        )}
      </div>
      <div
        style={{
          height: 38,
          padding: '0 10px',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'var(--ink)',
          color: '#fff',
          borderRadius: 8,
          fontSize: 12.5,
        }}
      >
        <span style={{ fontWeight: 600 }}>${block.symbol}</span>
      </div>
      <span className="sr-only">{rows.map((r) => `${String(r.holder)} ${share(Number(r.share))}`).join(', ')}</span>
      <div aria-hidden="true" style={{ display: 'flex', height: 6, gap: 2, marginTop: 6 }}>
        {rows.map((r, i) => (
          <span
            key={String(r.holder)}
            style={{ width: `${Number(r.share) * 100}%`, borderRadius: 3, background: tones[i] ?? 'var(--ink-4)' }}
          />
        ))}
      </div>
      {pub && (
        <div
          className="num"
          style={{ display: 'flex', justifyContent: 'flex-end', fontSize: 12, color: 'var(--accent-ink)', fontWeight: 500 }}
        >
          Free float {share(Number(pub.share))}
        </div>
      )}
    </div>
  )
}

function LineBlock({ block, rows }: { block: BlockOf<'line'>; rows: Row[] }) {
  const ys = rows.map((r) => Number(r[block.y]))
  const lo = Math.min(...ys)
  const hi = Math.max(...ys)
  const pts = ys.map((y, i) => `${8 + (i / Math.max(ys.length - 1, 1)) * 384},${8 + (1 - (y - lo) / (hi - lo || 1)) * 140}`).join(' ')
  const f = fmtBy[block.format] ?? num
  return (
    <svg
      viewBox="0 0 400 160"
      role="img"
      aria-label={`${block.y}: ${f(ys[0])} ke ${f(ys[ys.length - 1])}`}
      style={{ width: '100%', height: 'auto' }}
    >
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

export interface FrameRef {
  id: string
  title: string
  /** per template of this block: the source refs its numbers come from */
  evidence: string[][]
}

export function BlockView(props: { boardId: string; block: Block; resolved: string[]; motionKey: string; frame?: FrameRef }) {
  // A block arriving in a frame that is already on screen gets its own small entrance, once.
  const first = useFirstTime(`block:${props.motionKey}`)
  return (
    <div className={first ? 'rm-block-in' : undefined}>
      <BlockBody {...props} animate={first} />
    </div>
  )
}

function BlockBody({
  boardId,
  block,
  resolved,
  animate,
  frame,
}: {
  boardId: string
  block: Block
  resolved: string[]
  animate: boolean
  frame?: FrameRef
}) {
  const refId = 'ref' in block ? block.ref : undefined
  const q = useDataRef(boardId, refId)
  if (refId && q.isPending) return <div className="skel" style={{ height: 120 }} />
  if (refId && q.isError) return <p className="muted">Data tidak bisa dimuat.</p>
  const rows = q.data?.rows ?? []
  switch (block.type) {
    case 'candlestick':
      return <Candlestick block={block} rows={rows} boardId={boardId} frame={frame} />
    case 'bar-list':
      return <BarList block={block} rows={rows} />
    case 'news-list':
      return <NewsList block={block} rows={rows} boardId={boardId} />
    case 'ownership':
      return <Ownership block={block} rows={rows} />
    case 'line':
      return <LineBlock block={block} rows={rows} />
    case 'text':
      return <p style={{ margin: 0, textWrap: 'pretty' }}>{resolved[0] ?? block.text}</p>
    case 'kpi':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${block.items.length}, minmax(0, 1fr))`, gap: 8 }}>
          {block.items.map((it, i) => (
            <div key={it.label} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span className="muted" style={{ fontSize: 12 }}>
                {it.label}
              </span>
              <span
                style={{
                  fontSize: 18,
                  fontWeight: 600,
                  color: it.tone === 'up' ? 'var(--up)' : it.tone === 'down' ? 'var(--down)' : 'var(--ink)',
                }}
              >
                {resolved[i] ?? it.value}
              </span>
            </div>
          ))}
        </div>
      )
    case 'findings':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <ol
            style={{
              margin: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 12.5,
              lineHeight: '17px',
              textWrap: 'pretty',
              listStyle: 'none',
              padding: 0,
            }}
          >
            {block.items.map((it, i) => {
              const text = resolved[i] ?? it
              const pin = /pin\s*(\d)/i.exec(text)
              return (
                <li
                  key={it}
                  className={`rm-finding${animate ? ' rm-line-in' : ''}`}
                  style={animate ? ({ '--d': `${80 + waveDelay(i, block.items.length, 240)}ms` } as React.CSSProperties) : undefined}
                  // hover a finding: its evidence lights up across the board (mouse only; touch has no hover)
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'mouse' || !frame) return
                    setSpotlight({ board: boardId, from: frame.id, refs: frame.evidence[i] ?? [] })
                    if (pin) setHot(boardId, Number(pin[1]))
                  }}
                  onPointerLeave={() => {
                    setSpotlight(null)
                    setHot(boardId, null)
                  }}
                >
                  <span className="num" style={{ color: 'var(--ink-3)', width: 14, flexShrink: 0 }}>
                    {i + 1}
                  </span>
                  <span>{text}</span>
                </li>
              )
            })}
          </ol>
          {block.interpretation && (
            <span className="muted" style={{ fontSize: 11.5 }}>
              Interpretasi agen · bukan rekomendasi
            </span>
          )}
        </div>
      )
  }
}
