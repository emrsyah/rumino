import { useMemo, useSyncExternalStore } from 'react'
import type { Agent, BoardEvent, BoardSnapshot, Frame } from '#/harness/board'

// Mirrors one board from the server's event stream. Frames are kept in a Map
// so a frame's React component re-renders only when that frame changes.

export interface BoardState extends Omit<BoardSnapshot, 'frames'> {
  frames: Map<string, Frame>
  connected: boolean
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

class BoardStore {
  state: BoardState
  private listeners = new Set<() => void>()
  private es?: EventSource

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

  private open() {
    this.es = new EventSource(`/api/boards/${encodeURIComponent(this.id)}/stream`)
    this.es.addEventListener('message', (m) => this.set(reduce(this.state, JSON.parse(m.data) as BoardEvent)))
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

  ask = (question: string, context: string[] = [], near?: string, parallel?: 'auto' | number) =>
    this.post('ask', { question, context, near, parallel })
  answer = (questionId: string, answer: string) => this.post('answer', { questionId, answer })
  stop = (agentId?: string) => this.post('stop', { agentId })
  moveFrame = (id: string, x: number, y: number) => this.post('frames', { id, x, y }, 'PATCH')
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
