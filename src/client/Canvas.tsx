import { type CSSProperties, createContext, useContext, useEffect, useRef, useState } from 'react'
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
import { toast } from 'sonner'
import { BlockView, useDataRef } from './blocks'
import { setPromptDraft, useCelebrating, useFirstTime, useSpotlight } from './fx'
import { type BoardState, boardStore, useAgent, useBoard, useFrame } from './store'
import { AgentTag, Check, StatusText, agentLook } from './ui'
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

function FrameCard({ boardId, frameId, selected, lifting }: { boardId: string; frameId: string; selected: boolean; lifting: boolean }) {
  const frame = useFrame(boardId, frameId)
  const store = boardStore(boardId)
  const agent = useAgent(boardId, frame?.agentId)
  // one entrance per frame, never replayed when tldraw remounts an off-screen shape
  const first = useFirstTime(`frame:${frameId}`)
  const celebrating = useCelebrating()
  const [showSource, setShowSource] = useState(false)
  const spot = useSpotlight(boardId)
  if (!frame) return null
  // evidence spotlight: the hovered finding's frame and every frame holding its source data step forward
  const isSpot = Boolean(spot && (spot.from === frame.id || frame.blocks.some((b) => 'ref' in b && spot.refs.includes(b.ref))))
  const dim = Boolean(spot && !isSpot)
  // summoned: a frame created by a live agent unfolds from where its cursor lands; anything else fades in
  const summoned = first && agent && (agent.status === 'running' || agent.status === 'queued') && !frame.kind
  const enter = first ? (summoned ? ' rm-unfold' : ' rm-enter') : ''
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
      <div
        className={`frame${enter}${selected ? ' is-selected' : ''}`}
        data-lifting={lifting}
        data-dim={dim}
        style={{ justifyContent: 'center', padding: '0 14px', gap: 3 }}
      >
        <span className="num muted" style={{ fontSize: 11.5 }}>
          Kamu · {time(frame.askedAt)}
        </span>
        <span
          style={{
            fontSize: 14,
            fontWeight: 500,
            letterSpacing: '-0.005em',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {frame.title}
        </span>
      </div>
    )
  }
  const q = frame.question
  // the agent is still building this frame: skeleton + progress, outlined in the agent's colour
  const working = Boolean(agent && frame.blocks.length === 0 && !q && (agent.status === 'running' || agent.status === 'queued'))
  return (
    <div
      className={`frame${enter}${selected ? ' is-selected' : ''}`}
      data-lifting={lifting}
      data-celebrate={celebrating}
      data-working={working}
      data-dim={dim}
      data-spot={isSpot && spot?.from !== frame.id}
      style={
        {
          '--sweep-d': `${Math.min(520, Math.max(0, frame.x) / 3 + Math.max(0, frame.y) / 8)}ms`,
          '--oy': `${Math.min(frame.h * 0.5, 160)}px`,
          '--agent': agent ? agentLook(agent).ring : 'transparent',
        } as CSSProperties
      }
    >
      <div className="frame-head">
        {agent && <AgentTag agent={agent} />}
        <span style={{ fontWeight: 500 }}>{frame.title}</span>
        {frame.subtitle && <span className="muted">{frame.subtitle}</span>}
        <span style={{ marginLeft: 'auto' }}>{agent && <StatusText agent={agent} />}</span>
      </div>
      <div className="frame-body">
        {frame.blocks.length === 0 && !q && <Skeleton intent={frame.intent} />}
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
          <span style={{ fontSize: 13, lineHeight: '18px', textWrap: 'pretty' }}>{q.text}</span>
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
              }}
            >
              {frame.sources.join(' · ')}
            </button>
          )}
          {frame.blocks.length > 0 && (
            <button
              type="button"
              className="ghost"
              title="Cabangkan: salin frame ini di sebelahnya untuk mencoba variasi"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() =>
                void store
                  .fork(frame.id)
                  .then((r) =>
                    r.ok
                      ? toast('Cabang dibuat', { description: 'Pilih cabangnya lalu tanya, mis. “ganti periode ke 3 bulan”.' })
                      : toast('Tidak bisa dicabangkan', { description: r.error }),
                  )
              }
              style={{ height: 24, padding: '0 6px', marginLeft: 'auto', fontSize: 11.5, flexShrink: 0 }}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="3.5" cy="3" r="1.5" />
                <circle cx="3.5" cy="11" r="1.5" />
                <circle cx="10.5" cy="5" r="1.5" />
                <path d="M3.5 4.5 V9.5" />
                <path d="M10.5 6.5 C10.5 9 3.5 8 3.5 9.5" />
              </svg>
              Cabangkan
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
  const targets = spot
    ? [...state.frames.values()]
        .filter((f) => f.id !== spot.from && f.blocks.some((b) => 'ref' in b && spot.refs.includes(b.ref)))
        .map((f) => f.id)
    : []
  return (
    <>
      <Regions frames={state.frames} boxes={boxes} />
      <Links arrows={state.arrows} boxes={boxes} />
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
    </div>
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

function ArrowPath({ a, d, labelAt }: { a: Arrow; d: string; labelAt: { x: number; y: number } }) {
  // arrows draw from source to target the first time they appear
  const first = useFirstTime(`arrow:${a.id}`)
  const dashed = a.kind === 'evidence'
  return (
    <g>
      <path
        d={d}
        pathLength={dashed ? undefined : 1}
        className={first ? (dashed ? 'rm-fade' : 'rm-draw') : undefined}
        fill="none"
        stroke="#B4B5BB"
        strokeWidth={1.5}
        strokeDasharray={dashed ? '3 3' : undefined}
      />
      <path
        d={d}
        fill="none"
        stroke="transparent"
        markerEnd="url(#rm-head)"
        className={first ? 'rm-fade' : undefined}
        style={{ '--d': '480ms' } as CSSProperties}
      />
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

/** Arrows between frames, drawn in page space so they follow frames while dragged. */
function Links({ arrows, boxes }: { arrows: Arrow[]; boxes: Record<string, Box> }) {
  return (
    <svg style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }} aria-hidden="true">
      <defs>
        <marker id="rm-head" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0 L6 3 L0 6 Z" fill="#B4B5BB" />
        </marker>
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
            labelAt={{ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 - 6 }}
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
  const promptBox = prompt ? boxes[prompt.id] : undefined
  // only agents that are actually doing something get a cursor; queued ones wait off-stage
  const active = agents.filter((a) => a.status === 'running' || a.status === 'waiting')
  return (
    <>
      {active.map((a, i) => {
        const own = all.filter((f) => f.agentId === a.id && !f.ghost).at(-1)
        const box = (own && boxes[own.id]) || promptBox
        if (!box) return null
        const jitter = ((a.id.charCodeAt(a.id.length - 1) % 5) - 2) * 6
        let x: number
        let y: number
        if (!own) {
          // no frame yet: hover just under the question card, fanned out
          x = box.x + 40 + i * 26
          y = box.y + box.h + 14
        } else if (own.blocks.length === 0 && !own.question) {
          // building: over the skeleton, at the exact point its frame unfolded from (see --ox/--oy)
          x = box.x + box.w * 0.62
          y = box.y + Math.min(box.h * 0.5, 160)
        } else {
          // done drawing or waiting for you: park just outside the frame's right edge, off the content
          x = box.x + box.w + 8
          y = a.status === 'waiting' ? box.y + box.h - 70 : box.y + 14 + jitter
        }
        // summon: every cursor first appears at the centre of the question card and flies out
        const origin = promptBox ? { x: promptBox.x + promptBox.w / 2, y: promptBox.y + promptBox.h / 2 } : { x, y }
        return <AgentCursor key={a.id} agent={a} to={{ x, y }} from={origin} />
      })}
    </>
  )
}

function AgentCursor({ agent, to, from }: { agent: Agent; to: { x: number; y: number }; from: { x: number; y: number } }) {
  // render once at the origin, then on the next frames move to the target so the transition runs
  const [launched, setLaunched] = useState(false)
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setLaunched(true))
    })
    const t = window.setTimeout(() => setSettled(true), 1200)
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
      window.clearTimeout(t)
    }
  }, [])
  const look = agentLook(agent)
  const p = launched ? to : from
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
      <div className="rm-cursor" style={{ transform: at }} aria-hidden="true">
        <span className="rm-cursor-in">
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
        if (!f.pinned && (existing.x !== f.x || existing.y !== f.y)) moves.push({ id, type: FRAME_TYPE, x: f.x, y: f.y })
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
    inset: 48,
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

  useEffect(() => {
    const ed = editorRef.current
    if (!ed) return
    sync(ed, boardId, state.frames)
    if (follow && state.frames.size !== count.current) fitAll(ed, count.current > 0)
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
            sync(editor, boardId, boardStore(boardId).get().frames)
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
