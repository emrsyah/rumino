import { useEffect, useState, useSyncExternalStore } from 'react'

// Tiny client-side stores for motion and cross-highlighting.

// ---- first time: animate an entrance once, never again when tldraw remounts an off-screen shape
const seen = new Set<string>()
/** Replay: let every entrance play again as the board rebuilds. */
export function resetFirstTimes() {
  seen.clear()
}
export function useFirstTime(key: string): boolean {
  // decided at mount, recorded after commit (safe under StrictMode double render)
  const [first] = useState(() => !seen.has(key))
  useEffect(() => {
    seen.add(key)
  }, [key])
  return first
}

function store<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (v: T) => {
      value = v
      for (const l of listeners) l()
    },
    subscribe: (l: () => void) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}

// ---- linked highlight: hovering news item n lights chart flag n, and back
const hot = store<{ board: string; n: number } | null>(null)
export function setHot(board: string, n: number | null) {
  hot.set(n === null ? null : { board, n })
}
export function useHot(board: string): number | null {
  const v = useSyncExternalStore(hot.subscribe, hot.get, () => null)
  return v && v.board === board ? v.n : null
}

// ---- genesis: the board's very first question gets its own arrival, once
let genesis: { until: number; id: string | null } | null = null
/** The first question was just sent from an empty board: the next question card to mount arrives with ceremony. */
export function markGenesis() {
  genesis = { until: Date.now() + 10_000, id: null }
}
/** Claimed by the first question card that mounts; asking again with the same id (StrictMode) still says yes. */
export function takeGenesis(id: string): boolean {
  if (!genesis || Date.now() > genesis.until) return false
  if (genesis.id === null) genesis.id = id
  return genesis.id === id
}

// ---- run finished: one sweep across the board
const celebration = store(0)
export function celebrate() {
  celebration.set(Date.now())
  window.setTimeout(() => celebration.set(0), 2200)
}
export function useCelebrating(): boolean {
  return useSyncExternalStore(
    celebration.subscribe,
    () => celebration.get() > 0,
    () => false,
  )
}

/** Delays that shrink as the group goes on (ease-out applied to the delays): reads as a wave, not a metronome. */
export function waveDelay(i: number, n: number, total: number): number {
  if (n <= 1) return 0
  const t = i / (n - 1)
  return Math.round(total * (1 - (1 - t) ** 2))
}

// ---- evidence spotlight: hovering a finding lights the frames its numbers come from
export interface Spotlight {
  board: string
  from: string // the findings frame, or a question card
  refs: string[] // source data refs behind the hovered line
  /** frames to light directly: what a question produced, or the frame a follow-up came from */
  frames?: string[]
}
const spotlight = store<Spotlight | null>(null)
export function setSpotlight(s: Spotlight | null) {
  spotlight.set(s)
}
export function useSpotlight(board: string): Spotlight | null {
  const v = useSyncExternalStore(spotlight.subscribe, spotlight.get, () => null)
  return v && v.board === board ? v : null
}

// ---- prompt draft: canvas actions (selection bar, playbooks) can fill and focus the prompt
export interface PromptDraft {
  text: string
  seq: number
}
const draft = store<PromptDraft | null>(null)
let draftSeq = 0
export function setPromptDraft(text: string) {
  draft.set({ text, seq: ++draftSeq })
}
/** Subscribe to drafts (the prompt fills itself when a canvas action asks for it). */
export function onPromptDraft(fn: (d: PromptDraft) => void): () => void {
  return draft.subscribe(() => {
    const d = draft.get()
    if (d) fn(d)
  })
}
