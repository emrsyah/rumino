import { z } from 'zod'
import type { DataRef } from './data/refs'
import { fieldList } from './values'

// The block registry. Agents compose boards from these; the harness validates,
// lays out and renders them. Adding a block here makes it available to agents
// on their next turn (the catalogue is generated from this file).

const ref = z.string().regex(/^dr_\w+$/, 'harus id data ref, contoh dr_3')
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'format YYYY-MM-DD')
const template = z.string().min(1).max(400)
const valueFormat = z.enum(['price', 'pct', 'share', 'num', 'rupiah', 'lot'])
const cellFormat = z.enum(['text', 'date', 'price', 'pct', 'share', 'num', 'rupiah', 'lot'])

export const blockSchemas = {
  text: z.object({
    type: z.literal('text'),
    text: template.describe('Paragraf pendek. Angka hanya lewat template {dr_x.field@sel|fmt}.'),
  }),
  findings: z.object({
    type: z.literal('findings'),
    items: z.array(template).min(1).max(5).describe('Temuan bernomor; angka lewat template.'),
    interpretation: z.boolean().default(true).describe('Tampilkan label "Interpretasi agen".'),
  }),
  kpi: z.object({
    type: z.literal('kpi'),
    items: z
      .array(z.object({ label: z.string().max(40), value: template, tone: z.enum(['neutral', 'up', 'down']).default('neutral') }))
      .min(1)
      .max(4),
  }),
  candlestick: z.object({
    type: z.literal('candlestick'),
    ref: ref.describe('Ref with date, open, high, low, close, volume (live: fetch-daily-price; fixture: fetch-daily-transaction).'),
    markers: z
      .array(z.object({ date, kind: z.enum(['ara', 'arb']) }))
      .default([])
      .describe('Hari ARA/ARB.'),
    events: z
      .array(z.object({ date, n: z.number().int().min(1).max(9) }))
      .default([])
      .describe('Bendera bernomor, cocokkan dengan news-list.'),
    suspended: z.array(date).default([]).describe('Hari suspensi (diarsir).'),
    range: z
      .object({ start: date, end: date, label: z.enum(['arb', 'ara', 'move']).default('move') })
      .optional()
      .describe('Rentang yang disorot; label dihitung dari data.'),
  }),
  line: z.object({
    type: z.literal('line'),
    ref,
    x: z.string().default('date').describe('Date or year field; rows are sorted by it.'),
    y: z.string(),
    format: valueFormat.default('num'),
    title: z.string().max(60).optional(),
  }),
  columns: z.object({
    type: z.literal('columns'),
    ref,
    x: z.string().default('date').describe('Date or year field; rows are sorted by it.'),
    y: z.string(),
    format: valueFormat.default('num'),
    title: z.string().max(60).optional(),
  }),
  'bar-list': z.object({
    type: z.literal('bar-list'),
    ref,
    label: z.string(),
    value: z.string(),
    sub: z.string().optional().describe('Optional second field shown muted after the label.'),
    format: valueFormat.default('share'),
    filter: z.object({ field: z.string(), equals: z.union([z.string(), z.number()]) }).optional(),
    sort: z.enum(['none', 'desc', 'asc', 'abs']).default('none'),
    limit: z.number().int().min(1).max(12).default(8),
    title: z.string().max(60).optional(),
    note: z.string().max(60).optional().describe('Catatan kecil, mis. "Ini bukan sinyal".'),
  }),
  table: z.object({
    type: z.literal('table'),
    ref,
    columns: z
      .array(z.object({ field: z.string(), label: z.string().max(24), format: cellFormat.default('text') }))
      .min(1)
      .max(6),
    sort: z.object({ field: z.string(), desc: z.boolean().default(true) }).optional(),
    limit: z.number().int().min(1).max(12).default(8),
    highlight: z
      .object({ field: z.string(), equals: z.union([z.string(), z.number()]) })
      .optional()
      .describe('Emphasise matching rows, e.g. the company itself among peers.'),
    title: z.string().max(60).optional(),
  }),
  composition: z.object({
    type: z.literal('composition'),
    ref,
    row: z.string().default('last').describe('Which row: first, last, an index, or a YYYY-MM-DD date.'),
    parts: z
      .array(z.object({ field: z.string(), label: z.string().max(24) }))
      .min(2)
      .max(8)
      .describe('Numeric fields of that row that add up to a whole.'),
    format: valueFormat.optional().describe('Also show each part’s value in this format (e.g. lot for share counts).'),
    title: z.string().max(60).optional(),
  }),
  overlay: z.object({
    type: z.literal('overlay'),
    title: z.string().max(60).optional(),
    price: z.object({
      ref: ref.describe('Daily prices (fetch-daily-price).'),
      y: z.string().default('close'),
      kind: z.enum(['line', 'candles']).default('line'),
      format: valueFormat.default('price'),
    }),
    pane: z
      .object({
        ref: ref.describe('Second series on the same dates, e.g. fetch-foreign-flow.'),
        y: z.string(),
        label: z.string().max(32),
        format: valueFormat.default('rupiah'),
      })
      .optional()
      .describe('Optional lower pane sharing the date axis (signed bars).'),
    events: z
      .object({
        ref: ref.describe('News or filings with date or timestamp (fetch-news, fetch-filings).'),
        title: z.string().default('title'),
        limit: z.number().int().min(1).max(8).default(6),
      })
      .optional()
      .describe('Numbered pins at the trading day each event happened, listed under the chart with that day’s price move.'),
    highlight: z
      .object({ start: date, end: date, label: z.string().max(24).optional() })
      .optional()
      .describe('Shade a date range.'),
  }),
  'news-list': z.object({
    type: z.literal('news-list'),
    ref: ref.describe('Ref from fetch-news or fetch-filings (title + date or timestamp; source, tags optional).'),
    numbered: z.boolean().default(true),
    limit: z.number().int().min(1).max(8).default(5),
  }),
  ownership: z.object({
    type: z.literal('ownership'),
    ref: ref.describe('FIXTURE ONLY: rows of holder, role, share, change_pp.'),
    symbol: z.string(),
  }),
} as const

