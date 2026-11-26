// Numbers on the board come only from data refs.
// Agents write text with templates like `{dr_2.close@last|price}`; the harness
// resolves them, and rejects text that types numbers by hand.

import { type FormatterName, formatters, longDate } from '../lib/format'
import type { DataRef } from './data/refs'
import type { Row } from './data/sources'

export type RefMap = ReadonlyMap<string, DataRef>

// {ref.field@selector|formatter}; selector and formatter are optional.
// selectors: first | last | max | min | sum | count | <index> | <YYYY-MM-DD> (matches a `date` field)
// fields may be dotted (`overview.sector`): nested answers are flattened that way (see flattenRows)
const TEMPLATE_RE = /\{(dr_[\w]+)\.(\w+(?:\.\w+)*)(?:@([\w-]+))?(?:\|(\w+))?\}/g

export interface TemplateError {
  template: string
  message: string
}

function select(ref: DataRef, field: string, sel = 'last'): Row[keyof Row] | undefined {
  const rows = ref.rows
  if (!rows.length) return undefined
  const vals = rows.map((r) => r[field])
  const nums = vals.filter((v): v is number => typeof v === 'number')
  switch (sel) {
    case 'first':
      return vals[0]
    case 'last':
      return vals[vals.length - 1]
    case 'max':
      return nums.length ? Math.max(...nums) : undefined
    case 'min':
      return nums.length ? Math.min(...nums) : undefined
    case 'sum':
      return nums.reduce((a, b) => a + b, 0)
    case 'count':
      return rows.length
    default: {
      if (/^\d{4}-\d{2}-\d{2}$/.test(sel)) return rows.find((r) => r.date === sel)?.[field]
      if (/^\d+$/.test(sel)) return vals[Number(sel)]
      return undefined
    }
  }
}

function fmt(v: Row[keyof Row], name?: string): string {
  if (v === null || v === undefined) return '—'
  // dates read as dates in Bahasa: "2026-11-26" / "2026-11-26T10:37:00" → "26 Nov 2026"
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return longDate(v.slice(0, 10))
  if (typeof v !== 'number') return String(v)
  const f = (name ?? 'num') as FormatterName
  const fn = formatters[f] as ((n: number) => string) | undefined
  return fn ? fn(v) : formatters.num(v)
}

/** Source refs behind a template: refs it names, with derived refs traced back through their lineage. */
export function refsBehind(text: string, refs: RefMap): string[] {
  const out = new Set<string>()
  const visit = (id: string) => {
    if (out.has(id)) return
    out.add(id)
    for (const parent of refs.get(id)?.lineage?.from ?? []) visit(parent)
  }
  for (const m of text.matchAll(TEMPLATE_RE)) visit(m[1])
  return [...out]
}

/** Field names for an error message, capped: a flattened report can have hundreds. */
export function fieldList(fields: Record<string, unknown>, max = 40): string {
  const names = Object.keys(fields)
  return names.length > max ? `${names.slice(0, max).join(', ')}, … (+${names.length - max})` : names.join(', ')
}

export function resolveTemplate(text: string, refs: RefMap): { text: string; errors: TemplateError[] } {
  const errors: TemplateError[] = []
  const out = text.replace(TEMPLATE_RE, (whole, refId: string, field: string, sel?: string, f?: string) => {
    const ref = refs.get(refId)
    if (!ref) {
      errors.push({ template: whole, message: `Data ref ${refId} tidak ada` })
      return whole
    }
    if (!(field in ref.fields)) {
      errors.push({ template: whole, message: `Field ${field} tidak ada di ${refId} (ada: ${fieldList(ref.fields)})` })
      return whole
    }
    if (f && !(f in formatters)) {
      errors.push({ template: whole, message: `Formatter ${f} tidak dikenal (pakai: ${Object.keys(formatters).join(', ')})` })
      return whole
    }
    const v = select(ref, field, sel)
    if (v === undefined) {
      errors.push({ template: whole, message: `Selector ${sel} tidak menemukan nilai di ${refId}.${field}` })
      return whole
    }
    return fmt(v, f)
  })
  return { text: out, errors }
}

