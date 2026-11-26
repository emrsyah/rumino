import { useMemo, useSyncExternalStore } from 'react'
import type { Agent, BoardEvent, BoardSnapshot, Frame, HistoryItem } from '#/harness/board'
import { resetFirstTimes } from './fx'

// Mirrors one board from the server's event stream. Frames are kept in a Map
// so a frame's React component re-renders only when that frame changes.

export interface ReplayState {
  index: number // events applied so far
  total: number
  playing: boolean
  speed: number
  at?: number // timestamp of the last applied event
}

export interface BoardState extends Omit<BoardSnapshot, 'frames'> {
  frames: Map<string, Frame>
  connected: boolean
  /** Set while the board is being replayed from its history instead of shown live. */
  replay?: ReplayState
}

const empty = (id: string): BoardState => ({
  id,
  title: 'Papan baru',
  frames: new Map(),
  arrows: [],
  agents: [],
  timeline: [],
  memory: [],
  credits: { used: 0, limit: 5000 },
  brain: '',
  parallel: 4,
  connected: false,
})

function reduce(s: BoardState, e: BoardEvent): BoardState {
  switch (e.type) {
    case 'snapshot':
      return { ...e.board, frames: new Map(e.board.frames.map((f) => [f.id, f])), connected: true }
    case 'frame': {
      const frames = new Map(s.frames)
      frames.set(e.frame.id, e.frame)
      return { ...s, frames }
    }
    case 'frame.remove': {
      const frames = new Map(s.frames)
      frames.delete(e.id)
      return { ...s, frames, arrows: s.arrows.filter((a) => a.from !== e.id && a.to !== e.id) }
    }
    case 'arrow':
      return { ...s, arrows: [...s.arrows.filter((a) => a.id !== e.arrow.id), e.arrow] }
    case 'agent':
      return { ...s, agents: [...s.agents.filter((a) => a.id !== e.agent.id), e.agent] }
    case 'timeline':
      return { ...s, timeline: [...s.timeline, e.item] }
    case 'meta':
      return { ...s, title: e.title, prompt: e.prompt, credits: e.credits, parallel: e.parallel ?? s.parallel }
  }
}

/** Longest pause between two replayed events (real gaps are compressed to this). */
const MAX_GAP = 1100

class BoardStore {
  state: BoardState
  private listeners = new Set<() => void>()
  private es?: EventSource
  private history: HistoryItem[] = []
  private timer?: ReturnType<typeof setTimeout>

  constructor(readonly id: string) {
    this.state = empty(id)
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    if (this.listeners.size === 1) this.open()
    return () => {
      this.listeners.delete(fn)
      if (this.listeners.size === 0) this.close()
    }
  }

  get = () => this.state

  private set(next: BoardState) {
    this.state = next
    for (const l of this.listeners) l()
  }

  // ---- replay ----------------------------------------------------------------

  /** Rebuild the board from its event log, event by event, with the original rhythm (gaps compressed). */
  startReplay = async () => {
    const r = await fetch(`/api/boards/${encodeURIComponent(this.id)}/history`)
    if (!r.ok) return
    const { history, title } = (await r.json()) as { history: HistoryItem[]; title: string }
    if (!history.length) return
    this.close()
    this.history = history
    resetFirstTimes() // entrances animate again while the board rebuilds
    this.set({ ...empty(this.id), title, connected: true, replay: { index: 0, total: history.length, playing: true, speed: 1 } })
    this.tick()
  }

  stopReplay = () => {
    clearTimeout(this.timer)
    this.history = []
    this.state = { ...this.state, replay: undefined }
    this.open() // back to live: the stream starts with a fresh snapshot
  }

  togglePlay = () => {
    const rp = this.state.replay
    if (!rp) return
    if (rp.index >= rp.total) return this.seek(0, true)
    this.set({ ...this.state, replay: { ...rp, playing: !rp.playing } })
    if (!rp.playing) this.tick()
    else clearTimeout(this.timer)
  }