export type BlockType = keyof typeof blockSchemas
export type Block = { [K in BlockType]: z.infer<(typeof blockSchemas)[K]> }[BlockType]
export type BlockOf<T extends BlockType> = z.infer<(typeof blockSchemas)[T]>

export const blockSchema = z.discriminatedUnion(
  'type',
  Object.values(blockSchemas) as unknown as [(typeof blockSchemas)['text'], ...Array<(typeof blockSchemas)[BlockType]>],
)

/** Which data fields each ref-bound block needs. */
export const requiredFields: Partial<Record<BlockType, (b: Block) => string[]>> = {
  candlestick: () => ['date', 'open', 'high', 'low', 'close', 'volume'],
  line: (b) => [(b as BlockOf<'line'>).x, (b as BlockOf<'line'>).y],
  columns: (b) => [(b as BlockOf<'columns'>).x, (b as BlockOf<'columns'>).y],
  'bar-list': (b) => {
    const bl = b as BlockOf<'bar-list'>
    return [bl.label, bl.value, ...(bl.sub ? [bl.sub] : []), ...(bl.filter ? [bl.filter.field] : [])]
  },
  table: (b) => {
    const t = b as BlockOf<'table'>
    return [...t.columns.map((c) => c.field), ...(t.sort ? [t.sort.field] : []), ...(t.highlight ? [t.highlight.field] : [])]
  },
  composition: (b) => (b as BlockOf<'composition'>).parts.map((p) => p.field),
  'news-list': () => ['title'],
  ownership: () => ['holder', 'share'],
}

