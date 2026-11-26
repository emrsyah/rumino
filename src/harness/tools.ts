import { z } from 'zod'
import { type Block, type BlockType, blockRefs, blockSchema, blockSchemas, catalogue, checkDataSlots } from './blocks'
import { Board, type Frame, uid } from './board'
import { inferFields, preview } from './data/refs'
import type { Row, SectorsSource } from './data/sources'
import { CAPABILITIES, type Capability, type Permissions, capabilityOf, permissions } from './settings'
import { DERIVE_OPS, type DeriveOp, derive, findLiteralNumbers, refsBehind, resolveTemplate } from './values'

// Every tool returns a plain JSON result. Validation problems come back as
// `{ ok: false, errors }` so the brain can fix and retry instead of crashing.

export interface ToolCtx {
  board: Board
  agentId: string
  sectors: SectorsSource
  /** Starts a sub-agent; provided by the orchestrator. */
  spawn: (input: { code: string; name: string; task: string; parentId: string }) => string
  /** What the user allows agents to do; read from settings when not given (tests pass their own). */
  permissions?: Permissions
}

export const APPROVE = 'Izinkan'
export const APPROVE_RUN = 'Izinkan semua'
export const REJECT = 'Tolak'

/** One line for the approval card: what exactly the agent wants to do. */
function describeAction(cap: Capability, input: Record<string, unknown>): string {
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
  switch (cap) {
    case 'sectors': {
      const args = (input.args ?? {}) as Record<string, unknown>
      const sym = args.symbol ? ` untuk ${String(args.symbol)}` : ''
      return clip(`Boleh memanggil Sectors ${String(input.tool)}${sym}?`, 140)
    }
    case 'spawn':
      return clip(`Boleh memulai sub-agen "${String(input.name)}"?`, 140)
    case 'remember':
      return clip(`Boleh menyimpan ke memori papan: "${String(input.fact)}"?`, 140)
    case 'ask_user':
      return 'Boleh bertanya ke kamu?'
  }
}

/**
 * Apply the user's permissions before a tool runs. Returns a result to hand back to the brain
 * when the call is refused, or undefined to go ahead. "Tanya dulu" puts an approval card on the
 * board and waits; no answer within five minutes counts as a refusal.
 */
async function gate(ctx: ToolCtx, name: ToolName, input: Record<string, unknown>): Promise<unknown> {
  const cap = capabilityOf(name)
  if (!cap) return undefined
  const mode = (ctx.permissions ?? permissions())[cap]
  if (mode === 'allow') return undefined
  const { label } = CAPABILITIES[cap]
  const refused = (why: string) => {
    ctx.board.log(ctx.agentId, `Izin "${label}" ${why}`)
    return {
      ok: false,
      denied: true,
      errors: [
        `Pengguna ${why === 'dimatikan' ? 'mematikan' : 'menolak'} izin "${label}". Jangan coba lagi; lanjutkan tanpa ini${cap === 'sectors' ? ' dan katakan di papan bahwa data tidak diambil' : ''}.`,
      ],
    }
  }
  if (mode === 'deny') return refused('dimatikan')

  const runId = ctx.board.agents.get(ctx.agentId)?.runId ?? ctx.agentId
  const key = `${runId}:${cap}`
  if (ctx.board.grants.has(key)) return undefined
  const near = [...ctx.board.frames.values()].filter((f) => f.agentId === ctx.agentId && !f.ghost).at(-1)?.id
  const frame = ctx.board.createFrame(ctx.agentId, 'Minta izin', { w: 272, h: 72 }, near)
  const hint = CAPABILITIES[cap].hint
  ctx.board.updateFrame(frame.id, { subtitle: label, blocks: [{ type: 'text', text: hint } as Block], resolved: [[hint]] })
  const answer = await ctx.board.ask(
    frame.id,
    { agentId: ctx.agentId, text: describeAction(cap, input), options: [APPROVE, APPROVE_RUN, REJECT], default: REJECT },
    5 * 60_000,
    { remember: false },
  )
  ctx.board.removeFrame(frame.id)
  if (answer === APPROVE_RUN) ctx.board.grants.add(key)
  if (answer === REJECT) return refused('ditolak')
  ctx.board.log(ctx.agentId, `Izin "${label}" diberikan${answer === APPROVE_RUN ? ' untuk sisa pertanyaan ini' : ''}`)
  return undefined
}

const BANNED = [
  /target harga/i,
  /layak beli/i,
  /saham pilihan/i,
  /\bbeli sekarang\b/i,
  /\bjual sekarang\b/i,
  /akan naik/i,
  /akan turun/i,
  /rekomendasi (beli|jual)/i,
]

