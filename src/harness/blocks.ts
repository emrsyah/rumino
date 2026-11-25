import { z } from 'zod'
import type { DataRef } from './data/refs'

// The block registry. Agents compose boards from these; the harness validates,
// lays out and renders them. Adding a block here makes it available to agents
// on their next turn (the catalogue is generated from this file).

const ref = z.string().regex(/^dr_\w+$/, 'harus id data ref, contoh dr_3')
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'format YYYY-MM-DD')
const template = z.string().min(1).max(400)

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
    ref: ref.describe('Ref dari fetch-daily-transaction (date, open, high, low, close, volume).'),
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
    x: z.string().default('date'),
    y: z.string(),
    format: z.enum(['price', 'pct', 'num', 'rupiah']).default('num'),
  }),
  'bar-list': z.object({
    type: z.literal('bar-list'),
    ref,
    label: z.string(),
    value: z.string(),
    format: z.enum(['pct', 'price', 'num', 'rupiah', 'lot']).default('pct'),
    filter: z.object({ field: z.string(), equals: z.union([z.string(), z.number()]) }).optional(),
    title: z.string().max(60).optional(),
    note: z.string().max(60).optional().describe('Catatan kecil, mis. "Ini bukan sinyal".'),
  }),
  'news-list': z.object({
    type: z.literal('news-list'),
    ref: ref.describe('Ref dari fetch-news (date, title, source).'),
    numbered: z.boolean().default(true),
  }),
  ownership: z.object({
    type: z.literal('ownership'),
    ref: ref.describe('Ref dari fetch-shareholders-composition (holder, role, share, change_pp).'),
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
  'bar-list': (b) => [(b as BlockOf<'bar-list'>).label, (b as BlockOf<'bar-list'>).value],
  'news-list': () => ['date', 'title'],
  ownership: () => ['holder', 'share'],
}

/** Size hints (px) the layout uses for a frame holding this block. */
export const blockSize: Record<BlockType, { w: number; h: number }> = {
  text: { w: 272, h: 72 },
  findings: { w: 272, h: 118 },
  kpi: { w: 272, h: 72 },
  candlestick: { w: 560, h: 344 },
  line: { w: 400, h: 220 },
  'bar-list': { w: 256, h: 104 },
  'news-list': { w: 272, h: 190 },
  ownership: { w: 256, h: 176 },
}

/** Catalogue text the brain reads. Generated, so it never drifts from the schemas. */
export function catalogue(): string {
  const docs: Record<BlockType, string> = {
    text: 'Short paragraph.',
    findings: 'Numbered findings with optional evidence arrows (use connect). Mark as interpretation.',
    kpi: 'Up to 4 headline numbers, each a template.',
    candlestick:
      'IDX price chart with volume pane, date axis, ARA/ARB marks, numbered event flags, hatched suspension, highlighted range. Use for any price question.',
    line: 'Single series over time (e.g. foreign flow, index).',
    'bar-list': 'Ranked horizontal bars (brokers, holders, sectors). Filter rows with `filter`.',
    'news-list': 'News/filings list, numbered to match candlestick event flags.',
    ownership: 'Controlling holder → company with composition bar and free float.',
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
    const need = requiredFields[b.type]
    if (!need || !('ref' in b)) return
    const r = refs.get(b.ref)
    if (!r) {
      issues.push({ index, message: `${b.type}: data ref ${b.ref} tidak ada` })
      return
    }
    for (const f of need(b)) {
      if (!(f in r.fields))
        issues.push({ index, message: `${b.type}: field "${f}" tidak ada di ${b.ref} (ada: ${Object.keys(r.fields).join(', ')})` })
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
