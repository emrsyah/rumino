import { createContext, useContext, useEffect, useRef } from 'react'
import {
  type Editor,
  HTMLContainer,
  Rectangle2d,
  ShapeUtil,
  T,
  type TLShape,
  type TLShapeId,
  Tldraw,
  createShapeId,
  useEditor,
  useValue,
} from 'tldraw'
import type { Agent, Arrow, Frame } from '#/harness/board'
import { BlockView } from './blocks'
import { type BoardState, boardStore, useAgent, useBoard, useFrame } from './store'
import { AgentTag, StatusText } from './ui'

const FRAME_TYPE = 'rm-frame'

declare module 'tldraw' {
  export interface TLGlobalShapePropsMap {
    [FRAME_TYPE]: { w: number; h: number; frameId: string; boardId: string }
  }
}

type FrameShape = TLShape<typeof FRAME_TYPE>

export const shapeIdFor = (frameId: string): TLShapeId => createShapeId(frameId)

function FrameCard({ boardId, frameId, selected }: { boardId: string; frameId: string; selected: boolean }) {
  const frame = useFrame(boardId, frameId)
  const store = boardStore(boardId)
  const agent = useAgent(boardId, frame?.agentId)
  if (!frame) return null
  if (frame.ghost) {
    return (
      <button
        type="button"
        className="ghost-frame rm-enter"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => store.ask(frame.ghost?.prompt ?? frame.title, [frame.id])}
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
  const q = frame.question
  return (
    <div className={`frame rm-enter${selected ? ' is-selected' : ''}`}>
      <div className="frame-head">
        {agent && <AgentTag agent={agent} />}
        <span style={{ fontWeight: 500 }}>{frame.title}</span>
        {frame.subtitle && <span className="muted">{frame.subtitle}</span>}
        <span style={{ marginLeft: 'auto' }}>{agent && <StatusText agent={agent} />}</span>
      </div>
      <div className="frame-body">
        {frame.blocks.length === 0 && !q && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="skel" style={{ height: 8, width: '80%' }} />
            <span className="skel" style={{ height: 8, width: '50%' }} />
          </div>
        )}
        {frame.blocks.map((b, i) => (
          <BlockView key={`${frame.id}-${i}-${b.type}`} boardId={boardId} block={b} resolved={frame.resolved?.[i] ?? []} />
        ))}
      </div>
      {q && !q.answer && (
        <div className="ask-strip" onPointerDown={(e) => e.stopPropagation()}>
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
      {frame.sources.length > 0 && (
        <div className="frame-foot">
          <span className="mono muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {frame.sources.join(' · ')}
          </span>
        </div>
      )}
    </div>
  )
}

class FrameShapeUtil extends ShapeUtil<FrameShape> {
  static override type = FRAME_TYPE
  static override props = { w: T.number, h: T.number, frameId: T.string, boardId: T.string }
  override canResize = () => false
  override canEdit = () => false
  override hideSelectionBoundsFg = () => true
  override hideResizeHandles = () => true
  override hideRotateHandle = () => true

  getDefaultProps(): FrameShape['props'] {
    return { w: 272, h: 120, frameId: '', boardId: '' }
  }
  getGeometry(shape: FrameShape) {
    return new Rectangle2d({ width: shape.props.w, height: shape.props.h, isFilled: true })
  }
  component(shape: FrameShape) {
    const selected = this.editor.getSelectedShapeIds().includes(shape.id)
    return (
      <HTMLContainer style={{ width: shape.props.w, height: shape.props.h, pointerEvents: 'all' }}>
        <FrameCard boardId={shape.props.boardId} frameId={shape.props.frameId} selected={selected} />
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

function BoardLinks() {
  const arrows = useBoard(useContext(BoardIdContext)).state.arrows
  return <Links arrows={arrows} />
}
const components = { OnTheCanvas: BoardLinks }

/** Arrows between frames, drawn in page space so they follow frames while dragged. */
function Links({ arrows }: { arrows: Arrow[] }) {
  const editor = useEditor()
  const boxes = useValue(
    'frame-boxes',
    () => {
      const out: Record<string, { x: number; y: number; w: number; h: number }> = {}
      for (const s of editor.getCurrentPageShapes()) {
        if (s.type !== FRAME_TYPE) continue
        const p = (s as FrameShape).props
        out[p.frameId] = { x: s.x, y: s.y, w: p.w, h: p.h }
      }
      return out
    },
    [editor],
  )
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
          <g key={a.id}>
            <path
              d={`M ${p1.x} ${p1.y} ${mid} ${p2.x} ${p2.y}`}
              fill="none"
              stroke="#B4B5BB"
              strokeWidth={1.5}
              strokeDasharray={a.kind === 'evidence' ? '3 3' : undefined}
              markerEnd="url(#rm-head)"
            />
            {a.label && (
              <text
                x={(p1.x + p2.x) / 2}
                y={(p1.y + p2.y) / 2 - 6}
                fontSize="11"
                fill="#6E6F78"
                textAnchor="middle"
                fontFamily="var(--font)"
              >
                {a.label}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/** Keep tldraw shapes in step with the server board. The server owns frame data; tldraw owns the camera. */
function sync(editor: Editor, boardId: string, frames: Map<string, Frame>) {
  const want = new Set<TLShapeId>()
  editor.run(
    () => {
      for (const f of frames.values()) {
        const id = shapeIdFor(f.id)
        want.add(id)
        const existing = editor.getShape<FrameShape>(id)
        if (!existing) {
          editor.createShape<FrameShape>({ id, type: FRAME_TYPE, x: f.x, y: f.y, props: { w: f.w, h: f.h, frameId: f.id, boardId } })
        } else if (existing.props.w !== f.w || existing.props.h !== f.h || (!f.pinned && (existing.x !== f.x || existing.y !== f.y))) {
          editor.updateShape<FrameShape>({
            id,
            type: FRAME_TYPE,
            x: f.pinned ? existing.x : f.x,
            y: f.pinned ? existing.y : f.y,
            props: { ...existing.props, w: f.w, h: f.h },
          })
        }
      }
      for (const s of editor.getCurrentPageShapes()) {
        if (s.type === FRAME_TYPE && !want.has(s.id)) editor.deleteShape(s.id)
      }
    },
    { history: 'ignore' },
  )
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
  onSelect: (frameIds: string[]) => void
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
            // The user moving a frame pins it on the server.
            const off = editor.sideEffects.registerAfterChangeHandler('shape', (prev, next, source) => {
              if (source !== 'user' || next.type !== FRAME_TYPE) return
              if (prev.x === next.x && prev.y === next.y) return
              const f = (next as FrameShape).props.frameId
              clearTimeout(moveTimers.get(editor))
              moveTimers.set(
                editor,
                window.setTimeout(() => boardStore(boardId).moveFrame(f, next.x, next.y), 250),
              )
            })
            const offSel = editor.store.listen(
              () => {
                const ids = editor
                  .getSelectedShapes()
                  .filter((s) => s.type === FRAME_TYPE)
                  .map((s) => (s as FrameShape).props.frameId)
                onSelect(ids)
              },
              { scope: 'session' },
            )
            return () => {
              off()
              offSel()
            }
          }}
        />
      </div>
    </BoardIdContext.Provider>
  )
}

export type { Agent }
