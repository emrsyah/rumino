import type { Row } from './sources'

export type FieldType = 'number' | 'string' | 'date' | 'boolean' | 'null'

/** A fetched or derived dataset. Every number on the board points at one of these. */
export interface DataRef {
  id: string
  tool: string
  params: Record<string, unknown>
  fetchedAt: string
  source: 'fixture' | 'mcp' | 'derived'
  rows: Row[]
  fields: Record<string, FieldType>
  /** For derived refs: which refs and what operation produced it. */
  lineage?: { from: string[]; op: string }
  credits: number
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function inferFields(rows: Row[]): Record<string, FieldType> {
  const fields: Record<string, FieldType> = {}
  for (const row of rows.slice(0, 50)) {
    for (const [k, v] of Object.entries(row)) {
      const t: FieldType =
        v === null
          ? 'null'
          : typeof v === 'number'
            ? 'number'
            : typeof v === 'boolean'
              ? 'boolean'
              : DATE_RE.test(String(v))
                ? 'date'
                : 'string'
      if (!fields[k] || fields[k] === 'null') fields[k] = t
    }
  }
  return fields
}

/** Short preview the brain sees instead of the full rows (keeps prompts small). */
export function preview(ref: DataRef, n = 5) {
  return {
    ref: ref.id,
    tool: ref.tool,
    rowCount: ref.rows.length,
    fields: ref.fields,
    head: ref.rows.slice(0, n),
    tail: ref.rows.length > n ? ref.rows.slice(-2) : [],
  }
}
