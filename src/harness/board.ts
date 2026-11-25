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
    this.events.emit('event', e)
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

  /** Place a new frame in the next free slot, never over a pinned or existing frame. */
  createFrame(agentId: string, title: string, size: { w: number; h: number }, near?: string): Frame {
    const pos = this.findSpot(size, near)
    const frame: Frame = { id: uid('f'), agentId, title, ...pos, ...size, blocks: [], sources: [], credits: 0, pinned: false }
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
    this.emit({ type: 'frame.remove', id })
  }

  connect(from: string, to: string, label?: string, kind: Arrow['kind'] = 'flow') {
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
    const spot = this.findSpot(size)
    if (self) this.frames.set(id, self)
    return spot
  }

  findSpot(size: { w: number; h: number }, near?: string, prefer: 'right' | 'below' = 'right'): { x: number; y: number } {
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
        candidates.push({ x: ORIGIN.x + col * COL, y: ORIGIN.y + row * 24 })
      }
    }
    for (const c of candidates) if (!this.overlaps(c.x, c.y, size.w, size.h)) return c
    return { x: ORIGIN.x, y: ORIGIN.y + 2000 }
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

// One process-wide registry. Boards live in memory for v0.
const g = globalThis as unknown as { ruminoBoards?: Map<string, Board> }
export const boards = (g.ruminoBoards ??= new Map<string, Board>())

export function getBoard(id: string, brain = 'replay'): Board {
  let b = boards.get(id)
  if (!b) {
    b = new Board(id, brain)
    boards.set(id, b)
  }
  return b
}
