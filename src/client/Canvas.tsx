import { type CSSProperties, createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  type Editor,
  HTMLContainer,
  Rectangle2d,
  ShapeUtil,
  T,
  type TLShape,
  type TLShapeId,
  type TLResizeInfo,
  Tldraw,
  createShapeId,
  resizeBox,
  useEditor,
  useValue,
} from 'tldraw'
import type { Agent, Arrow, Frame } from '#/harness/board'
import { BlockView, useDataRef } from './blocks'
import { showTip } from './blocks/Detail'
import { Md } from './blocks/md'
import { setPromptDraft, setSpotlight, takeGenesis, useCelebrating, useFirstTime, useSpotlight, waveDelay } from './fx'
import { type BoardState, boardStore, useAgent, useBoard, useFrame } from './store'
import { AgentTag, Check, StatusText, agentLook } from './ui'
import { FrameMenu } from './FrameMenu'
import { Progress, Skeleton } from './Working'

const FRAME_TYPE = 'rm-frame'

declare module 'tldraw' {
  export interface TLGlobalShapePropsMap {
    [FRAME_TYPE]: { w: number; h: number; frameId: string; boardId: string }
  }
}

type FrameShape = TLShape<typeof FRAME_TYPE>

export const shapeIdFor = (frameId: string): TLShapeId => createShapeId(frameId)

const time = (t?: number) =>
  t ? new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : ''