type Json = string | number | boolean | null | Json[] | { [k: string]: Json }
const isRecord = (v: unknown): v is Record<string, Json> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const PERIOD_KEY = /^\d{4}(-\d{2}(-\d{2})?)?$/
const NUMERIC = /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i
const KEEP_TEXT = /symbol|code|phone|_id$|^id$/i

/** Sectors sends some numbers as text ("0.54942"); identifiers stay text. */
function coerce(key: string, v: string | number | boolean | null): string | number | boolean | null {
  return typeof v === 'string' && v.length < 24 && NUMERIC.test(v) && !KEEP_TEXT.test(key) ? Number(v) : v
}

/** `{"2020": {...}, "2021": {...}}` → rows with a `year` (or `date`) field, oldest first. */
function periodRows(obj: Record<string, Json>): Row[] | undefined {
  const keys = Object.keys(obj)
  if (keys.length < 2 || !keys.every((k) => PERIOD_KEY.test(k))) return undefined
  return keys.toSorted().map((k) => {
    const v = obj[k]
    const head: Row = k.length === 4 ? { year: Number(k) } : { date: k }
    return isRecord(v) ? { ...head, ...flatOne(v) } : { ...head, value: Array.isArray(v) ? null : coerce('value', v) }
  })
}

function flatOne(r: Record<string, Json>): Row {
  const row: Row = {}
  walk(r, '', row, 0, undefined)
  return row
}

type Nested = Array<{ path: string; rows: Row[] }>

/**
 * Flattens one record into `out`. Objects become dotted fields (`overview.sector`); lists of
 * primitives are joined; one-item lists are walked into; `{"2026-10-20": 4740}` becomes the value
 * plus `<field>_date`. With `nested`, lists of records and year-keyed histories are collected.
 */
function walk(obj: Record<string, Json>, prefix: string, out: Row, depth: number, nested: Nested | undefined) {
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    if (v === null || typeof v !== 'object') out[path] = coerce(k, v)
    else if (Array.isArray(v)) {
      if (v.every((x) => x === null || typeof x !== 'object')) out[path] = v.join(', ')
      // a one-item list wrapping more structure (`peers: [{peers_data: {...}}]`) is walked into;
      // a one-item list of a plain record (one top buyer) is still a list of rows
      else if (
        v.length === 1 &&
        isRecord(v[0]) &&
        Object.values(v[0]).some((x) => isRecord(x) || (Array.isArray(x) && x.some(isRecord))) &&
        depth < 5
      )
        walk(v[0], path, out, depth + 1, nested)
      else if (nested && nested.length < 24) {
        const rows = v.filter(isRecord).map(flatOne)
        if (rows.length) nested.push({ path, rows })
      }
    } else {
      const keys = Object.keys(v)
      const periods = periodRows(v)
      if (periods) {
        if (nested && nested.length < 24) nested.push({ path, rows: periods })
      } else if (keys.length === 1 && PERIOD_KEY.test(keys[0]) && (v[keys[0]] === null || typeof v[keys[0]] !== 'object')) {
        out[path] = coerce(k, v[keys[0]] as string | number | boolean | null)
        out[`${path}_date`] = keys[0]
      } else if (depth < 5) walk(v, path, out, depth + 1, nested)
    }
  }
}

/**
 * Flat rows out of whatever a data tool returned. For a single-object answer (a company report,
 * `{top_buyers, top_sellers}`), nested lists of records and year-keyed histories come back
 * separately in `nested`, each to become its own ref.
 */
export function flattenRows(input: Row[]): { rows: Row[]; nested: Nested } {
  const nested: Nested = []
  const single = input.length === 1
  const rows = input.map((r) => {
    const out: Row = {}
    walk(r as Record<string, Json>, '', out, 0, single ? nested : undefined)
    return out
  })
  return { rows, nested }
}

function templatesIn(b: Block): string[] {
  if (b.type === 'text') return [b.text]
  if (b.type === 'findings') return b.items
  if (b.type === 'kpi') return b.items.map((i) => i.value)
  return []
}

function myFrame(ctx: ToolCtx, frameId: string): Frame {
  const f = ctx.board.frames.get(frameId)
  if (!f) throw new Error(`Frame ${frameId} tidak ada`)
  if (f.agentId !== ctx.agentId) throw new Error(`Frame ${frameId} milik agen lain; kamu hanya boleh menulis di frame sendiri`)
  return f
}