// Hand-typed quantities: 1.935 / 47,7% / Rp 1,2 T / 3x / 12 kredit. Dates ("19 Nov",
// "2026-11-19"), tickers ($KRYA) and list numbering are allowed.
const LITERAL_NUMBER_RE = /(?<![\w$-])(?:Rp\s?)?\d+(?:[.,]\d+)*(?:\s?(?:%|x|×|T|M|jt|rb|lot|pp))?(?![\w-])/g
const ALLOWED_RE = [
  /^\d{1,2}$/, // day of month or small ordinal, judged with context below
  /^\d{4}$/, // year
]
const MONTH_AFTER_RE = /^\s?(Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agu|Sep|Okt|Nov|Des)/

/** Returns hand-typed numbers found outside templates. */
export function findLiteralNumbers(text: string): string[] {
  const stripped = text.replace(TEMPLATE_RE, ' ').replace(/\d{4}-\d{2}-\d{2}/g, ' ')
  const found: string[] = []
  for (const m of stripped.matchAll(LITERAL_NUMBER_RE)) {
    const tok = m[0]
    const after = stripped.slice((m.index ?? 0) + tok.length)
    const isPlainSmall = ALLOWED_RE.some((re) => re.test(tok))
    if (isPlainSmall && (MONTH_AFTER_RE.test(after) || /^\d{4}$/.test(tok) || Number(tok) <= 10)) continue
    found.push(tok.trim())
  }
  return found
}

// ---------------------------------------------------------------------------
// Derive: small, auditable operations that turn refs into new refs.
// ---------------------------------------------------------------------------

export const DERIVE_OPS = {
  /** Rows between two dates (inclusive). args: start, end */
  range: 'Rows whose `date` is between args.start and args.end (inclusive).',
  /** Adds change and change_pct (fraction) vs the previous row. args: field */
  daily_change: 'Adds `change` and `change_pct` (fraction) of args.field versus the previous row.',
  /** One row: from, to, change, change_pct between two dates. args: field, start, end */
  period_change: 'One row {start, end, from, to, change, change_pct} of args.field between args.start and args.end.',
  /** Rows where args.field compares to args.value. args: field, op (gt|lt|gte|lte|eq), value */
  where: 'Rows where args.field <op> args.value; op is gt, lt, gte, lte or eq.',
} as const
export type DeriveOp = keyof typeof DERIVE_OPS

export function derive(op: DeriveOp, ref: DataRef, args: Record<string, unknown>): Row[] {
  const field = String(args.field ?? 'close')
  switch (op) {
    case 'range':
      return ref.rows.filter((r) => String(r.date) >= String(args.start) && String(r.date) <= String(args.end))
    case 'daily_change':
      return ref.rows.map((r, i) => {
        const prev = i > 0 ? (ref.rows[i - 1][field] as number) : null
        const cur = r[field] as number
        return { ...r, change: prev === null ? null : cur - prev, change_pct: prev ? cur / prev - 1 : null }
      })
    case 'period_change': {
      const a = ref.rows.find((r) => r.date === args.start)
      const b = ref.rows.find((r) => r.date === args.end)
      if (!a || !b) throw new Error(`Tanggal ${String(args.start)} atau ${String(args.end)} tidak ada di ${ref.id}`)
      const from = a[field] as number
      const to = b[field] as number
      return [{ start: String(args.start), end: String(args.end), from, to, change: to - from, change_pct: to / from - 1 }]
    }
    case 'where': {
      const v = Number(args.value)
      const cmp: Record<string, (x: number) => boolean> = {
        gt: (x) => x > v,
        lt: (x) => x < v,
        gte: (x) => x >= v,
        lte: (x) => x <= v,
        eq: (x) => x === v,
      }
      const test = cmp[String(args.op)]
      if (!test) throw new Error(`op ${String(args.op)} tidak dikenal`)
      return ref.rows.filter((r) => typeof r[field] === 'number' && test(r[field] as number))
    }
  }
}