/** Every data ref a block reads, with the fields it needs from each (overlay reads up to three). */
export function blockRefs(b: Block): Array<{ ref: string; fields: string[] }> {
  if (b.type === 'overlay')
    return [
      { ref: b.price.ref, fields: ['date', b.price.y, ...(b.price.kind === 'candles' ? ['open', 'high', 'low', 'close'] : [])] },
      ...(b.pane ? [{ ref: b.pane.ref, fields: ['date', b.pane.y] }] : []),
      ...(b.events ? [{ ref: b.events.ref, fields: [b.events.title] }] : []),
    ]
  if ('ref' in b) return [{ ref: b.ref, fields: requiredFields[b.type]?.(b) ?? [] }]
  return []
}

/** Size hints (px) the layout uses for a frame holding this block (default props). */
export const blockSize: Record<BlockType, { w: number; h: number }> = {
  text: { w: 300, h: 72 },
  findings: { w: 300, h: 118 },
  kpi: { w: 300, h: 72 },
  candlestick: { w: 560, h: 344 },
  line: { w: 400, h: 200 },
  columns: { w: 400, h: 200 },
  'bar-list': { w: 300, h: 120 },
  table: { w: 440, h: 200 },
  composition: { w: 320, h: 120 },
  overlay: { w: 600, h: 420 },
  'news-list': { w: 320, h: 220 },
  ownership: { w: 256, h: 176 },
}

/** Rough height of text at a width: Inter 12.5–13px averages ~6.4px a character, 19px a line. */
function textHeight(text: string, w: number): number {
  const perLine = Math.max(20, Math.floor((w - 24) / 6.4))
  const lines = text.split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / perLine)), 0)
  return lines * 19
}

/** Width a block wants: tables grow with their columns so values aren't cut off. */
export function blockWidth(b: Block): number {
  if (b.type === 'table' && Array.isArray(b.columns)) return Math.min(640, 150 + b.columns.length * 92)
  return blockSize[b.type].w
}

/** Height a block needs at a frame width, from its own props (text length, rows shown). */
export function blockHeight(b: Block, w: number): number {
  switch (b.type) {
    case 'text':
      // templates usually resolve shorter than they are written
      return textHeight(b.text.replace(/\{dr_[^}]+\}/g, '0000000'), w)
    case 'findings':
      // as AI analysis: a bordered panel (padding, a badge row, a footnote) and a narrower text column
      return (
        b.items.reduce((h, it) => h + textHeight(it.replace(/\{dr_[^}]+\}/g, '0000000'), w - (b.interpretation ? 48 : 24)) + 6, 0) +
        (b.interpretation ? 76 : 0)
      )
    case 'kpi':
      return Math.ceil(b.items.length / 2) * 52
    case 'table':
      return (b.title ? 22 : 0) + 28 + b.limit * 27
    case 'bar-list':
      return (b.title ? 22 : 0) + b.limit * 22
    case 'news-list':
      // a row: two title lines and a meta line beside a 52px thumbnail, 4px padding each side, 8px apart
      return b.limit * 68
    case 'overlay':
      // mirrors Overlay.tsx: price header 34, chart 202 (pins + price + axis), pane 82, list 8 + 26 per event
      return 236 + (b.pane ? 82 : 0) + (b.events ? 8 + b.events.limit * 26 : 0)
    case 'composition':
      // with values shown the legend is one part per line
      return (b.title ? 22 : 0) + 30 + (b.format ? b.parts.length : Math.ceil(b.parts.length / 2)) * 22
    default:
      return blockSize[b.type].h
  }
}