/** Where a frame's numbers come from: tool, parameters, when, and the first rows. Opens from the source line. */
function Provenance({ boardId, frame, onClose }: { boardId: string; frame: Frame; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null)
  const refIds = [...new Set(frame.blocks.flatMap((b) => ('ref' in b ? [b.ref] : [])))]
  const [active, setActive] = useState(refIds[0])
  const q = useDataRef(boardId, active)
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])
  const r = q.data
  const cols = r ? Object.keys(r.fields).slice(0, 6) : []
  return (
    <section
      ref={ref}
      className="rm-popover"
      aria-label="Sumber data"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={
        {
          left: 8,
          bottom: 40,
          width: Math.min(420, frame.w + 120),
          maxHeight: 280,
          overflow: 'auto',
          padding: 12,
          background: '#fff',
          borderRadius: 12,
          boxShadow: 'var(--shadow-float)',
          fontSize: 12,
        } as CSSProperties
      }
    >
      <div style={{ display: 'flex', gap: 4, marginBottom: 8, flexWrap: 'wrap' }}>
        {refIds.map((id) => (
          <button
            key={id}
            type="button"
            className="ghost mono"
            aria-pressed={id === active}
            style={{ height: 24, fontSize: 11, background: id === active ? 'rgba(0,0,0,0.06)' : undefined }}
            onClick={() => setActive(id)}
          >
            {id}
          </button>
        ))}
      </div>
      {!r ? (
        <span className="skel" style={{ display: 'block', height: 60 }} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '72px 1fr', rowGap: 4, columnGap: 8 }}>
            <span className="muted">Tool</span>
            <span className="mono">{r.tool}</span>
            <span className="muted">Parameter</span>
            <span className="mono" style={{ wordBreak: 'break-all' }}>
              {JSON.stringify(r.params)}
            </span>
            <span className="muted">Sumber</span>
            <span>
              {r.source === 'fixture' ? 'Data fiktif' : r.source === 'mcp' ? 'Sectors MCP' : `Turunan dari ${r.lineage?.from.join(', ')}`}
            </span>
            <span className="muted">Diambil</span>
            <span className="num">
              {new Date(r.fetchedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })} WIB ·{' '}
              {r.rows.length} baris
            </span>
          </div>
          <table className="num" style={{ borderCollapse: 'collapse', width: '100%', fontSize: 11 }}>
            <thead>
              <tr>
                {cols.map((c) => (
                  <th
                    key={c}
                    style={{
                      textAlign: 'left',
                      fontWeight: 500,
                      color: 'var(--ink-3)',
                      padding: '4px 6px',
                      borderBottom: '1px solid var(--hair)',
                    }}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.rows.slice(-6).map((row, i) => (
                <tr key={i}>
                  {cols.map((c) => (
                    <td
                      key={c}
                      className="mono"
                      style={{ padding: '3px 6px', borderBottom: '1px solid rgba(0,0,0,0.04)', whiteSpace: 'nowrap' }}
                    >
                      {String(row[c] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** The first question writing itself in: each word comes into focus a beat after the one before. */
function Words({ text }: { text: string }) {
  // split keeps the spaces at odd indexes, so word k sits at index 2k
  const parts = text.split(/(\s+)/)
  const n = Math.ceil(parts.length / 2)
  return (
    <>
      {parts.map((w, i) =>
        i % 2 === 1 || !w ? (
          w
        ) : (
          // oxlint-disable-next-line react/no-array-index-key -- a fixed text, split once; words can repeat
          <span key={i} className="rm-word" style={{ '--w': `${260 + waveDelay(i / 2, n, 520)}ms` } as CSSProperties}>
            {w}
          </span>
        ),
      )}
    </>
  )
}

/**
 * A question someone asked: a dark "your message" card, unlike the white data frames it produces.
 * It shows who answers it and how far they are, and for a follow-up, the frames it was asked from.
 * Hovering it lights every frame it is linked to.
 */
function PromptCard({
  boardId,
  frame,
  className,
  lifting,
  dim,
  spotlit,
  genesis = false,
}: {
  boardId: string
  frame: Frame
  className: string
  lifting: boolean
  dim: boolean
  spotlit: boolean
  genesis?: boolean
}) {
  const editor = useEditor()
  const planner = useAgent(boardId, frame.askedBy)
  const store = boardStore(boardId)
  const produced = useSyncExternalStore(
    store.subscribe,
    () => store.get().arrows.filter((a) => a.kind === 'ask' && a.from === frame.id).length,
    () => 0,
  )
  // everyone answering this question: the planner and the agents it spawned
  const team = useSyncExternalStore(
    store.subscribe,
    () => store.get().agents,
    () => [] as Agent[],
  ).filter((a) => a.id === frame.askedBy || a.promptId === frame.id)
  const waiting = team.some((a) => a.status === 'waiting')
  const busy = team.filter((a) => a.status === 'running' || a.status === 'queued')
  const working = waiting || busy.length > 0
  const status = !planner
    ? undefined
    : waiting
      ? 'Menunggu jawabanmu'
      : busy.length
        ? busy.length > 1
          ? `${busy.length} agen bekerja`
          : 'Sedang dikerjakan'
        : planner.status === 'failed'
          ? 'Gagal'
          : planner.status === 'stopped'
            ? 'Dihentikan'
            : `${produced} frame`
  const light = (frames: string[]) => setSpotlight({ board: boardId, from: frame.id, refs: [], frames })
  const linked = () => [
    ...store
      .get()
      .arrows.filter((a) => a.kind === 'ask' && a.from === frame.id)
      .map((a) => a.to),
    ...(frame.askedFrom ?? []).map((f) => f.id),
  ]
  return (
    <div
      className={className}
      data-lifting={lifting}
      data-dim={dim}
      data-spot={spotlit}
      data-asking={working || undefined}
      onPointerEnter={(e) => e.pointerType === 'mouse' && light(linked())}
      onPointerLeave={() => setSpotlight(null)}
    >
      <div className="prompt-meta">
        <span className="prompt-badge" aria-hidden="true">
          ?
        </span>
        <span>
          {frame.askedFrom?.length ? 'Pertanyaan lanjutan' : 'Pertanyaan'} · <span className="num">{time(frame.askedAt)}</span>
        </span>
        {status && (
          <span className="prompt-status">
            {working && (
              <span className="rm-think">
                <i style={{ '--k': 0 } as CSSProperties} />
                <i style={{ '--k': 1 } as CSSProperties} />
                <i style={{ '--k': 2 } as CSSProperties} />
              </span>
            )}
            {status}
          </span>
        )}
      </div>
      <p className="prompt-text" title={frame.title}>
        {genesis ? <Words text={frame.title} /> : frame.title}
      </p>
      {frame.askedFrom && frame.askedFrom.length > 0 && (
        <div className="prompt-from">
          <span className="prompt-from-label">dari</span>
          {frame.askedFrom.map((f) => (
            <button
              type="button"
              key={f.id}
              className="prompt-chip"
              title={`Buka "${f.title}"`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => store.get().frames.has(f.id) && focusFrame(editor, f.id)}
              onPointerEnter={(e) => {
                e.stopPropagation()
                if (e.pointerType === 'mouse') light([f.id])
              }}
              onPointerLeave={(e) => {
                e.stopPropagation()
                light(linked())
              }}
            >
              {f.title}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Frame sizes are estimated on the server before anything renders. When the real content (wrapped
 * text, thumbnails, late data) turns out taller, report the height it needs so the frame grows and
 * its question re-packs, instead of clipping rows that cannot be scrolled to.
 */
function useFitContent(
  body: React.RefObject<HTMLDivElement | null>,
  store: ReturnType<typeof boardStore>,
  frame: Frame | undefined,
  settled: boolean,
) {
  const id = frame?.id
  const h = frame?.h
  const skip =
    !frame || frame.userSized || Boolean(frame.kind) || Boolean(frame.ghost) || (frame.blocks.length === 0 && !frame.question?.answer)
  useEffect(() => {
    const el = body.current
    if (!el || skip || !id || h === undefined) return
    let timer = 0
    let asked = h
    const check = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const over = el.scrollHeight - el.clientHeight
        // ask once per height: the frame's new size comes back through the board stream
        if (over > 2 && h + over > asked) {
          asked = h + over + 6
          void store.fit(id, asked)
          return
        }
        // the estimate was too generous: once the agent is done, give the empty space back.
        // Measured in screen pixels and divided by the zoom, so it holds at any zoom level.
        const last = el.lastElementChild
        if (!settled || over > 0 || !last) return
        const box = el.getBoundingClientRect()
        const zoom = box.height / el.offsetHeight || 1
        const pad = Number.parseFloat(getComputedStyle(el).paddingBottom) || 0
        const slack = (box.bottom - last.getBoundingClientRect().bottom) / zoom - pad
        if (slack > 16 && h - slack + 6 < asked) {
          asked = Math.round(h - slack + 6)
          void store.fit(id, asked)
        }
      }, 200)
    }
    const ro = new ResizeObserver(check)
    const watch = () => {
      ro.disconnect()
      ro.observe(el)
      for (const c of el.children) ro.observe(c)
    }
    watch()
    // blocks arriving, or images loading inside them, change the content's height
    const mo = new MutationObserver(() => {
      watch()
      check()
    })
    mo.observe(el, { childList: true, subtree: true })
    const loaded = () => check()
    el.addEventListener('load', loaded, true)
    check()
    return () => {
      ro.disconnect()
      mo.disconnect()
      el.removeEventListener('load', loaded, true)
      window.clearTimeout(timer)
    }
  }, [body, store, id, h, skip, settled])
}

function FrameCard({ boardId, frameId, selected, lifting }: { boardId: string; frameId: string; selected: boolean; lifting: boolean }) {
  const frame = useFrame(boardId, frameId)
  const store = boardStore(boardId)
  const agent = useAgent(boardId, frame?.agentId)
  // one entrance per frame, never replayed when tldraw remounts an off-screen shape
  const first = useFirstTime(`frame:${frameId}`)
  // the board's first question arrives with its own entrance (decided once, at mount)
  // (the frame can arrive a render after the shape; takeGenesis answers the same for the same id)
  const isPrompt = frame?.kind === 'prompt'
  const genesis = useMemo(() => first && isPrompt && takeGenesis(frameId), [first, isPrompt, frameId])
  const celebrating = useCelebrating()
  const [showSource, setShowSource] = useState(false)
  const spot = useSpotlight(boardId)
  const reader = useReader(boardId, frameId)
  const body = useRef<HTMLDivElement>(null)
  useFitContent(body, store, frame, !agent || (agent.status !== 'running' && agent.status !== 'queued' && agent.status !== 'waiting'))
  if (!frame) return null
  // evidence spotlight: the hovered finding's frame and every frame holding its source data step forward
  const isSpot = Boolean(
    spot &&
    (spot.from === frame.id || spot.frames?.includes(frame.id) || frame.blocks.some((b) => 'ref' in b && spot.refs.includes(b.ref))),
  )
  const dim = Boolean(spot && !isSpot)
  // summoned: a frame created by a live agent unfolds from where its cursor lands; anything else fades in
  const summoned = first && agent && (agent.status === 'running' || agent.status === 'queued') && !frame.kind
  const enter = genesis ? ' rm-genesis' : first ? (summoned ? ' rm-unfold' : ' rm-enter') : ''
  if (frame.ghost) {
    return (
      <button
        type="button"
        className={`ghost-frame${enter}`}
        data-dim={dim}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => store.ask(frame.ghost?.prompt ?? frame.title, [], frame.id)}
      >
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
          <path d="M6 2 V10" />
          <path d="M2 6 H10" />
        </svg>
        {frame.title}
      </button>
    )
  }
  if (frame.kind === 'prompt') {
    return (
      <PromptCard
        boardId={boardId}
        frame={frame}
        className={`frame prompt-card${enter}${selected ? ' is-selected' : ''}`}
        lifting={lifting}
        dim={dim}
        spotlit={isSpot && spot?.from !== frame.id}
        genesis={genesis}
      />
    )
  }
  const q = frame.question
  // the agent is still building this frame: skeleton + progress, outlined in the agent's colour
  const working = Boolean(agent && frame.blocks.length === 0 && !q && (agent.status === 'running' || agent.status === 'queued'))
  return (
    <div
      className={`frame${enter}${selected ? ' is-selected' : ''}`}
      data-frame={frame.id}
      data-lifting={lifting}
      data-celebrate={celebrating}
      data-working={working}
      data-dim={dim}
      data-spot={isSpot && spot?.from !== frame.id}
      data-reading={Boolean(reader) || undefined}
      style={
        {
          '--sweep-d': `${Math.min(520, Math.max(0, frame.x) / 3 + Math.max(0, frame.y) / 8)}ms`,
          '--oy': `${Math.min(frame.h * 0.5, 160)}px`,
          '--agent': agent ? agentLook(agent).ring : 'transparent',
          '--reader': reader ? agentLook(reader).color : 'transparent',
        } as CSSProperties
      }
    >
      <div className="frame-head">
        {agent && <AgentTag agent={agent} />}
        <span className="frame-title" title={frame.title}>
          {frame.title}
        </span>
        {frame.subtitle && (
          <span className="muted frame-sub" title={frame.subtitle}>
            {frame.subtitle}
          </span>
        )}
        <span style={{ marginLeft: 'auto' }}>{agent && <StatusText agent={agent} />}</span>
        {!working && <FrameMenu boardId={boardId} frame={frame} onSources={() => setShowSource(true)} />}
      </div>
      <div className="frame-body" ref={body}>
        {frame.blocks.length === 0 &&
          !q &&
          (working || !agent || agent.status === 'waiting' ? (
            <Skeleton intent={frame.intent} />
          ) : (
            // the agent stopped without drawing here: say so instead of shimmering forever
            <p className="frame-empty">
              {agent.status === 'failed'
                ? 'Agen gagal sebelum mengisi frame ini.'
                : agent.status === 'stopped'
                  ? 'Dihentikan sebelum selesai.'
                  : 'Agen selesai tanpa hasil di frame ini.'}
            </p>
          ))}
        {frame.blocks.length === 0 && q?.answer && (
          // an answered question keeps saying what was asked; the answer sits in the footer
          <div className="frame-asked">
            <span className="frame-asked-label">Agen bertanya</span>
            <p className="md">
              <Md text={q.text} />
            </p>
            <div className="frame-asked-options">
              {q.options.map((o) => (
                <span key={o} className="frame-asked-option" data-chosen={o === q.answer || undefined}>
                  {o === q.answer && (
                    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <path d="M2.5 6.5 L5 9 L9.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                  {o}
                </span>
              ))}
            </div>
          </div>
        )}
        {working && agent && (
          <div style={{ marginTop: 'auto' }}>
            <Progress agent={agent} />
          </div>
        )}
        {frame.blocks.map((b, i) => (
          <BlockView
            key={`${frame.id}-${i}-${b.type}`}
            motionKey={`${frame.id}-${i}-${b.type}`}
            boardId={boardId}
            block={b}
            resolved={frame.resolved?.[i] ?? []}
            frame={{ id: frame.id, title: frame.title, evidence: frame.evidence?.[i] ?? [] }}
          />
        ))}
      </div>
      {q && !q.answer && (
        <div className="ask-strip rm-ask-in" onPointerDown={(e) => e.stopPropagation()}>
          <span className="md" style={{ fontSize: 13, lineHeight: '18px', textWrap: 'pretty' }}>
            <Md text={q.text} />
          </span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {q.options.map((o, i) => (
              <button key={o} type="button" className={i === 0 ? 'btn-primary' : 'btn'} onClick={() => store.answer(q.id, o)}>
                {o}
              </button>
            ))}
          </div>
        </div>
      )}
      {(frame.sources.length > 0 || q?.answer) && (
        <div className="frame-foot" style={{ position: 'relative' }}>
          {frame.sources.length > 0 && (
            <button
              type="button"
              className="ghost mono"
              aria-expanded={showSource}
              title="Lihat sumber data"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setShowSource((v) => !v)}
              style={{
                height: 24,
                padding: '0 6px',
                marginLeft: -6,
                fontSize: 11,
                color: 'var(--ink-3)',
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {[...new Set(frame.sources.map((s) => s.split('#')[0]))].join(' · ')}
            </button>
          )}
          {q?.answer && (
            <span
              className="rm-pop"
              style={
                {
                  marginLeft: 'auto',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  height: 20,
                  padding: '0 7px',
                  borderRadius: 6,
                  background: 'rgba(0,0,0,0.045)',
                  color: 'var(--ink-2)',
                  fontSize: 11.5,
                } as CSSProperties
              }
            >
              <span className="rm-icon-in">
                <Check />
              </span>
              {q.answer}
            </span>
          )}
          {showSource && <Provenance boardId={boardId} frame={frame} onClose={() => setShowSource(false)} />}
        </div>
      )}
    </div>
  )
}

class FrameShapeUtil extends ShapeUtil<FrameShape> {
  static override type = FRAME_TYPE
  static override props = { w: T.number, h: T.number, frameId: T.string, boardId: T.string }
  // frames resize (content reflows; the server keeps the user's size), but never rotate
  override canResize = () => true
  override canEdit = () => false
  override hideRotateHandle = () => true
  override onResize(shape: FrameShape, info: TLResizeInfo<FrameShape>) {
    return resizeBox(shape, info, { minWidth: 220, minHeight: 64, maxWidth: 1600, maxHeight: 1400 })
  }

  getDefaultProps(): FrameShape['props'] {
    return { w: 272, h: 120, frameId: '', boardId: '' }
  }
  getGeometry(shape: FrameShape) {
    return new Rectangle2d({ width: shape.props.w, height: shape.props.h, isFilled: true })
  }
  component(shape: FrameShape) {
    const selected = this.editor.getSelectedShapeIds().includes(shape.id)
    // tactile: a frame lifts while it is dragged and settles on drop
    const lifting = selected && this.editor.isIn('select.translating')
    return (
      <HTMLContainer style={{ width: shape.props.w, height: shape.props.h, pointerEvents: 'all', overflow: 'visible' }}>
        <FrameCard boardId={shape.props.boardId} frameId={shape.props.frameId} selected={selected} lifting={lifting} />
      </HTMLContainer>
    )
  }
  getIndicatorPath(shape: FrameShape) {
    const p = new Path2D()
    p.roundRect(0, 0, shape.props.w, shape.props.h, 12)
    return p
  }
}

const shapeUtils = [FrameShapeUtil]
const BoardIdContext = createContext('')
const moveTimers = new WeakMap<Editor, number>()

type Box = { x: number; y: number; w: number; h: number }

function useFrameBoxes(): Record<string, Box> {
  const editor = useEditor()
  return useValue(
    'frame-boxes',
    () => {
      const out: Record<string, Box> = {}
      for (const s of editor.getCurrentPageShapes()) {
        if (s.type !== FRAME_TYPE) continue
        const p = (s as FrameShape).props
        out[p.frameId] = { x: s.x, y: s.y, w: p.w, h: p.h }
      }
      return out
    },
    [editor],
  )
}

/** Behind the frames: arrows. */
function OnCanvas() {
  const { state } = useBoard(useContext(BoardIdContext))
  const boxes = useFrameBoxes()
  const spot = useSpotlight(state.id)
  // a question card's links are already drawn as arrows; beams are for findings → evidence
  const fromPrompt = spot ? state.frames.get(spot.from)?.kind === 'prompt' : false
  const targets =
    spot && !fromPrompt
      ? [...state.frames.values()]
          .filter((f) => f.id !== spot.from && f.blocks.some((b) => 'ref' in b && spot.refs.includes(b.ref)))
          .map((f) => f.id)
      : []
  return (
    <>
      <Regions frames={state.frames} boxes={boxes} />
      <Links arrows={state.arrows} boxes={boxes} focus={fromPrompt ? spot?.from : undefined} frames={state.frames} boardId={state.id} />
      {spot && <Beams from={spot.from} to={targets} boxes={boxes} />}
    </>
  )
}

/** Each question (run) gets a soft region behind its frames, once a board holds more than one. */
function Regions({ frames, boxes }: { frames: Map<string, Frame>; boxes: Record<string, Box> }) {
  const runs = new Map<string, { box: Box; asked?: number }>()
  for (const f of frames.values()) {
    const b = boxes[f.id]
    if (!f.runId || !b) continue
    const r = runs.get(f.runId)
    if (!r) runs.set(f.runId, { box: { ...b }, asked: f.askedAt })
    else {
      const x2 = Math.max(r.box.x + r.box.w, b.x + b.w)
      const y2 = Math.max(r.box.y + r.box.h, b.y + b.h)
      r.box.x = Math.min(r.box.x, b.x)
      r.box.y = Math.min(r.box.y, b.y)
      r.box.w = x2 - r.box.x
      r.box.h = y2 - r.box.y
      r.asked ??= f.askedAt
    }
  }
  if (runs.size < 2) return null
  const PAD = 20
  const ordered = [...runs.values()].toSorted((a, b) => (a.asked ?? 0) - (b.asked ?? 0))
  return (
    <svg style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }} aria-hidden="true">
      {ordered.map(({ box }, i) => (
        <g key={`${box.x}-${box.y}`}>
          <rect
            x={box.x - PAD}
            y={box.y - PAD}
            width={box.w + PAD * 2}
            height={box.h + PAD * 2}
            rx={22}
            fill="rgba(0,0,0,0.022)"
            stroke="rgba(0,0,0,0.05)"
          />
          <text x={box.x - PAD + 4} y={box.y - PAD - 8} fontSize="11.5" fontWeight="500" fill="#6E6F78" fontFamily="var(--font)">
            Pertanyaan {i + 1}
          </text>
        </g>
      ))}
    </svg>
  )
}

/** Light running from a finding to every frame that holds its evidence. */
function Beams({ from, to, boxes }: { from: string; to: string[]; boxes: Record<string, Box> }) {
  const A = boxes[from]
  if (!A) return null
  return (
    <svg style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }} aria-hidden="true">
      {to.map((id) => {
        const B = boxes[id]
        if (!B) return null
        const d = curve(A, B)
        return (
          <g key={id}>
            <path d={d} pathLength={1} className="rm-beam-base rm-draw" style={{ animationDuration: '360ms' }} />
            <path d={d} pathLength={1} className="rm-beam" />
          </g>
        )
      })}
    </svg>
  )
}

/** A smooth connector between the facing edges of two boxes. */
function curve(A: Box, B: Box): string {
  const ac = { x: A.x + A.w / 2, y: A.y + A.h / 2 }
  const bc = { x: B.x + B.w / 2, y: B.y + B.h / 2 }
  const dx = bc.x - ac.x
  const dy = bc.y - ac.y
  const horiz = Math.abs(dx) / (A.w + B.w) > Math.abs(dy) / (A.h + B.h)
  const p1 = horiz ? { x: dx > 0 ? A.x + A.w : A.x, y: ac.y } : { x: ac.x, y: dy > 0 ? A.y + A.h : A.y }
  const p2 = horiz ? { x: dx > 0 ? B.x - 3 : B.x + B.w + 3, y: bc.y } : { x: bc.x, y: dy > 0 ? B.y - 3 : B.y + B.h + 3 }
  const mid = horiz
    ? `C ${(p1.x + p2.x) / 2} ${p1.y}, ${(p1.x + p2.x) / 2} ${p2.y},`
    : `C ${p1.x} ${(p1.y + p2.y) / 2}, ${p2.x} ${(p1.y + p2.y) / 2},`
  return `M ${p1.x} ${p1.y} ${mid} ${p2.x} ${p2.y}`
}

/** In front of the frames: agent cursors. The wrapper follows the camera instantly (panning is
 *  high-frequency, so no transition there); each cursor glides in page space inside it. */
function InFront() {
  const editor = useEditor()
  const { state } = useBoard(useContext(BoardIdContext))
  const boxes = useFrameBoxes()
  const cam = useValue('camera', () => editor.getCamera(), [editor])
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 250,
      }}
    >
      <div
        style={
          {
            position: 'absolute',
            left: 0,
            top: 0,
            transformOrigin: '0 0',
            transform: `scale(${cam.z}) translate(${cam.x}px, ${cam.y}px)`,
            '--iz': 1 / cam.z,
          } as CSSProperties
        }
      >
        <Cursors agents={state.agents} frames={state.frames} boxes={boxes} />
      </div>
      <SelectionBar boardId={state.id} />
      <OffscreenCue frames={state.frames} boxes={boxes} />
    </div>
  )
}

/**
 * The camera is the user's, so new work can land out of view. A quiet pill says how many new
 * frames are off-screen and which way; one click brings them in. A frame counts as seen once it
 * has been on screen.
 */
function OffscreenCue({ frames, boxes }: { frames: Map<string, Frame>; boxes: Record<string, Box> }) {
  const editor = useEditor()
  // what is behind the toolbar or the prompt does not count as seen
  const vp = useValue('viewport', () => usableViewport(editor), [editor])
  // frames already on the board when it opened are not "new"
  const [known] = useState(() => new Set(frames.keys()))
  const [seen] = useState(() => new Set<string>())
  const fresh = [...frames.values()].filter((f) => !known.has(f.id) && !seen.has(f.id) && !f.ghost && boxes[f.id])
  const visible = (b: Box) => b.x < vp.maxX && b.x + b.w > vp.minX && b.y < vp.maxY && b.y + b.h > vp.minY
  for (const f of fresh) if (visible(boxes[f.id])) seen.add(f.id)
  const away = fresh.filter((f) => !seen.has(f.id))
  if (!away.length) return null
  const bx = away.map((f) => boxes[f.id])
  const cx = bx.reduce((a, b) => a + b.x + b.w / 2, 0) / bx.length
  const cy = bx.reduce((a, b) => a + b.y + b.h / 2, 0) / bx.length
  const dx = cx - (vp.minX + vp.maxX) / 2
  const dy = cy - (vp.minY + vp.maxY) / 2
  const arrow = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '→' : '←') : dy > 0 ? '↓' : '↑'
  const working = away.some((f) => f.blocks.length === 0 && !f.kind)
  return (
    <button
      type="button"
      className="rm-offscreen"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => {
        const minX = Math.min(...bx.map((b) => b.x))
        const minY = Math.min(...bx.map((b) => b.y))
        const maxX = Math.max(...bx.map((b) => b.x + b.w))
        const maxY = Math.max(...bx.map((b) => b.y + b.h))
        editor.zoomToBounds(
          { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
          { inset: 96, targetZoom: Math.max(editor.getZoomLevel(), 0.6), animation: { duration: 420, easing: easeInOut } },
        )
      }}
    >
      <span aria-hidden="true" className="num">
        {arrow}
      </span>
      {away.length} frame baru di luar layar{working ? ' · sedang dibuat' : ''}
    </button>
  )
}

/** Actions for what is selected, floating above it. Selecting is high-frequency, so it appears instantly. */
function SelectionBar({ boardId }: { boardId: string }) {
  const editor = useEditor()
  const store = boardStore(boardId)
  const sel = useValue(
    'selection-bar',
    () => {
      if (!editor.isIn('select.idle')) return null // hidden while dragging, resizing or brushing
      const shapes = editor.getSelectedShapes()
      const frames = shapes.filter((s) => s.type === FRAME_TYPE).map((s) => (s as FrameShape).props.frameId)
      const bounds = editor.getSelectionScreenBounds()
      if (!shapes.length || !bounds) return null
      // screen bounds are in window coordinates; this layer starts at the canvas's top-left
      const vp = editor.getViewportScreenBounds()
      return { frames, count: shapes.length, x: bounds.x - vp.x + bounds.w / 2, y: bounds.y - vp.y }
    },
    [editor],
  )
  if (!sel) return null
  const frames = sel.frames.map((id) => store.get().frames.get(id)).filter((f): f is Frame => Boolean(f && !f.ghost))
  const titles = frames.map((f) => `“${f.title}”`)
  const one = frames.length === 1 ? frames[0] : undefined
  const act = (text: string) => setPromptDraft(text)
  return (
    <div
      className="sel-bar"
      style={{ left: sel.x, top: Math.max(8, sel.y - 46) }}
      onPointerDown={(e) => e.stopPropagation()}
      role="toolbar"
      aria-label="Aksi untuk yang dipilih"
    >
      <span className="num muted" style={{ fontSize: 12, padding: '0 6px 0 4px' }}>
        {sel.count} dipilih
      </span>
      <button type="button" className="ghost" onClick={() => act('')}>
        Tanya
      </button>
      {frames.length >= 2 && (
        <>
          <button
            type="button"
            className="ghost"
            onClick={() => act(`Bandingkan ${titles.join(' dan ')}: apa persamaan dan perbedaannya?`)}
          >
            Bandingkan
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => act(`Ringkas temuan dari ${titles.join(', ')} dalam 3 poin, dengan buktinya.`)}
          >
            Ringkas
          </button>
        </>
      )}
      {one && one.blocks.length > 0 && !one.kind && (
        <button type="button" className="ghost" onClick={() => void store.fork(one.id)}>
          Cabangkan
        </button>
      )}
      <span style={{ width: 1, height: 16, background: 'rgba(0,0,0,0.08)' }} />
      <button
        type="button"
        className="ghost"
        style={{ color: 'var(--down)' }}
        onClick={() => editor.deleteShapes(editor.getSelectedShapeIds())}
        title="Hapus (Delete)"
      >
        Hapus
      </button>
    </div>
  )
}
const components = { OnTheCanvas: OnCanvas, InFrontOfTheCanvas: InFront }

// Question links are blue (the user's thread through the board); agents' own arrows stay grey.
const LINK = {
  grey: '#B4B5BB',
  ask: '#A9C9EC',
  strong: '#006BCD',
}

function ArrowPath({
  a,
  d,
  start,
  labelAt,
  focus,
  onHover,
}: {
  a: Arrow
  d: string
  start: { x: number; y: number }
  labelAt: { x: number; y: number }
  /** a question card or this arrow is hovered: true for the links in focus, false for every other arrow */
  focus?: boolean
  /** hovering the line itself: what it connects lights up and a flow runs along it */
  onHover?: (e: React.PointerEvent<SVGPathElement> | null) => void
}) {
  // arrows draw from source to target the first time they appear
  const first = useFirstTime(`arrow:${a.id}`)
  const question = a.kind === 'ask' || a.kind === 'context'
  const dashed = a.kind === 'evidence' || a.kind === 'context'
  const color = focus ? LINK.strong : !question ? LINK.grey : LINK.ask
  const head = focus ? 'rm-head-strong' : !question ? 'rm-head' : 'rm-head-ask'
  return (
    <g style={{ opacity: focus === false ? 0.25 : 1, transition: 'opacity 160ms ease-out' }}>
      <path
        d={d}
        pathLength={dashed ? undefined : 1}
        className={first ? (dashed ? 'rm-fade' : 'rm-draw') : undefined}
        fill="none"
        stroke={color}
        strokeWidth={focus ? 1.75 : question ? 1.25 : 1.5}
        strokeDasharray={a.kind === 'context' ? '5 4' : dashed ? '3 3' : undefined}
      />
      {question && <circle cx={start.x} cy={start.y} r={2.5} fill={color} className={first ? 'rm-fade' : undefined} />}
      <path
        d={d}
        fill="none"
        stroke="transparent"
        markerEnd={`url(#${head})`}
        className={first ? 'rm-fade' : undefined}
        style={{ '--d': '480ms' } as CSSProperties}
      />
      {/* in focus: dashes travel from source to target, so the direction reads at a glance */}
      {focus && <path d={d} fill="none" stroke={LINK.strong} strokeWidth={1.75} className="rm-flow" strokeLinecap="round" />}
      {onHover && (
        <path
          d={d}
          className="rm-link-hit"
          fill="none"
          stroke="transparent"
          strokeWidth={14}
          style={{ pointerEvents: 'stroke', cursor: 'default' }}
          onPointerEnter={(e) => e.pointerType === 'mouse' && onHover(e)}
          onPointerMove={(e) => e.pointerType === 'mouse' && onHover(e)}
          onPointerLeave={() => onHover(null)}
        />
      )}
      {a.label && (
        <text
          x={labelAt.x}
          y={labelAt.y}
          fontSize="11"
          fill="#6E6F78"
          textAnchor="middle"
          fontFamily="var(--font)"
          className={first ? 'rm-fade' : undefined}
          style={{ '--d': '300ms' } as CSSProperties}
        >
          {a.label}
        </text>
      )}
    </g>
  )
}

const LINK_KIND: Record<NonNullable<Arrow['kind']>, string> = {
  ask: 'Pertanyaan → jawaban',
  context: 'Pertanyaan lanjutan dari',
  evidence: 'Bukti',
  flow: 'Alur',
}

const short = (s: string, n = 52) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** Arrows between frames, drawn in page space so they follow frames while dragged. */
function Links({
  arrows,
  boxes,
  focus,
  frames,
  boardId,
}: {
  arrows: Arrow[]
  boxes: Record<string, Box>
  focus?: string
  frames: Map<string, Frame>
  boardId: string
}) {
  const [hot, setHot] = useState<string | null>(null)
  const title = (id: string) => {
    const f = frames.get(id)
    return short(f?.kind === 'prompt' ? `“${f.title}”` : (f?.title ?? 'Frame'))
  }
  const hover = (a: Arrow, e: React.PointerEvent<SVGPathElement> | null) => {
    if (!e) {
      setHot(null)
      setSpotlight(null)
      showTip(null)
      return
    }
    if (hot !== a.id) {
      setHot(a.id)
      // both ends light up, the rest of the board steps back
      setSpotlight({ board: boardId, from: a.from, refs: [], frames: [a.from, a.to] })
    }
    showTip(
      {
        x: e.clientX,
        y: e.clientY,
        title: LINK_KIND[a.kind ?? 'flow'],
        lines: [
          { label: 'Dari', value: title(a.from) },
          { label: 'Ke', value: title(a.to) },
          // a note that only repeats the kind ("bukti" on an evidence link) adds nothing
          ...(a.label && !LINK_KIND[a.kind ?? 'flow'].toLowerCase().startsWith(a.label.toLowerCase())
            ? [{ label: 'Catatan', value: a.label }]
            : []),
        ],
      },
      e.currentTarget,
    )
  }
  // the pointer jumped off the line without a leave event: let go of the highlight too
  useEffect(() => {
    if (!hot) return
    const check = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.classList.contains('rm-link-hit')) return
      setHot(null)
      setSpotlight(null)
    }
    window.addEventListener('pointermove', check, true)
    window.addEventListener('pointerdown', check, true)
    return () => {
      window.removeEventListener('pointermove', check, true)
      window.removeEventListener('pointerdown', check, true)
    }
  }, [hot])
  return (
    <svg style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }} aria-hidden="true">
      <defs>
        {(
          [
            ['rm-head', LINK.grey],
            ['rm-head-ask', LINK.ask],
            ['rm-head-strong', LINK.strong],
          ] as const
        ).map(([id, fill]) => (
          <marker key={id} id={id} viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L6 3 L0 6 Z" fill={fill} />
          </marker>
        ))}
      </defs>
      {arrows.map((a) => {
        const A = boxes[a.from]
        const B = boxes[a.to]
        if (!A || !B) return null
        // connect the facing edges' midpoints
        const ac = { x: A.x + A.w / 2, y: A.y + A.h / 2 }
        const bc = { x: B.x + B.w / 2, y: B.y + B.h / 2 }
        const dx = bc.x - ac.x
        const dy = bc.y - ac.y
        const horiz = Math.abs(dx) / (A.w + B.w) > Math.abs(dy) / (A.h + B.h)
        const p1 = horiz ? { x: dx > 0 ? A.x + A.w : A.x, y: ac.y } : { x: ac.x, y: dy > 0 ? A.y + A.h : A.y }
        const p2 = horiz ? { x: dx > 0 ? B.x - 3 : B.x + B.w + 3, y: bc.y } : { x: bc.x, y: dy > 0 ? B.y - 3 : B.y + B.h + 3 }
        const mid = horiz
          ? `C ${(p1.x + p2.x) / 2} ${p1.y}, ${(p1.x + p2.x) / 2} ${p2.y},`
          : `C ${p1.x} ${(p1.y + p2.y) / 2}, ${p2.x} ${(p1.y + p2.y) / 2},`
        return (
          <ArrowPath
            key={a.id}
            a={a}
            d={`M ${p1.x} ${p1.y} ${mid} ${p2.x} ${p2.y}`}
            start={p1}
            labelAt={{ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 - 6 }}
            focus={hot ? a.id === hot : focus ? a.from === focus || a.to === focus : undefined}
            onHover={(e) => hover(a, e)}
          />
        )
      })}
    </svg>
  )
}

/** Live agent cursors: each working agent's pointer glides to the frame it is working on. */
function Cursors({ agents, frames, boxes }: { agents: Agent[]; frames: Map<string, Frame>; boxes: Record<string, Box> }) {
  const all = [...frames.values()]
  const prompt = all.filter((f) => f.kind === 'prompt').at(-1)
  const lastPromptBox = prompt ? boxes[prompt.id] : undefined
  // only agents that are actually doing something get a cursor; queued ones wait off-stage
  const active = agents.filter((a) => a.status === 'running' || a.status === 'waiting')
  // re-check once a second while someone is reading, so a finished read lets the cursor go
  const now = useNow(active.some((a) => a.reading) ? 1000 : 0)
  type Spot = {
    a: Agent
    x: number
    y: number
    wander: number
    origin: { x: number; y: number }
    delay: number
    scan?: Box[]
  }
  const spots: Spot[] = []
  // agents still scouting (no frame yet) share their question card: spread them on an arc around it
  const scouting = new Map<string, number>()
  active.forEach((a, i) => {
    const own = all.filter((f) => f.agentId === a.id && !f.ghost).at(-1)
    // each agent comes from the question it answers (a follow-up has its own card)
    const promptKey = (a.promptId && boxes[a.promptId] && a.promptId) || prompt?.id || ''
    const promptBox = boxes[promptKey] ?? lastPromptBox
    const box = (own && boxes[own.id]) || promptBox
    if (!box) return
    const origin = promptBox ? { x: promptBox.x + promptBox.w / 2, y: promptBox.y + promptBox.h / 2 } : { x: box.x, y: box.y }
    // reading another frame's data: go into that frame and scan it
    const scan = isReading(a, now) ? a.reading!.frames.map((id) => boxes[id]).filter(Boolean) : []
    if (scan.length && a.status === 'running') {
      spots.push({ a, x: scan[0].x, y: scan[0].y, wander: 0, origin, delay: i * 140, scan })
      return
    }
    let x: number
    let y: number
    let wander: number
    if (!own) {
      // around the card's lower half, each at its own angle, like a team fanning out to look
      const k = scouting.get(promptKey) ?? 0
      scouting.set(promptKey, k + 1)
      const angle = ((18 + ((k * 47) % 150)) * Math.PI) / 180
      x = origin.x + Math.cos(angle) * (box.w / 2 + 46)
      y = origin.y + Math.sin(angle) * (box.h / 2 + 40)
      wander = 26
    } else if (own.blocks.length === 0 && !own.question) {
      // building: over the skeleton, near the point its frame unfolded from (see --ox/--oy), scanning it
      x = box.x + box.w * 0.62
      y = box.y + Math.min(box.h * 0.5, 160)
      wander = 22
    } else {
      // done drawing or waiting for you: park just outside the frame's right edge, off the content
      x = box.x + box.w + 8
      y = a.status === 'waiting' ? box.y + box.h - 70 : box.y + 14
      wander = a.status === 'waiting' ? 0 : 5
    }
    spots.push({ a, x, y, wander, origin, delay: i * 140 })
  })
  // no two labels on top of each other: a cursor that lands on another slides down below it
  const placed: Spot[] = []
  for (const s of spots.filter((p) => !p.scan).toSorted((p, q) => p.y - q.y)) {
    while (placed.some((p) => Math.abs(p.x - s.x) < 120 && Math.abs(p.y - s.y) < 30)) s.y += 30
    placed.push(s)
  }
  return (
    <>
      {spots.map((s) => (
        <AgentCursor key={s.a.id} agent={s.a} to={{ x: s.x, y: s.y }} from={s.origin} wander={s.wander} delay={s.delay} scan={s.scan} />
      ))}
    </>
  )
}

/** How long a read keeps the cursor scanning after the tool call that used the data. */
const READ_MS = 8000
const isReading = (a: Agent, now: number) => Boolean(a.reading && now - a.reading.at < READ_MS)

/** Current time, refreshed every `every` ms (0: not refreshed). */
function useNow(every: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!every) return
    const id = window.setInterval(() => setNow(Date.now()), every)
    return () => window.clearInterval(id)
  }, [every])
  return now
}