  setSpeed = (speed: number) => {
    const rp = this.state.replay
    if (rp) this.set({ ...this.state, replay: { ...rp, speed } })
  }

  /** Jump to a point: rebuild instantly up to event `index`. */
  seek = (index: number, play = false) => {
    const rp = this.state.replay
    if (!rp) return
    clearTimeout(this.timer)
    let st: BoardState = { ...empty(this.id), title: this.state.title, connected: true }
    const n = Math.max(0, Math.min(index, this.history.length))
    for (let i = 0; i < n; i++) st = reduce(st, this.history[i].e)
    this.set({ ...st, replay: { ...rp, index: n, playing: play, at: this.history[n - 1]?.at } })
    if (play) this.tick()
  }

  private tick() {
    const rp = this.state.replay
    if (!rp || !rp.playing) return
    if (rp.index >= this.history.length) {
      this.set({ ...this.state, replay: { ...rp, playing: false } })
      return
    }
    const item = this.history[rp.index]
    const next = reduce(this.state, item.e)
    this.set({ ...next, replay: { ...rp, index: rp.index + 1, at: item.at } })
    const following = this.history[rp.index + 1]
    const gap = following ? Math.min(MAX_GAP, Math.max(0, following.at - item.at)) : 0
    this.timer = setTimeout(() => this.tick(), gap / (this.state.replay?.speed ?? 1))
  }

  private open() {
    this.es = new EventSource(`/api/boards/${encodeURIComponent(this.id)}/stream`)
    this.es.addEventListener('message', (m) => {
      if (this.state.replay) return // a replay owns the state until it ends
      this.set(reduce(this.state, JSON.parse(m.data) as BoardEvent))
    })
    this.es.addEventListener('error', () => this.set({ ...this.state, connected: false }))
  }

  private close() {
    this.es?.close()
    this.es = undefined
  }

  private post(path: string, body: unknown, method = 'POST') {
    return fetch(`/api/boards/${encodeURIComponent(this.id)}/${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => r.json())
  }

  fork = (id: string) => this.post('fork', { id }) as Promise<{ ok: boolean; id?: string; error?: string }>
  ask = (question: string, context: string[] = [], near?: string, parallel?: 'auto' | number, frames: string[] = []) =>
    this.post('ask', { question, context, near, parallel, frames })
  answer = (questionId: string, answer: string) => this.post('answer', { questionId, answer })
  stop = (agentId?: string) => this.post('stop', { agentId })
  moveFrame = (id: string, x: number, y: number, w?: number, h?: number) => this.post('frames', { id, x, y, w, h }, 'PATCH')
  tidy = () => this.post('tidy', {})
  fit = (id: string, h: number) => this.post('fit', { id, h })
  rename = (title: string) => this.post('rename', { title }) as Promise<{ ok?: boolean; title?: string; error?: string }>
  removeFrame = (id: string) => this.post('frames', { id }, 'DELETE')
}

const stores = new Map<string, BoardStore>()
export function boardStore(id: string): BoardStore {
  let s = stores.get(id)
  if (!s) {
    s = new BoardStore(id)
    stores.set(id, s)
  }
  return s
}

export function useBoard(id: string) {
  const store = useMemo(() => boardStore(id), [id])
  const state = useSyncExternalStore(store.subscribe, store.get, store.get)
  return { state, store }
}

export function useAgent(boardId: string, agentId: string | undefined): Agent | undefined {
  const store = boardStore(boardId)
  return useSyncExternalStore(
    store.subscribe,
    () => store.get().agents.find((a) => a.id === agentId),
    () => undefined,
  )
}

export function useFrame(boardId: string, frameId: string): Frame | undefined {
  const store = boardStore(boardId)
  return useSyncExternalStore(
    store.subscribe,
    () => store.get().frames.get(frameId),
    () => undefined,
  )
}
