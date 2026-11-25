// How many agents may run at the same time on a board.
// Order of precedence: what the question asks for > the prompt's selector > the default.

export const MAX_PARALLEL = 8
export const DEFAULT_PARALLEL = 4
export type ParallelSetting = 'auto' | number

/** When the question asks for sub-agents without a number, run this many. */
const ASKED_NO_NUMBER = 6

const WORD_NUM: Record<string, number> = {
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
}
const AGENT = String.raw`(?:sub[\s-]?)?(?:agen|agent|agents)`

/** Reads requests like "pakai 6 agen", "enam sub-agent", "3 agent paralel", "kerjakan secara paralel". */
export function parallelFromQuestion(q: string): number | undefined {
  const text = q.toLowerCase()
  const num = new RegExp(String.raw`(\d+|${Object.keys(WORD_NUM).join('|')})\s*${AGENT}`).exec(text)
  if (num) {
    const n = /^\d+$/.test(num[1]) ? Number(num[1]) : WORD_NUM[num[1]]
    return clamp(n)
  }
  if (new RegExp(String.raw`\b${AGENT}\b|\bparalel\b|\bparallel\b|\bbersamaan\b`).test(text)) return ASKED_NO_NUMBER
  return undefined
}

export function clamp(n: number): number {
  return Math.max(1, Math.min(MAX_PARALLEL, Math.round(n)))
}

export function resolveParallel(
  question: string,
  setting: ParallelSetting | undefined,
): { n: number; source: 'question' | 'setting' | 'default' } {
  const asked = parallelFromQuestion(question)
  if (asked) return { n: asked, source: 'question' }
  if (typeof setting === 'number') return { n: clamp(setting), source: 'setting' }
  return { n: DEFAULT_PARALLEL, source: 'default' }
}