export const toolSpecs = {
  sectors_tools: {
    description: 'List the Sectors market-data tools available (IDX/SGX/KLSE/mining).',
    input: z.object({}),
  },
  sectors_call: {
    description:
      'Call a Sectors tool. Returns a data ref id (dr_N) plus a short preview. Use the ref in blocks and templates; never copy numbers by hand.',
    input: z.object({ tool: z.string(), args: z.record(z.string(), z.unknown()).default({}) }),
  },
  derive: {
    description: `Derive a new data ref from an existing one. Ops: ${Object.entries(DERIVE_OPS)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' ')}`,
    input: z.object({
      op: z.enum(Object.keys(DERIVE_OPS) as [DeriveOp, ...DeriveOp[]]),
      ref: z.string(),
      args: z.record(z.string(), z.unknown()).default({}),
    }),
  },
  list_blocks: {
    description: 'The block catalogue: every block you can place, with its props.',
    input: z.object({}),
  },
  create_frame: {
    description: 'Create your own frame on the board. You may only write inside frames you created.',
    input: z.object({
      title: z.string().max(48),
      subtitle: z.string().max(48).optional(),
      near: z.string().optional(),
      intent: z
        .enum(Object.keys(blockSchemas) as [BlockType, ...BlockType[]])
        .optional()
        .describe('Block type you will place; shows a matching skeleton while you work.'),
    }),
  },
  place: {
    description:
      'Set the blocks of one of your frames (replaces previous blocks). Numbers in text must be templates {dr_N.field@selector|formatter}; selectors: first,last,max,min,sum,count,<index>,<YYYY-MM-DD>; formatters: price, signedInt, pct (signed change from a fraction), share (unsigned share of a whole), rupiah, lot, num.',
    input: z.object({ frameId: z.string(), blocks: z.array(z.unknown()).min(1).max(4) }),
  },
  connect: {
    description: 'Draw an arrow between two frames. kind=evidence when a finding points at the data that supports it.',
    input: z.object({
      from: z.string(),
      to: z.string(),
      label: z.string().max(32).optional(),
      kind: z.enum(['flow', 'evidence']).default('flow'),
    }),
  },
  ask_user: {
    description: 'Ask the user a question inside your frame and wait for the answer. Only you wait; other agents continue.',
    input: z.object({
      frameId: z.string(),
      question: z.string().max(140),
      options: z.array(z.string().max(40)).min(2).max(4),
      default: z.string().optional(),
    }),
  },
  suggest_next: {
    description: 'Leave 1–3 unexplored next steps as ghost frames next to a frame. The user clicks one to start a new agent.',
    input: z.object({ near: z.string(), prompts: z.array(z.string().max(60)).min(1).max(3) }),
  },
  set_step: {
    description: 'Tell the user what you are doing right now (short, Bahasa). Optional done/total drives the progress line on your frame.',
    input: z.object({ text: z.string().max(80), done: z.number().int().min(0).optional(), total: z.number().int().min(1).optional() }),
  },
  spawn_agent: {
    description: 'Start a parallel sub-agent for one part of the plan. code = two capital letters shown in its tag.',
    input: z.object({ code: z.string().regex(/^[A-Z]{2}$/), name: z.string().max(24), task: z.string().max(600) }),
  },
  remember: {
    description: 'Save a fact or user preference to board memory so other agents reuse it.',
    input: z.object({ fact: z.string().max(140) }),
  },
  finish: {
    description: 'Mark your work done with a one-line takeaway (templates allowed).',
    input: z.object({ takeaway: z.string().max(160) }),
  },
} as const

export type ToolName = keyof typeof toolSpecs
type Input<N extends ToolName> = z.infer<(typeof toolSpecs)[N]['input']>

