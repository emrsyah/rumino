import { EventEmitter } from 'node:events'
import { type Block, blockSize } from './blocks'
import type { DataRef } from './data/refs'

export type AgentStatus = 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'stopped'

export interface Agent {
  id: string
  code: string // two letters shown in the tag, e.g. HR
  name: string
  task: string
  status: AgentStatus
  step: string
  parentId?: string
  /** 'mcp' when an external coding agent drives this agent through Rumino's MCP server. */
  via?: 'rumino' | 'mcp'
  /** Index into the agent palette: every agent on a board gets its own colour (tag, cursor, frame). */
  color: number
  /** Optional step counter for the progress line on the agent's frame. */
  progress?: { done: number; total: number }
  /** The question (run) this agent works for: its planner's id. Groups frames into a region. */
  runId?: string
  startedAt: number
  endedAt?: number
}

export interface Frame {
  id: string
  agentId: string
  title: string
  subtitle?: string
  x: number
  y: number
  w: number
  h: number
  blocks: Block[]
  /** Template strings of each block, resolved against data refs (same order as in the block). */
  resolved?: string[][]
  /** For each template: the source data refs its numbers come from (derived refs traced to their roots). */
  evidence?: string[][][]
  sources: string[] // tool names that fed this frame
  credits: number
  pinned: boolean // the user moved it, layout must not touch it
  ghost?: { prompt: string } // an unexplored suggestion
  /** The block type the agent intends to place: drives the work-in-progress skeleton. */
  intent?: string
  /** 'prompt': a question someone asked, shown as a card where the work starts */
  kind?: 'prompt'
  askedAt?: number
  question?: Question
  /** The run (question) this frame belongs to. */
  runId?: string
  /** Set when the user forked this frame from another. */
  forkOf?: string
  /** The user resized this frame: agents keep its size. */
  userSized?: boolean
}

export interface Question {
  id: string
  agentId: string
  text: string
  options: string[]
  default?: string
  answer?: string
}

export interface Arrow {
  id: string
  from: string
  to: string
  label?: string
  kind: 'flow' | 'evidence'
}

export interface TimelineItem {
  id: string
  at: number
  agentId: string
  text: string
  tool?: string
}

export interface BoardSnapshot {
  id: string
  title: string
  prompt?: string
  frames: Frame[]
  arrows: Arrow[]
  agents: Agent[]
  timeline: TimelineItem[]
  memory: string[]
  credits: { used: number; limit: number }
  brain: string
  parallel: number
}

export type BoardEvent =
  | { type: 'snapshot'; board: BoardSnapshot }
  | { type: 'frame'; frame: Frame }
  | { type: 'frame.remove'; id: string }
  | { type: 'arrow'; arrow: Arrow }
  | { type: 'agent'; agent: Agent }
  | { type: 'timeline'; item: TimelineItem }
  | { type: 'meta'; title: string; prompt?: string; credits: BoardSnapshot['credits']; parallel?: number }

/** Every change, timestamped: the source for replay. */
export interface HistoryItem {
  at: number
  e: BoardEvent
}

/** What gets written to disk for one board. */
export interface SavedBoard {
  version: 1
  updatedAt: number
  snapshot: BoardSnapshot
  refs: DataRef[]
  history: HistoryItem[]
  refSeq: number
  colorSeq: number
  runOrigins: Array<[string, number]>
}

const HISTORY_CAP = 20_000

let seq = 0
export const uid = (p: string) => `${p}_${(++seq).toString(36)}${Math.random().toString(36).slice(2, 6)}`

const GAP = 24
const ORIGIN = { x: 24, y: 96 }
const COL = 272 + GAP
const COLS = 4 // keeps boards compact enough to read at 100% zoom

export class Board {
  readonly events = new EventEmitter()
  readonly refs = new Map<string, DataRef>()
  title = 'Papan baru'
  prompt?: string
  frames = new Map<string, Frame>()
  arrows = new Map<string, Arrow>()
  agents = new Map<string, Agent>()
  timeline: TimelineItem[] = []
  memory: string[] = []
  credits = { used: 0, limit: 5000 }
  /** Max agents running at once (set per question; see parallel.ts). */
  parallel = 4
  private colorSeq = 0
  nextColor() {
    return this.colorSeq++
  }
  private answers = new Map<string, (answer: string) => void>()
  private refSeq = 0
  /** Timestamped event log (replay). */
  history: HistoryItem[] = []
  updatedAt = Date.now()
  /** Top edge of each run's region, so a new question starts below what is already there. */
  private runOrigins = new Map<string, number>()

