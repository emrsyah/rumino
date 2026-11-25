import { z } from 'zod'
import { type Block, type BlockType, blockSchema, blockSchemas, catalogue, checkDataSlots } from './blocks'
import { Board, type Frame, uid } from './board'
import { inferFields, preview } from './data/refs'
import type { SectorsSource } from './data/sources'
import { DERIVE_OPS, type DeriveOp, derive, findLiteralNumbers, refsBehind, resolveTemplate } from './values'

// Every tool returns a plain JSON result. Validation problems come back as
// `{ ok: false, errors }` so the brain can fix and retry instead of crashing.

export interface ToolCtx {
  board: Board
  agentId: string
  sectors: SectorsSource
  /** Starts a sub-agent; provided by the orchestrator. */
  spawn: (input: { code: string; name: string; task: string; parentId: string }) => string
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
    ctx.board.patchAgent(ctx.agentId, { step: `Memanggil ${tool}` })
    const rows = await ctx.sectors.call(tool, args)
    const ref = ctx.board.addRef({
      tool,
      params: args,
      fetchedAt: new Date().toISOString(),
      source: ctx.sectors.kind,
      rows,
      fields: inferFields(rows),
      credits: ctx.sectors.kind === 'mcp' ? 1 : 0,
    })
    ctx.board.log(ctx.agentId, `${tool} · ${rows.length} baris`, tool)
    return preview(ref)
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
    const f = ctx.board.createFrame(ctx.agentId, title, intent ? Board.sizeFor([{ type: intent } as Block]) : { w: 272, h: 120 }, near)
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
        const lit = findLiteralNumbers(t)
        if (lit.length) errors.push(`blok ${i}: angka diketik manual (${lit.join(', ')}); pakai template dari data ref`)
        if (BANNED.some((re) => re.test(t))) errors.push(`blok ${i}: kalimat seperti rekomendasi investasi tidak boleh`)
      }
    })
    if (errors.length) return { ok: false, errors }
    const sources = new Set(frame.sources)
    for (const b of blocks) if ('ref' in b) sources.add(ctx.board.refs.get(b.ref)?.tool ?? '')
    // a frame the user resized keeps its size; otherwise size it from its blocks
    const size = frame.userSized ? { w: frame.w, h: frame.h } : Board.sizeFor(blocks)
    const pos = frame.pinned ? { x: frame.x, y: frame.y } : ctx.board.findSpotExcluding(frame.id, size, { x: frame.x, y: frame.y })
    const resolved = blocks.map((b) => templatesIn(b).map((t) => resolveTemplate(t, ctx.board.refs).text))
    const evidence = blocks.map((b) => templatesIn(b).map((t) => refsBehind(t, ctx.board.refs)))
    ctx.board.updateFrame(frameId, { blocks, resolved, evidence, ...size, ...pos, sources: [...sources].filter(Boolean) })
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
      const pos = ctx.board.findSpot({ w: Math.min(anchor.w, 272), h: 40 }, near, 'below', anchor.y)
      const f: Frame = {
        id: uid('g'),
        agentId: ctx.agentId,
        title: prompt,
        ...pos,
        w: Math.min(anchor.w, 272),
        h: 40,
        blocks: [],
        sources: [],
        credits: 0,
        pinned: false,
        ghost: { prompt },
        runId: anchor.runId,
      }
      ctx.board.addFrame(f)
    }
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
  try {
    return await (toolImpls[name] as (c: ToolCtx, i: unknown) => Promise<unknown>)(ctx, parsed.data)
  } catch (err) {
    return { ok: false, errors: [err instanceof Error ? err.message : String(err)] }
  }
}
