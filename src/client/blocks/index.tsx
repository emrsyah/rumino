import { useState } from 'react'
import type { Block, BlockOf } from '#/harness/blocks'
import type { Row } from '#/harness/data/sources'
import { num, share } from '#/lib/format'
import { Candlestick } from './Candlestick'
import { BarList, Columns, Composition, LineChart, Table, fullDate, newsRows } from './charts'
import { useDataRef } from './data'
import { Md } from './md'
import { newsHandlers, newsItem, sentiment } from './Detail'
import { Overlay } from './Overlay'
import { setHot, setSpotlight, useFirstTime, useHot, waveDelay } from '../fx'

export { useDataRef }

function NewsList({ block, rows, boardId }: { block: BlockOf<'news-list'>; rows: Row[]; boardId: string }) {
  const hotN = useHot(boardId)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {newsRows(rows, block.limit).map(({ r, date, source, tag }, i) => {
        const item = newsItem(r, { n: block.numbered ? i + 1 : undefined })
        const peek = newsHandlers(item)
        const mood = sentiment(item.tags)
        return (
          <div
            key={`${date}-${i}`}
            className="rm-news-item rm-row"
            data-hot={block.numbered && hotN === i + 1}
            {...peek}
            onPointerEnter={(e) => {
              if (block.numbered) setHot(boardId, i + 1)
              peek.onPointerEnter(e)
            }}
            onPointerLeave={(pe) => {
              setHot(boardId, null)
              peek.onPointerLeave(pe)
            }}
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
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
              <span className="rm-clamp-2" style={{ fontWeight: 500, textWrap: 'pretty' }}>
                {String(r.title)}
              </span>
              <span
                className="num muted"
                style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, overflow: 'hidden', whiteSpace: 'nowrap' }}
              >
                {mood && mood !== 'flat' && (
                  <span className="rm-mood" data-mood={mood} title={mood === 'up' ? 'Sentimen positif' : 'Sentimen negatif'} />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {date ? fullDate(date) : ''}
                  {source ? ` · ${source}` : ''}
                  {tag ? ` · ${tag}` : ''}
                </span>
              </span>
            </span>
            {item.thumbnail && <NewsThumb src={item.thumbnail} />}
          </div>
        )
      })}
    </div>
  )
}

/** The article's image beside the headline; gone if it fails to load. */
function NewsThumb({ src }: { src: string }) {
  const [ok, setOk] = useState(true)
  if (!ok) return null
  return (
    <span className="rm-news-thumb">
      <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setOk(false)} />
    </span>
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
  // where the rows came from, shown in a data point's detail
  const source = q.data ? `${q.data.tool}${q.data.fetchedAt ? ` · ${new Date(q.data.fetchedAt).toLocaleString('id-ID')}` : ''}` : undefined
  switch (block.type) {
    case 'candlestick':
      return <Candlestick block={block} rows={rows} boardId={boardId} frame={frame} />
    case 'bar-list':
      return <BarList block={block} rows={rows} source={source} />
    case 'news-list':
      return <NewsList block={block} rows={rows} boardId={boardId} />
    case 'ownership':
      return <Ownership block={block} rows={rows} />
    case 'line':
      return <LineChart block={block} rows={rows} source={source} />
    case 'columns':
      return <Columns block={block} rows={rows} source={source} />
    case 'table':
      return <Table block={block} rows={rows} source={source} />
    case 'composition':
      return <Composition block={block} rows={rows} source={source} />
    case 'overlay':
      return <Overlay block={block} boardId={boardId} />
    case 'text':
      return (
        <p className="md" style={{ margin: 0, textWrap: 'pretty', overflowWrap: 'anywhere' }}>
          <Md text={resolved[0] ?? block.text} />
        </p>
      )
    case 'kpi':
      // two per row at most: labels and values keep their own line instead of colliding
      return (
        <div
          style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(2, block.items.length)}, minmax(0, 1fr))`, gap: '10px 12px' }}
        >
          {block.items.map((it, i) => (
            <div key={it.label} style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
              <span
                className="muted"
                style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                title={it.label}
              >
                {it.label}
              </span>
              <span
                className="num"
                title={resolved[i] ?? it.value}
                style={{
                  fontSize: 17,
                  fontWeight: 600,
                  letterSpacing: '-0.01em',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  color: it.tone === 'up' ? 'var(--up)' : it.tone === 'down' ? 'var(--down)' : 'var(--ink)',
                }}
              >
                {resolved[i] ?? it.value}
              </span>
            </div>
          ))}
        </div>
      )
    case 'findings': {
      // the agent's own reading of the data: marked as AI analysis so it never passes for raw data
      const ai = block.interpretation
      const sources = new Set(frame?.evidence.flat() ?? []).size
      return (
        <div className={ai ? 'rm-ai' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {ai && (
            <div className="rm-ai-head">
              <span className="rm-ai-badge">
                <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M8 1 L9.6 6.4 L15 8 L9.6 9.6 L8 15 L6.4 9.6 L1 8 L6.4 6.4 Z" fill="currentColor" />
                </svg>
                Analisis AI
              </span>
            </div>
          )}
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
                  <span className="md">
                    <Md text={text} />
                  </span>
                </li>
              )
            })}
          </ol>
          {ai && (
            <span className="rm-ai-foot">
              {sources > 0 ? `Dibaca dari ${sources} sumber data di papan` : 'Dibaca dari data di papan'} · bukan rekomendasi
            </span>
          )}
        </div>
      )
    }
  }
}