  constructor(
    readonly id: string,
    public brain: string,
  ) {
    this.events.setMaxListeners(100)
  }

  snapshot(): BoardSnapshot {
    return {
      id: this.id,
      title: this.title,
      prompt: this.prompt,
      frames: [...this.frames.values()],
      arrows: [...this.arrows.values()],
      agents: [...this.agents.values()],
      timeline: this.timeline,
      memory: this.memory,
      credits: this.credits,
      brain: this.brain,
      parallel: this.parallel,
    }
  }

  private emit(e: BoardEvent) {
    this.updatedAt = Date.now()
    if (e.type !== 'snapshot') {
      this.history.push({ at: this.updatedAt, e })
      if (this.history.length > HISTORY_CAP) this.history.splice(0, this.history.length - HISTORY_CAP)
    }
    this.events.emit('event', e)
  }

  // ---- runs ------------------------------------------------------------------

  /** Start a new question's region: below everything already on the board. */
  startRun(runId: string) {
    const bottom = Math.max(0, ...[...this.frames.values()].map((f) => f.y + f.h))
    this.runOrigins.set(runId, this.frames.size ? bottom + 96 : ORIGIN.y)
  }

  private runOf(agentId: string): string | undefined {
    return this.agents.get(agentId)?.runId
  }

  // ---- fork --------------------------------------------------------------------

  /** Copy a frame (same blocks and data refs) beside the original, linked by a "cabang" arrow. */
  fork(frameId: string): Frame | undefined {
    const src = this.frames.get(frameId)
    if (!src || src.ghost || src.kind) return undefined
    const pos = this.findSpot({ w: src.w, h: src.h }, src.id)
    const copy: Frame = {
      ...src,
      id: uid('f'),
      agentId: 'user',
      title: `${src.title} · cabang`,
      ...pos,
      pinned: false,
      question: undefined,
      forkOf: src.id,
    }
    this.addFrame(copy)
    this.connect(src.id, copy.id, 'cabang')
    return copy
  }

  /** What an agent should know about frames the user selected: text, numbers and data refs, not just titles. */
  describeFrames(ids: string[]): string[] {
    const out: string[] = []
    for (const id of ids.slice(0, 8)) {
      const f = this.frames.get(id)
      if (!f) continue
      const lines = [`Frame "${f.title}"${f.subtitle ? ` (${f.subtitle})` : ''} [${f.id}]`]
      f.blocks.forEach((b, i) => {
        const text = f.resolved?.[i]?.join(' | ')
        const ref = 'ref' in b ? ` data ${b.ref} (${this.refs.get(b.ref)?.tool ?? '?'})` : ''
        lines.push(`- ${b.type}${ref}${text ? `: ${text}` : ''}`)
      })
      if (f.question?.answer) lines.push(`- jawaban pengguna: ${f.question.text} → ${f.question.answer}`)
      if (f.kind === 'prompt') lines.push('- (pertanyaan sebelumnya)')
      out.push(lines.join('\n'))
    }
    return out
  }

  /** Re-pack every run's frames into a tidy grid, runs top to bottom in the order they were asked. */
  tidy() {
    const all = [...this.frames.values()]
    const runs = new Map<string, Frame[]>()
    for (const f of all) {
      const key = f.runId ?? '_'
      runs.set(key, [...(runs.get(key) ?? []), f])
    }
    const order = [...runs.entries()].toSorted((a, b) => {
      const ta = a[1].find((f) => f.kind === 'prompt')?.askedAt ?? 0
      const tb = b[1].find((f) => f.kind === 'prompt')?.askedAt ?? 0
      return ta - tb
    })
    this.frames.clear()
    this.runOrigins.clear()
    for (const [runId, frames] of order) {
      this.startRun(runId)
      const minY = this.runOrigins.get(runId) ?? ORIGIN.y
      // the question first, then frames in their current reading order
      const sorted = frames.toSorted((a, b) => (a.kind ? -1 : b.kind ? 1 : Math.abs(a.y - b.y) < 40 ? a.x - b.x : a.y - b.y))
      for (const f of sorted) {
        const pos = this.findSpot({ w: f.w, h: f.h }, undefined, 'right', minY)
        this.frames.set(f.id, { ...f, ...pos, pinned: false })
      }
    }
    for (const f of this.frames.values()) this.emit({ type: 'frame', frame: f })
  }

  // ---- persistence -------------------------------------------------------------