export const toolImpls: { [N in ToolName]: (ctx: ToolCtx, input: Input<N>) => Promise<unknown> } = {
  async sectors_tools(ctx) {
    return { source: ctx.sectors.kind, tools: await ctx.sectors.listTools() }
  },

  async sectors_call(ctx, { tool, args }) {
    // Check the call against the tool list first: Sectors ignores unknown arguments silently
    // (fetch-news with `symbol` instead of `symbols` returns every company's news), and a
    // wrong tool name costs a turn. Both come back as errors that say what is valid.
    const known = await ctx.sectors.listTools()
    const spec = known.find((t) => t.name === tool)
    if (!spec) {
      const near = known.filter((t) => t.name.includes(tool.replace(/^fetch-/, '').split('-')[0])).map((t) => t.name)
      return {
        ok: false,
        errors: [
          `Tool ${tool} tidak ada.${near.length ? ` Mirip: ${near.slice(0, 5).join(', ')}.` : ''} Panggil sectors_tools untuk daftar lengkap.`,
        ],
      }
    }
    if (spec.argNames) {
      const bad = Object.keys(args).filter((k) => !spec.argNames?.includes(k))
      if (bad.length) return { ok: false, errors: [`Argumen tidak dikenal untuk ${tool}: ${bad.join(', ')}. Yang valid: ${spec.args}`] }
    }
    ctx.board.patchAgent(ctx.agentId, { step: `Memanggil ${tool}` })
    const raw = await ctx.sectors.call(tool, args)
    // Live Sectors answers are often nested (a company report is one object of sections).
    // Flatten objects into dotted fields and lift each nested list of records into its own ref.
    const { rows, nested } = flattenRows(raw)
    const fetchedAt = new Date().toISOString()
    const ref = ctx.board.addRef({
      tool,
      params: args,
      fetchedAt,
      source: ctx.sectors.kind,
      rows,
      fields: inferFields(rows),
      credits: ctx.sectors.kind === 'mcp' ? 1 : 0,
    })
    const nestedRefs: Record<string, { ref: string; rows: number; fields: string[] }> = {}
    for (const n of nested) {
      const child = ctx.board.addRef({
        tool: `${tool}#${n.path}`,
        params: args,
        fetchedAt,
        source: ctx.sectors.kind,
        rows: n.rows,
        fields: inferFields(n.rows),
        lineage: { from: [ref.id], op: `rows:${n.path}` },
        credits: 0,
      })
      // enough to write a block without another round trip: the id, size and field names
      nestedRefs[n.path] = { ref: child.id, rows: n.rows.length, fields: Object.keys(child.fields).slice(0, 16) }
    }
    ctx.board.log(ctx.agentId, `${tool} · ${rows.length} baris`, tool)
    return Object.keys(nestedRefs).length
      ? {
          ...preview(ref),
          nestedRefs,
          note: 'Nested lists became their own refs (no extra credits): use those refs for lists and bar-lists.',
        }
      : preview(ref)
  },

  async derive(ctx, { op, ref, args }) {
    const src = ctx.board.refs.get(ref)
    if (!src) return { ok: false, errors: [`Ref ${ref} tidak ada`] }
    const rows = derive(op, src, args)
    const out = ctx.board.addRef({
      tool: `derive:${op}`,
      params: args,
      fetchedAt: new Date().toISOString(),
      source: 'derived',
      rows,
      fields: inferFields(rows),
      lineage: { from: [ref], op },
      credits: 0,
    })
    return preview(out)
  },

  async list_blocks() {
    return { blocks: catalogue() }
  },

  async create_frame(ctx, { title, subtitle, near, intent }) {
    // size the placeholder like the block it will hold, so the board doesn't jump when it lands
    const f = ctx.board.createFrame(
      ctx.agentId,
      title,
      intent ? Board.sizeFor([{ type: intent } as Block], true) : { w: 300, h: 120 },
      near,
    )
    if (subtitle || intent) ctx.board.updateFrame(f.id, { subtitle, intent })
    return { frameId: f.id }
  },

  async place(ctx, { frameId, blocks: raw }) {
    const frame = myFrame(ctx, frameId)
    const errors: string[] = []
    const blocks: Block[] = []
    raw.forEach((b, i) => {
      const r = blockSchema.safeParse(b)
      if (!r.success) errors.push(`blok ${i}: ${r.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`)
      else blocks.push(r.data as Block)
    })
    for (const issue of checkDataSlots(blocks, ctx.board.refs)) errors.push(`blok ${issue.index}: ${issue.message}`)
    blocks.forEach((b, i) => {
      for (const t of templatesIn(b)) {
        const { errors: te } = resolveTemplate(t, ctx.board.refs)
        for (const e of te) errors.push(`blok ${i}: ${e.template} → ${e.message}`)
        // anything still shaped like a template after resolving would show up raw on the board
        const left = resolveTemplate(t, ctx.board.refs).text.match(/\{dr_[^}]*\}/g)
        if (left && !te.length)
          errors.push(`blok ${i}: template tidak dikenali: ${left.join(', ')} (bentuk: {dr_N.field@selector|formatter})`)
        const lit = findLiteralNumbers(t)
        if (lit.length) errors.push(`blok ${i}: angka diketik manual (${lit.join(', ')}); pakai template dari data ref`)
        if (BANNED.some((re) => re.test(t))) errors.push(`blok ${i}: kalimat seperti rekomendasi investasi tidak boleh`)
      }
    })
    if (errors.length) return { ok: false, errors }
    const sources = new Set(frame.sources)
    // credit the Sectors tool itself: a lifted nested ref is named "<tool>#<path>"
    for (const b of blocks) for (const s of blockRefs(b)) sources.add((ctx.board.refs.get(s.ref)?.tool ?? '').split('#')[0])
    // a frame the user resized keeps its size; otherwise size it from its blocks
    const size = frame.userSized ? { w: frame.w, h: frame.h } : Board.sizeFor(blocks)
    const resolved = blocks.map((b) => templatesIn(b).map((t) => resolveTemplate(t, ctx.board.refs).text))
    const evidence = blocks.map((b) => templatesIn(b).map((t) => refsBehind(t, ctx.board.refs)))
    ctx.board.updateFrame(frameId, { blocks, resolved, evidence, ...size, sources: [...sources].filter(Boolean) })
    // the frame changed size: re-pack its run so nothing overlaps and no holes open up
    ctx.board.layoutRun(frame.runId)
    ctx.board.log(ctx.agentId, `Menaruh ${blocks.map((b) => b.type).join(', ')} di "${frame.title}"`)
    return { ok: true, frameId }
  },

  async connect(ctx, { from, to, label, kind }) {
    if (!ctx.board.frames.has(from) || !ctx.board.frames.has(to)) return { ok: false, errors: ['frame tidak ada'] }
    return { ok: true, arrowId: ctx.board.connect(from, to, label, kind).id }
  },

  async ask_user(ctx, { frameId, question, options, default: def }) {
    myFrame(ctx, frameId)
    ctx.board.log(ctx.agentId, `Bertanya: ${question}`)
    const answer = await ctx.board.ask(frameId, { agentId: ctx.agentId, text: question, options, default: def })
    return { answer }
  },

  async suggest_next(ctx, { near, prompts }) {
    const anchor = ctx.board.frames.get(near)
    if (!anchor) return { ok: false, errors: ['frame tidak ada'] }
    for (const prompt of prompts) {
      // one line up to ~38 characters at 13px in 300px, two lines beyond that
      const size = { w: 300, h: prompt.length > 38 ? 58 : 40 }
      const pos = ctx.board.findSpot(size, near, 'below', anchor.y)
      const f: Frame = {
        id: uid('g'),
        agentId: ctx.agentId,
        title: prompt,
        ...pos,
        ...size,
        blocks: [],
        sources: [],
        credits: 0,
        pinned: false,
        ghost: { prompt },
        runId: anchor.runId,
      }
      ctx.board.addFrame(f)
    }
    ctx.board.layoutRun(anchor.runId)
    return { ok: true }
  },

  async set_step(ctx, { text, done, total }) {
    ctx.board.patchAgent(ctx.agentId, { step: text, progress: total ? { done: Math.min(done ?? 0, total), total } : undefined })
    return { ok: true }
  },

  async spawn_agent(ctx, { code, name, task }) {
    const id = ctx.spawn({ code, name, task, parentId: ctx.agentId })
    ctx.board.log(ctx.agentId, `Memulai agen ${name}`)
    return { agentId: id }
  },

  async remember(ctx, { fact }) {
    ctx.board.memory.push(fact)
    return { ok: true }
  },

  async finish(ctx, { takeaway }) {
    const { text, errors } = resolveTemplate(takeaway, ctx.board.refs)
    if (errors.length) return { ok: false, errors: errors.map((e) => e.message) }
    ctx.board.patchAgent(ctx.agentId, { status: 'done', step: text, endedAt: Date.now() })
    ctx.board.log(ctx.agentId, text)
    return { ok: true }
  },
}

/** Run a tool by name with validation of its input. */
export async function runTool(ctx: ToolCtx, name: ToolName, rawInput: unknown): Promise<unknown> {
  const spec = toolSpecs[name]
  const parsed = spec.input.safeParse(rawInput ?? {})
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }
  // an agent using data shown in someone else's frame is reading that frame: its cursor goes there
  const refs = JSON.stringify(parsed.data).match(/dr_\w+/g)
  if (refs) ctx.board.noteReading(ctx.agentId, refs)
  try {
    const refused = await gate(ctx, name, parsed.data as Record<string, unknown>)
    if (refused) return refused
    return await (toolImpls[name] as (c: ToolCtx, i: unknown) => Promise<unknown>)(ctx, parsed.data)
  } catch (err) {
    return { ok: false, errors: [err instanceof Error ? err.message : String(err)] }
  }
}
