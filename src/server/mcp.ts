import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { boards, getBoard, uid } from '#/harness/board'
import { orchestratorFor } from '#/harness/orchestrator'
import { type ToolName, runTool, toolSpecs } from '#/harness/tools'
import { resolveTemplate } from '#/harness/values'

// Rumino as an MCP server. Any coding agent (Claude Code, Codex, Cursor, …) can
// open a board, join it as an agent and work through the same validated tools
// Rumino's own agents use. People watching the board see it happen live.

const boardId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[\w-]+$/)
  .describe('Board id, e.g. "utama". Open it at /papan/<id>.')
const agentId = z.string().describe('Your agent id from rumino_join.')

const text = (data: unknown) => ({
  content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }],
})

function summary(id: string, baseUrl: string) {
  const b = getBoard(id)
  orchestratorFor(b)
  return {
    boardId: b.id,
    url: `${baseUrl}/papan/${b.id}`,
    title: b.title,
    brain: b.brain,
    agents: [...b.agents.values()].map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      status: a.status,
      step: a.step,
      via: a.via ?? 'rumino',
    })),
    frames: [...b.frames.values()].map((f) => ({
      id: f.id,
      title: f.title,
      agentId: f.agentId,
      ghost: Boolean(f.ghost),
      blocks: f.blocks.map((bl, i) => ({ type: bl.type, ref: 'ref' in bl ? bl.ref : undefined, text: f.resolved?.[i] })),
      question: f.question ? { id: f.question.id, text: f.question.text, answer: f.question.answer ?? null } : undefined,
      at: { x: f.x, y: f.y, w: f.w, h: f.h },
    })),
    arrows: [...b.arrows.values()],
    refs: [...b.refs.values()].map((r) => ({
      ref: r.id,
      tool: r.tool,
      rows: r.rows.length,
      fields: Object.keys(r.fields),
      lineage: r.lineage,
    })),
    memory: b.memory,
  }
}

export function buildMcpServer(baseUrl: string): McpServer {
  const server = new McpServer(
    { name: 'rumino', version: '0.1.0' },
    {
      instructions:
        'Rumino is an infinite-canvas research board for the Indonesian stock market (IDX). ' +
        'Typical flow: rumino_open_board → rumino_join (get your agentId) → rumino_sectors_call to fetch data (returns dr_N refs) → ' +
        'rumino_create_frame → rumino_place blocks (see rumino_list_blocks) → rumino_connect / rumino_suggest_next → rumino_finish. ' +
        'Numbers in text must be templates {dr_N.field@selector|formatter}; hand-typed numbers and investment advice are rejected. ' +
        "User-facing text is Bahasa Indonesia. Or call rumino_ask to let Rumino's own agents answer a question on the board.",
    },
  )

  server.registerTool(
    'rumino_boards',
    { title: 'List boards', description: 'Boards in this Rumino instance with their URLs.', inputSchema: {} },
    async () =>
      text(
        [...boards.values()].map((b) => ({
          boardId: b.id,
          title: b.title,
          url: `${baseUrl}/papan/${b.id}`,
          frames: b.frames.size,
          agents: b.agents.size,
        })),
      ),
  )

  server.registerTool(
    'rumino_open_board',
    {
      title: 'Open a board',
      description: 'Open (or create) a board and get its URL and current state. Share the URL with the user so they can watch.',
      inputSchema: { boardId: boardId.optional(), title: z.string().max(60).optional() },
    },
    async ({ boardId: id, title }) => {
      const b = getBoard(id ?? uid('papan').replace(/_/g, '-'))
      if (title && !b.prompt) b.setMeta(title)
      return text(summary(b.id, baseUrl))
    },
  )

  server.registerTool(
    'rumino_read_board',
    {
      title: 'Read a board',
      description: 'Frames (with resolved text), arrows, agents, data refs and board memory. Use it to build on what is already there.',
      inputSchema: { boardId },
    },
    async ({ boardId: id }) => text(summary(id, baseUrl)),
  )

  server.registerTool(
    'rumino_join',
    {
      title: 'Join a board as an agent',
      description:
        'Register yourself as an agent on the board. Returns the agentId every write tool needs. You can only write in frames you create.',
      inputSchema: {
        boardId,
        name: z.string().min(1).max(24).describe('Short name shown on the board, e.g. "Claude Code".'),
        code: z
          .string()
          .regex(/^[A-Z]{2}$/)
          .default('MC')
          .describe('Two capital letters for your tag.'),
        task: z.string().max(300).optional(),
      },
    },
    async ({ boardId: id, name, code, task }) => {
      const b = getBoard(id)
      const orch = orchestratorFor(b)
      const agent = orch.addAgent({ code, name, task: task ?? 'Agen eksternal via MCP', via: 'mcp' })
      // an external agent gets its own region on the board
      b.patchAgent(agent, { runId: agent })
      b.startRun(agent)
      b.patchAgent(agent, { status: 'running', step: 'Tersambung via MCP' })
      b.log(agent, `${name} bergabung via MCP`)
      return text({ agentId: agent, url: `${baseUrl}/papan/${b.id}`, blocks: await runTool(orch.ctx(agent), 'list_blocks', {}) })
    },
  )

  server.registerTool(
    'rumino_ask',
    {
      title: "Ask Rumino's own agents",
      description:
        "Let Rumino's built-in agents answer a question on the board (they run on the server's AI). Returns immediately; use rumino_read_board to follow progress.",
      inputSchema: {
        boardId,
        question: z.string().min(1).max(500),
        parallel: z
          .number()
          .int()
          .min(1)
          .max(8)
          .optional()
          .describe('Max agents running at once. A number in the question ("pakai 6 agen") wins.'),
      },
    },
    async ({ boardId: id, question, parallel }) => {
      const b = getBoard(id)
      const agent = orchestratorFor(b).ask(question, [], undefined, parallel ?? 'auto')
      return text({ ok: true, plannerAgentId: agent, url: `${baseUrl}/papan/${b.id}` })
    },
  )

  server.registerTool(
    'rumino_render_text',
    {
      title: 'Preview a template',
      description: "Resolve a text template against the board's data refs without placing it, to check numbers before rumino_place.",
      inputSchema: { boardId, template: z.string().max(400) },
    },
    async ({ boardId: id, template }) => text(resolveTemplate(template, getBoard(id).refs)),
  )

  // Every harness tool, exposed as rumino_<name>, scoped to a board and an agent.
  for (const name of Object.keys(toolSpecs) as ToolName[]) {
    const spec = toolSpecs[name]
    const shape = (spec.input as z.ZodObject).shape as z.ZodRawShape
    server.registerTool(
      `rumino_${name}`,
      { title: name.replace(/_/g, ' '), description: spec.description, inputSchema: { boardId, agentId, ...shape } },
      async (args: Record<string, unknown>) => {
        const { boardId: id, agentId: aid, ...input } = args as { boardId: string; agentId: string } & Record<string, unknown>
        const b = getBoard(id)
        const agent = b.agents.get(aid)
        if (!agent)
          return { ...text({ ok: false, errors: [`Agen ${aid} tidak ada di papan ${id}; panggil rumino_join dulu`] }), isError: true }
        if (agent.status === 'done' && name !== 'finish') b.patchAgent(aid, { status: 'running' })
        const res = await runTool(orchestratorFor(b).ctx(aid), name, input)
        const failed = typeof res === 'object' && res !== null && (res as { ok?: boolean }).ok === false
        return { ...text(res), isError: failed }
      },
    )
  }

  return server
}