  toSaved(): SavedBoard {
    return {
      version: 1,
      updatedAt: this.updatedAt,
      snapshot: this.snapshot(),
      refs: [...this.refs.values()],
      history: this.history,
      refSeq: this.refSeq,
      colorSeq: this.colorSeq,
      runOrigins: [...this.runOrigins],
    }
  }

  /** Restore a saved board. Work that was in flight when the server stopped cannot resume, so it is marked stopped. */
  static fromSaved(data: SavedBoard, brain: string): Board {
    const b = new Board(data.snapshot.id, brain)
    const s = data.snapshot
    b.title = s.title
    b.prompt = s.prompt
    b.memory = s.memory
    b.credits = s.credits
    b.parallel = s.parallel ?? 4
    b.timeline = s.timeline
    b.history = data.history ?? []
    b.refSeq = data.refSeq
    b.colorSeq = data.colorSeq
    b.updatedAt = data.updatedAt
    b.runOrigins = new Map(data.runOrigins ?? [])
    for (const r of data.refs) b.refs.set(r.id, r)
    for (const a of s.agents) {
      const live = a.status === 'running' || a.status === 'queued' || a.status === 'waiting'
      b.agents.set(a.id, live ? { ...a, status: 'stopped', step: 'Terhenti: server dimulai ulang', endedAt: data.updatedAt } : a)
    }
    // an unanswered question has nobody waiting for it any more
    for (const f of s.frames) b.frames.set(f.id, f.question && !f.question.answer ? { ...f, question: undefined } : f)
    for (const a of s.arrows) b.arrows.set(a.id, a)
    return b
  }

  setMeta(title: string, prompt?: string) {
    this.title = title
    this.prompt = prompt
    this.emit({ type: 'meta', title, prompt, credits: this.credits, parallel: this.parallel })
  }

  addRef(r: Omit<DataRef, 'id'>): DataRef {
    const ref = { ...r, id: `dr_${++this.refSeq}` }
    this.refs.set(ref.id, ref)
    this.credits.used += r.credits
    this.emit({ type: 'meta', title: this.title, prompt: this.prompt, credits: this.credits, parallel: this.parallel })
    return ref
  }

  upsertAgent(a: Agent) {
    this.agents.set(a.id, a)
    this.emit({ type: 'agent', agent: a })
  }

  patchAgent(id: string, patch: Partial<Agent>) {
    const a = this.agents.get(id)
    if (!a) return
    this.upsertAgent({ ...a, ...patch })
  }

  log(agentId: string, text: string, tool?: string) {
    const item = { id: uid('t'), at: Date.now(), agentId, text, tool }
    this.timeline.push(item)
    this.emit({ type: 'timeline', item })
  }

  /** Place a new frame in the next free slot of its run's region, never over another frame. */
  createFrame(agentId: string, title: string, size: { w: number; h: number }, near?: string, runId = this.runOf(agentId)): Frame {
    const minY = (runId ? this.runOrigins.get(runId) : undefined) ?? ORIGIN.y
    const pos = this.findSpot(size, near, 'right', minY)
    const frame: Frame = { id: uid('f'), agentId, title, ...pos, ...size, blocks: [], sources: [], credits: 0, pinned: false, runId }
    this.frames.set(frame.id, frame)
    this.emit({ type: 'frame', frame })
    return frame
  }

  addFrame(frame: Frame) {
    this.frames.set(frame.id, frame)
    this.emit({ type: 'frame', frame })
  }

  updateFrame(id: string, patch: Partial<Frame>): Frame | undefined {
    const f = this.frames.get(id)
    if (!f) return undefined
    const next = { ...f, ...patch }
    this.frames.set(id, next)
    this.emit({ type: 'frame', frame: next })
    return next
  }

  removeFrame(id: string) {
    this.frames.delete(id)
    // arrows to or from a removed frame go with it
    for (const [aid, a] of this.arrows) if (a.from === id || a.to === id) this.arrows.delete(aid)
    this.emit({ type: 'frame.remove', id })
  }

  connect(from: string, to: string, label?: string, kind: Arrow['kind'] = 'flow') {
    const existing = [...this.arrows.values()].find((a) => a.from === from && a.to === to)
    if (existing || from === to) return existing ?? { id: '', from, to, label, kind }
    const arrow = { id: uid('a'), from, to, label, kind }
    this.arrows.set(arrow.id, arrow)
    this.emit({ type: 'arrow', arrow })
    return arrow
  }

  /** Size a frame from its blocks. */
  static sizeFor(blocks: Block[]): { w: number; h: number } {
    if (!blocks.length) return { w: 272, h: 120 }
    const w = Math.max(...blocks.map((b) => blockSize[b.type].w))
    const h = 40 + blocks.reduce((sum, b) => sum + blockSize[b.type].h, 0) + 8 * (blocks.length - 1) + 40
    return { w, h }
  }