/** The agent reading this frame right now, if any: the frame shows a scan band in its colour. */
function useReader(boardId: string, frameId: string): Agent | undefined {
  const store = boardStore(boardId)
  const readers = useSyncExternalStore(
    store.subscribe,
    () => store.get().agents,
    () => [] as Agent[],
  )
  const candidates = readers.filter((a) => a.status === 'running' && a.reading?.frames.includes(frameId))
  const now = useNow(candidates.length ? 1000 : 0)
  return candidates.find((a) => isReading(a, now))
}

/** Stable pseudo-random in [0, 1) from a string: every agent wanders its own way. */
function hash01(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function AgentCursor({
  agent,
  to,
  from,
  wander,
  delay,
  scan,
}: {
  agent: Agent
  to: { x: number; y: number }
  from: { x: number; y: number }
  /** frames being read: the cursor sweeps across them line by line, like eyes reading */
  scan?: Box[]
  /** how far (px) a working cursor drifts around its spot, so it never sits frozen */
  wander: number
  /** launch stagger: cursors leave the question card one after another, not as a clump */
  delay: number
}) {
  // render once at the origin, then on the next frames move to the target so the transition runs
  const [launched, setLaunched] = useState(false)
  const [settled, setSettled] = useState(false)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let raf2 = 0
    let raf1 = 0
    const go = window.setTimeout(() => {
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setLaunched(true))
      })
    }, delay)
    const t = window.setTimeout(() => setSettled(true), 1200 + delay)
    return () => {
      window.clearTimeout(go)
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
      window.clearTimeout(t)
    }
  }, [delay])
  const look = agentLook(agent)
  // running = still fetching/drawing; 'waiting' means it is asking you, so it stops "thinking"
  const thinking = agent.status === 'running'
  const scanning = Boolean(scan?.length) && launched && !reducedMotion()
  const drifting = !scanning && settled && thinking && wander > 0 && !reducedMotion()
  // drift: every couple of seconds (own rhythm per agent) glide to a new nearby point;
  // scanning: a quicker beat, one stop per step of the sweep
  useEffect(() => {
    if (!drifting && !scanning) return
    const every = scanning ? 620 : 1900 + hash01(agent.id) * 1600
    const id = window.setInterval(() => setTick((n) => n + 1), every)
    return () => window.clearInterval(id)
  }, [drifting, scanning, agent.id])
  const off = drifting
    ? {
        x: (hash01(`${agent.id}:x:${tick}`) * 2 - 1) * wander,
        y: (hash01(`${agent.id}:y:${tick}`) * 2 - 1) * wander * 0.7,
      }
    : { x: 0, y: 0 }
  let p = launched ? { x: to.x + off.x, y: to.y + off.y } : from
  if (scan?.length && launched) {
    // zigzag down the frame body: left → right on one line, back left on the next, then the next frame
    const rows = 4
    const steps = rows * 2
    const b = scan[Math.floor(tick / steps) % scan.length]
    const s = scanning ? tick % steps : 1
    const row = Math.floor(s / 2)
    const rightward = row % 2 === 0
    const atEnd = s % 2 === 1
    const left = b.x + 18
    const right = b.x + Math.max(40, b.w - 70)
    p = {
      x: rightward === atEnd ? right : left,
      y: b.y + 52 + ((b.h - 90) * row) / (rows - 1),
    }
  }
  const at = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`
  return (
    <>
      {/* comet trail: three dots on the same path, each a little later and fainter, gone once it lands */}
      {[0, 1, 2].map((k) => (
        <span
          key={k}
          className="rm-trail"
          aria-hidden="true"
          style={
            {
              transform: at,
              '--t': `${780 + k * 90}ms`,
              background: look.color,
              opacity: settled || !launched ? 0 : 0.5 - k * 0.15,
            } as CSSProperties
          }
        />
      ))}
      {/* outer element moves (transition), inner element pops in once (animation): kept apart so
          the entrance animation never holds `transform` and blocks the glide */}
      {/* the launch is a quick glide; drifting afterwards is slower and softer */}
      <div
        className="rm-cursor"
        style={{ transform: at, transitionDuration: scanning ? '600ms, 200ms' : settled ? '1500ms, 200ms' : undefined }}
        aria-hidden="true"
      >
        <span className="rm-cursor-in">
          {/* still working: a soft pulse at the pointer tip, so a parked cursor never looks idle */}
          {thinking && <span className="rm-cursor-halo" style={{ background: look.color }} />}
          <svg width="14" height="16" viewBox="0 0 14 16">
            <path
              d="M1 1 L1 13 L4.5 9.8 L7 15 L9 14.2 L6.6 9 L11.5 9 Z"
              fill={look.color}
              stroke="#fff"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </svg>
          <span className="rm-cursor-label" style={{ background: look.color, color: look.onColor }}>
            {agent.name}
            {thinking && (
              <span className="rm-think">
                <i style={{ '--k': 0 } as CSSProperties} />
                <i style={{ '--k': 1 } as CSSProperties} />
                <i style={{ '--k': 2 } as CSSProperties} />
              </span>
            )}
          </span>
        </span>
      </div>
    </>
  )
}

/** Keep tldraw shapes in step with the server board. The server owns frame data; tldraw owns the camera. */
/** Frames the user is moving or resizing right now: the server's copy is stale until the PATCH lands. */
const localEdits = new Map<string, number>()
let syncing = false
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

function sync(editor: Editor, boardId: string, frames: Map<string, Frame>) {
  const want = new Set<TLShapeId>()
  const moves: Array<{ id: TLShapeId; type: typeof FRAME_TYPE; x: number; y: number }> = []
  syncing = true
  editor.run(
    () => {
      for (const f of frames.values()) {
        const id = shapeIdFor(f.id)
        want.add(id)
        const existing = editor.getShape<FrameShape>(id)
        if (!existing) {
          editor.createShape<FrameShape>({ id, type: FRAME_TYPE, x: f.x, y: f.y, props: { w: f.w, h: f.h, frameId: f.id, boardId } })
          continue
        }
        if ((localEdits.get(f.id) ?? 0) > Date.now()) continue
        if (existing.props.w !== f.w || existing.props.h !== f.h) {
          editor.updateShape<FrameShape>({ id, type: FRAME_TYPE, props: { ...existing.props, w: f.w, h: f.h } })
        }
        // server moves apply to every frame, the user's dragged ones too: when a question above grows, its
        // whole region below shifts together (a frame being dragged right now is skipped above)
        if (existing.x !== f.x || existing.y !== f.y) moves.push({ id, type: FRAME_TYPE, x: f.x, y: f.y })
      }
      for (const s of editor.getCurrentPageShapes()) {
        if (s.type === FRAME_TYPE && !want.has(s.id)) editor.deleteShape(s.id)
      }
    },
    { history: 'ignore' },
  )
  syncing = false
  // layout moves by the server (tidy, a frame growing) glide instead of jumping: on-screen movement → ease-in-out
  if (moves.length) editor.animateShapes(moves, { animation: { duration: 420, easing: easeInOut } })
}

/** The part of the page the user can actually see: minus the toolbar on top and the prompt below. */
function usableViewport(editor: Editor) {
  const vp = editor.getViewportPageBounds()
  const z = editor.getZoomLevel()
  const top = 64 / z
  const bottom = 120 / z
  return { minX: vp.minX, maxX: vp.maxX, minY: vp.minY + top, maxY: vp.maxY - bottom, width: vp.width, height: vp.height }
}

/** Bring one frame into view at a readable zoom and select it. */
export function focusFrame(editor: Editor, frameId: string) {
  const id = shapeIdFor(frameId)
  const bounds = editor.getShapePageBounds(id)
  if (!bounds) return
  editor.select(id)
  editor.zoomToBounds(bounds, { inset: 120, targetZoom: 1, animation: { duration: 280, easing: (t) => 1 - (1 - t) ** 3 } })
}

/** Fit every frame in view, never zooming in past 100%. */
export function fitAll(editor: Editor, animate = true) {
  const bounds = editor.getCurrentPageBounds()
  if (!bounds) return
  editor.zoomToBounds(bounds, {
    // room for the toolbar on top and the prompt at the bottom
    inset: 88,
    targetZoom: 1,
    animation: animate ? { duration: 280, easing: (t) => 1 - (1 - t) ** 3 } : undefined,
  })
}

export function Canvas({
  boardId,
  state,
  follow,
  onUserCamera,
  onSelect,
  onEditor,
}: {
  boardId: string
  state: BoardState
  /** While true, the camera keeps every new frame in view (until the user pans or zooms). */
  follow: boolean
  onUserCamera: () => void
  onSelect: (sel: { frames: string[]; notes: string[] }) => void
  onEditor: (e: Editor) => void
}) {
  const editorRef = useRef<Editor | null>(null)
  const count = useRef(0)
  // question cards the camera already reacted to (a card arrives as a frame, then becomes a question)
  const handled = useRef<Set<string>>(new Set())

  useEffect(() => {
    const ed = editorRef.current
    if (!ed) return
    sync(ed, boardId, state.frames)
    // a question asked just now (not one loaded with an old board)
    const asked = [...state.frames.values()].find(
      (f) => f.kind === 'prompt' && !handled.current.has(f.id) && Date.now() - (f.askedAt ?? 0) < 15_000,
    )
    for (const f of state.frames.values()) if (f.kind === 'prompt') handled.current.add(f.id)
    if (follow && state.frames.size !== count.current) {
      // the user asked to follow the agents
      fitAll(ed, count.current > 0)
    } else if (asked) {
      // the camera is the user's: never zoom. A question they just asked gets a gentle pan (same
      // zoom) only if it is out of view, or if the board was empty, so its work unfolds on screen.
      const b = ed.getShapePageBounds(shapeIdFor(asked.id))
      const vp = usableViewport(ed)
      const out = b && (b.minX < vp.minX || b.maxX > vp.maxX || b.minY < vp.minY || b.maxY > vp.maxY)
      if (b && (out || count.current === 0))
        ed.centerOnPoint(
          // the card near the top left, room for its frames to the right and below
          { x: b.minX - 48 + vp.width / 2, y: b.minY - 72 + vp.height / 2 },
          { animation: { duration: count.current === 0 ? 0 : 520, easing: easeInOut } },
        )
    } else if (count.current === 0 && state.frames.size > 0) {
      // an existing board arriving: show all of it once
      fitAll(ed, false)
    }
    count.current = state.frames.size
  }, [state.frames, boardId, follow])

  return (
    <BoardIdContext.Provider value={boardId}>
      <div
        style={{ position: 'absolute', inset: 0 }}
        onWheel={onUserCamera}
        onPointerDown={(e) => {
          if (e.button === 1 || editorRef.current?.getCurrentToolId() === 'hand') onUserCamera()
        }}
      >
        <Tldraw
          licenseKey={import.meta.env.VITE_TLDRAW_LICENSE_KEY}
          shapeUtils={shapeUtils}
          hideUi
          components={components}
          onMount={(editor) => {
            editorRef.current = editor
            onEditor(editor)
            editor.user.updateUserPreferences({ colorScheme: 'light' })
            editor.updateInstanceState({ isGridMode: true })
            const initial = boardStore(boardId).get().frames
            sync(editor, boardId, initial)
            // a board that is already loaded opens fitted, once; after that the camera is the user's
            if (initial.size) fitAll(editor, false)
            count.current = initial.size
            for (const f of initial.values()) if (f.kind === 'prompt') handled.current.add(f.id)
            // The user moving or resizing a frame pins it (and its size) on the server.
            const off = editor.sideEffects.registerAfterChangeHandler('shape', (prev, next, source) => {
              if (syncing || source !== 'user' || next.type !== FRAME_TYPE) return
              const a = prev as FrameShape
              const b = next as FrameShape
              const resized = a.props.w !== b.props.w || a.props.h !== b.props.h
              if (a.x === b.x && a.y === b.y && !resized) return
              const f = b.props.frameId
              localEdits.set(f, Date.now() + 1500)
              clearTimeout(moveTimers.get(editor))
              moveTimers.set(
                editor,
                window.setTimeout(
                  () =>
                    boardStore(boardId).moveFrame(
                      f,
                      b.x,
                      b.y,
                      resized || b.props.w !== a.props.w ? b.props.w : undefined,
                      resized ? b.props.h : undefined,
                    ),
                  250,
                ),
              )
            })
            // Delete/Backspace removes the frame for real (the server owns frames)
            const offDel = editor.sideEffects.registerAfterDeleteHandler('shape', (shape, source) => {
              if (syncing || source !== 'user' || shape.type !== FRAME_TYPE) return
              void boardStore(boardId).removeFrame((shape as FrameShape).props.frameId)
            })
            const offSel = editor.store.listen(
              () => {
                const shapes = editor.getSelectedShapes()
                const frames = shapes.filter((s) => s.type === FRAME_TYPE).map((s) => (s as FrameShape).props.frameId)
                // the user's own sticky notes travel as context too
                const notes = shapes
                  .filter((s) => s.type === 'note')
                  .map((s) => editor.getShapeUtil(s).getText(s)?.trim() ?? '')
                  .filter(Boolean)
                onSelect({ frames, notes })
              },
              { scope: 'session' },
            )
            return () => {
              off()
              offDel()
              offSel()
            }
          }}
        />
      </div>
    </BoardIdContext.Provider>
  )
}

export type { Agent }
