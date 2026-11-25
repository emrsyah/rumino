import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BOARD_ID, Board, type SavedBoard, boards, setBoardLoader } from './board'

// Boards survive restarts: one JSON file per board (snapshot + data refs + event history),
// written atomically and debounced. RUMINO_DATA_DIR overrides the folder (default ./.rumino).

export function dataDir(): string {
  return process.env.RUMINO_DATA_DIR ?? join(process.cwd(), '.rumino', 'boards')
}

const fileOf = (id: string) => join(dataDir(), `${id}.json`)
const timers = new Map<string, ReturnType<typeof setTimeout>>()

export function saveNow(board: Board) {
  if (!BOARD_ID.test(board.id)) return
  mkdirSync(dataDir(), { recursive: true })
  const tmp = `${fileOf(board.id)}.tmp`
  writeFileSync(tmp, JSON.stringify(board.toSaved()))
  renameSync(tmp, fileOf(board.id))
}

function scheduleSave(board: Board) {
  clearTimeout(timers.get(board.id))
  timers.set(
    board.id,
    setTimeout(() => {
      timers.delete(board.id)
      try {
        saveNow(board)
      } catch (e) {
        console.error(`[rumino] gagal menyimpan papan ${board.id}:`, e)
      }
    }, 400),
  )
}

export function loadBoard(id: string, brain = 'replay'): Board | undefined {
  if (!BOARD_ID.test(id)) return undefined
  try {
    return Board.fromSaved(JSON.parse(readFileSync(fileOf(id), 'utf8')) as SavedBoard, brain)
  } catch {
    return undefined
  }
}

export interface BoardSummary {
  id: string
  title: string
  updatedAt: number
  frames: number
  running: boolean
}

/** Every board, in memory or on disk, most recently changed first. */
export function listBoards(): BoardSummary[] {
  const out = new Map<string, BoardSummary>()
  try {
    for (const name of readdirSync(dataDir())) {
      if (!name.endsWith('.json')) continue
      const id = name.slice(0, -5)
      if (!BOARD_ID.test(id)) continue
      try {
        const d = JSON.parse(readFileSync(fileOf(id), 'utf8')) as SavedBoard
        out.set(id, { id, title: d.snapshot.title, updatedAt: d.updatedAt, frames: d.snapshot.frames.length, running: false })
      } catch {}
    }
  } catch {}
  for (const b of boards.values()) {
    if (!b.frames.size && !b.agents.size) continue
    const running = [...b.agents.values()].some((a) => a.status === 'running' || a.status === 'queued' || a.status === 'waiting')
    out.set(b.id, { id: b.id, title: b.title, updatedAt: b.updatedAt, frames: b.frames.size, running })
  }
  return [...out.values()].filter((s) => s.frames > 0).sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Install once per process: load boards from disk on first use and save on every change. */
export function installPersistence() {
  const g = globalThis as unknown as { ruminoPersist?: boolean }
  if (g.ruminoPersist) return
  g.ruminoPersist = true
  setBoardLoader((id) => {
    const b = loadBoard(id) ?? new Board(id, 'replay')
    b.events.on('event', () => scheduleSave(b))
    return b
  })
}