  private overlaps(x: number, y: number, w: number, h: number, except?: string) {
    for (const f of this.frames.values()) {
      if (f.id === except) continue
      if (x < f.x + f.w + GAP && x + w + GAP > f.x && y < f.y + f.h + GAP && y + h + GAP > f.y) return true
    }
    return false
  }

  /** Keep a frame where it is if its new size still fits there; otherwise move it to the next free slot. */
  findSpotExcluding(id: string, size: { w: number; h: number }, current: { x: number; y: number }) {
    if (!this.overlaps(current.x, current.y, size.w, size.h, id)) return current
    const self = this.frames.get(id)
    if (self) this.frames.delete(id)
    const minY = (self?.runId ? this.runOrigins.get(self.runId) : undefined) ?? ORIGIN.y
    const spot = this.findSpot(size, undefined, 'right', minY)
    if (self) this.frames.set(id, self)
    return spot
  }

  findSpot(size: { w: number; h: number }, near?: string, prefer: 'right' | 'below' = 'right', minY = ORIGIN.y): { x: number; y: number } {
    const anchor = near ? this.frames.get(near) : undefined
    const candidates: Array<{ x: number; y: number }> = []
    if (anchor) {
      const right = { x: anchor.x + anchor.w + GAP, y: anchor.y }
      const below = { x: anchor.x, y: anchor.y + anchor.h + GAP }
      candidates.push(...(prefer === 'below' ? [below, right] : [right, below]))
    }
    // scan a compact grid: top→bottom in 24px steps, left→right within a row, at most COLS wide
    for (let row = 0; row < 120; row++) {
      for (let col = 0; col < COLS; col++) {
        if (ORIGIN.x + col * COL + size.w > ORIGIN.x + COLS * COL) continue
        candidates.push({ x: ORIGIN.x + col * COL, y: minY + row * 24 })
      }
    }
    for (const c of candidates) if (!this.overlaps(c.x, c.y, size.w, size.h)) return c
    return { x: ORIGIN.x, y: minY + 2900 }
  }

  // ---- questions ---------------------------------------------------------

  ask(frameId: string, q: Omit<Question, 'id'>, timeoutMs = 5 * 60_000): Promise<string> {
    const question: Question = { ...q, id: uid('q') }
    return new Promise((resolve) => {
      const done = (answer: string) => {
        clearTimeout(timer)
        this.answers.delete(question.id)
        this.updateFrame(frameId, { question: { ...question, answer } })
        this.patchAgent(q.agentId, { status: 'running', step: `Jawaban: ${answer}` })
        this.memory.push(`${q.text} → ${answer}`)
        resolve(answer)
      }
      const timer = setTimeout(() => done(q.default ?? q.options[0]), timeoutMs)
      // Register before showing the question, so an instant answer is never lost.
      this.answers.set(question.id, done)
      // make room for the question strip (text + buttons) under the frame's content
      const f = this.frames.get(frameId)
      const h = (f?.h ?? 120) + 104
      const pos = f && !f.pinned ? this.findSpotExcluding(frameId, { w: f.w, h }, { x: f.x, y: f.y }) : undefined
      this.updateFrame(frameId, { question, h, ...pos })
      this.patchAgent(q.agentId, { status: 'waiting', step: `Bertanya: ${q.text}` })
    })
  }

  answer(questionId: string, answer: string): boolean {
    const fn = this.answers.get(questionId)
    if (!fn) return false
    fn(answer)
    return true
  }
}

/** Board ids double as file names: letters, digits, '-' and '_' only. */
export const BOARD_ID = /^[\w-]{1,64}$/

// One process-wide registry, backed by the store in persist.ts when it is installed.
const g = globalThis as unknown as { ruminoBoards?: Map<string, Board>; ruminoLoader?: (id: string) => Board | undefined }
export const boards = (g.ruminoBoards ??= new Map<string, Board>())

/** persist.ts installs a loader (read from disk) and saves on every change. */
export function setBoardLoader(fn: (id: string) => Board | undefined) {
  g.ruminoLoader = fn
}

export function getBoard(id: string, brain = 'replay'): Board {
  if (!BOARD_ID.test(id)) throw new Error(`Id papan tidak valid: ${id}`)
  let b = boards.get(id)
  if (!b) {
    b = g.ruminoLoader?.(id) ?? new Board(id, brain)
    boards.set(id, b)
  }
  return b
}