/** Catalogue text the brain reads. Generated, so it never drifts from the schemas. */
export function catalogue(): string {
  const docs: Record<BlockType, string> = {
    text: 'Short paragraph.',
    findings: 'Numbered findings with optional evidence arrows (use connect). Mark as interpretation.',
    kpi: 'Up to 4 headline numbers, each a template.',
    candlestick:
      'IDX price chart with volume pane, date axis, ARA/ARB marks, numbered event flags, hatched suspension, highlighted range. Use for any price question.',
    line: 'One series over time with min/max/last labels (index level, valuation history, institutional flow).',
    columns:
      'Vertical bars over time; negatives turn red below a zero line. Best for flows and per-period values (net foreign inflow, EPS or dividend per year, quarterly earnings).',
    'bar-list':
      'Ranked horizontal bars; diverges around zero when values are signed (broker net, holder changes). Use sort + limit; filter rows with `filter`.',
    table:
      'Compact table, up to 6 columns. Peers (highlight the company itself), dividend history, insider filings, quarterly financials, executives.',
    composition:
      'One stacked bar + legend from several fields of ONE row, each shown as a share of their sum. Investor composition (total_l vs total_f, or by investor type), analyst ratings (buy/hold/sell).',
    overlay:
      'THE way to connect data: price over time with an optional second pane (foreign flow, broker net) and news/filings pinned to the trading day they happened, each listed with that day’s price move. Use it whenever the question links events to price ("berita apa yang menggerakkan", "kenapa turun tanggal X", "asing masuk saat apa").',
    'news-list': 'News or filings, newest first, numbered to match candlestick event flags.',
    ownership: 'Fixture-only controlling-holder diagram. For live data use composition or bar-list.',
  }
  return (Object.keys(blockSchemas) as BlockType[])
    .map((t) => {
      const shape = (blockSchemas[t] as z.ZodObject).shape as Record<string, z.ZodType>
      const props = Object.entries(shape)
        .filter(([k]) => k !== 'type')
        .map(([k, s]) => `${k}${s.description ? ` (${s.description})` : ''}`)
        .join('; ')
      return `- ${t}: ${docs[t]} Props: ${props}`
    })
    .join('\n')
}

export interface BlockIssue {
  index: number
  message: string
}

/** Check that ref-bound blocks point at refs that exist and have the fields they need. */
export function checkDataSlots(blocks: Block[], refs: ReadonlyMap<string, DataRef>): BlockIssue[] {
  const issues: BlockIssue[] = []
  blocks.forEach((b, index) => {
    for (const slot of blockRefs(b)) {
      const sr = refs.get(slot.ref)
      if (!sr) {
        issues.push({ index, message: `${b.type}: data ref ${slot.ref} tidak ada` })
        continue
      }
      for (const f of slot.fields)
        if (!(f in sr.fields))
          issues.push({ index, message: `${b.type}: field "${f}" tidak ada di ${slot.ref} (ada: ${fieldList(sr.fields)})` })
    }
    if (b.type === 'overlay' && b.events) {
      const er = refs.get(b.events.ref)
      if (er && !('date' in er.fields) && !('timestamp' in er.fields))
        issues.push({ index, message: `overlay: events ${b.events.ref} butuh field date atau timestamp` })
    }
    if (!('ref' in b)) return
    const r = refs.get(b.ref)
    if (!r) return
    if (b.type === 'news-list' && !('date' in r.fields) && !('timestamp' in r.fields))
      issues.push({ index, message: `news-list: ${b.ref} butuh field date atau timestamp` })
    if (b.type === 'composition') {
      const nonNumeric = b.parts.filter((p) => r.fields[p.field] && r.fields[p.field] !== 'number' && r.fields[p.field] !== 'null')
      for (const p of nonNumeric) issues.push({ index, message: `composition: field "${p.field}" bukan angka` })
    }
    if (b.type === 'candlestick') {
      const dates = new Set(r.rows.map((row) => row.date))
      for (const d of [...b.markers.map((m) => m.date), ...b.events.map((e) => e.date)]) {
        // events may fall on a suspension day after the last candle; markers must hit a candle
        if (!dates.has(d) && !b.suspended.includes(d) && b.markers.some((m) => m.date === d))
          issues.push({ index, message: `candlestick: tanggal ${d} tidak ada di ${b.ref}` })
      }
    }
  })
  return issues
}
