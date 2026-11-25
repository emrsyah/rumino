import { execFileSync } from 'node:child_process'
import type { Agent, Board } from './board'
import { uid } from './board'
import { type SectorsSource, sectorsFromEnv } from './data/sources'
import { systemPrompt } from './prompt'
import { type ParallelSetting, resolveParallel } from './parallel'
import { runReplay } from './replay'
import { type ToolCtx, type ToolName, runTool, toolSpecs } from './tools'

export type BrainKind = 'claude-code' | 'codex' | 'anthropic' | 'replay'

export interface BrainStatus {
  kind: BrainKind
  label: string
  ready: boolean
  detail: string
}

function hasCli(cmd: string): boolean {
  try {
    execFileSync(cmd, ['--version'], { stdio: 'ignore', timeout: 5000 })
    return true
  } catch {
    return false
  }
}

/** Pick the brain: env override, else the user's Claude Code login, else the scripted demo. */
export function brainStatus(env = process.env): BrainStatus {
  const want = env.RUMINO_BRAIN as BrainKind | undefined
  if (want === 'replay') return { kind: 'replay', label: 'Demo (tanpa AI)', ready: true, detail: 'Skrip contoh, data fiktif' }
  if (want === 'anthropic' || (!want && env.ANTHROPIC_API_KEY && !hasCli('claude')))
    return {
      kind: 'anthropic',
      label: 'Claude API',
      ready: Boolean(env.ANTHROPIC_API_KEY),
      detail: env.ANTHROPIC_API_KEY ? 'Kunci API' : 'ANTHROPIC_API_KEY belum diisi',
    }
  if (want === 'codex') return { kind: 'codex', label: 'Codex', ready: hasCli('codex'), detail: 'Login ChatGPT di mesin ini' }
  if (want === 'claude-code' || hasCli('claude'))
    return { kind: 'claude-code', label: 'Claude Code', ready: hasCli('claude'), detail: 'Langganan kamu · login di mesin ini' }
  return { kind: 'replay', label: 'Demo (tanpa AI)', ready: true, detail: 'Pasang Claude Code lalu `claude login` untuk agen sungguhan' }
}

export class Orchestrator {
  private running = 0
  private queue: Array<() => void> = []
  readonly sectors: SectorsSource
  readonly brain: BrainStatus
  private aborts = new Map<string, AbortController>()

  constructor(
    readonly board: Board,
    opts: { sectors?: SectorsSource; brain?: BrainStatus } = {},
  ) {
    this.sectors = opts.sectors ?? sectorsFromEnv()
    this.brain = opts.brain ?? brainStatus()
    board.brain = this.brain.label
  }

  ctx(agentId: string): ToolCtx {
    return { board: this.board, agentId, sectors: this.sectors, spawn: (i) => this.spawn(i) }
  }

  /** Start a run for a user question: one planner agent that may spawn workers. */
  ask(question: string, context: string[] = [], near?: string, parallel?: ParallelSetting, frameIds: string[] = []) {
    // selected frames become real context: their text, numbers and data refs
    const frameContext = this.board.describeFrames(frameIds)
    near ??= frameIds.find((id) => this.board.frames.has(id))
    // How many agents may run at once: what the question asks for wins over the selector.
    const p = resolveParallel(question, parallel)
    this.board.parallel = p.n
    if (!this.board.prompt) this.board.setMeta(question.slice(0, 60), question)
    else this.board.setMeta(this.board.title, this.board.prompt)
    // Each question is a run with its own region on the board. A follow-up asked from a frame or a
    // ghost suggestion stays in that frame's region; a fresh question starts a region below the rest.
    const anchor = near ? this.board.frames.get(near) : undefined
    const id = this.addAgent({
      code: 'PR',
      name: 'Perencana',
      task:
        question +
        (context.length ? `\nKonteks dari papan: ${context.join('; ')}` : '') +
        (frameContext.length
          ? `\nFrame yang dipilih pengguna (pakai data ref ini, jangan ambil ulang kalau tidak perlu):\n${frameContext.join('\n')}`
          : ''),
    })
    const runId = anchor?.runId ?? id
    this.board.patchAgent(id, { runId })
    if (!anchor?.runId) this.board.startRun(runId)
    // The question becomes a card on the board. A clicked ghost suggestion turns into it in place.
    const size = { w: 360, h: 64 }
    let pos: { x: number; y: number } | undefined
    if (anchor?.ghost) {
      pos = { x: anchor.x, y: anchor.y }
      this.board.removeFrame(anchor.id)
    }
    const card = this.board.createFrame('user', question, size, anchor?.ghost ? undefined : near, runId)
    this.board.updateFrame(card.id, {
      kind: 'prompt',
      askedAt: Date.now(),
      ...(pos ? this.board.findSpotExcluding(card.id, size, pos) : {}),
    })
    this.board.log(id, `Pertanyaan: ${question}`)
    this.board.log(
      id,
      `Maks ${p.n} agen paralel${p.source === 'question' ? ' (diminta di pertanyaan)' : p.source === 'setting' ? '' : ' (otomatis)'}`,
    )
    this.drain()
    if (this.brain.kind === 'replay') {
      void runReplay(this, id, question).catch((e) => this.fail(id, e))
      return id
    }
    this.schedule(id, 'planner')
    return id
  }

  spawn(i: { code: string; name: string; task: string; parentId: string }): string {
    const id = this.addAgent(i)
    if (this.brain.kind !== 'replay') this.schedule(id, 'worker')
    return id
  }

  addAgent(i: { code: string; name: string; task: string; parentId?: string; via?: Agent['via']; runId?: string }): string {
    const agent: Agent = {
      id: uid('ag'),
      code: i.code,
      name: i.name,
      task: i.task,
      parentId: i.parentId,
      via: i.via ?? 'rumino',
      runId: i.runId ?? (i.parentId ? this.board.agents.get(i.parentId)?.runId : undefined),
      color: this.board.nextColor(),
      status: 'queued',
      step: 'Menunggu giliran',
      startedAt: Date.now(),
    }
    this.board.upsertAgent(agent)
    return agent.id
  }

  stop(agentId?: string) {
    for (const [id, c] of this.aborts) {
      if (!agentId || id === agentId) {
        c.abort()
        this.board.patchAgent(id, { status: 'stopped', step: 'Dihentikan', endedAt: Date.now() })
      }
    }
  }

  private fail(id: string, e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    this.board.patchAgent(id, { status: 'failed', step: msg.slice(0, 120), endedAt: Date.now() })
    this.board.log(id, `Gagal: ${msg.slice(0, 200)}`)
  }

  /** Take a concurrency slot (the planner does not count: it mostly waits on its workers). */
  slot<T>(id: string, fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.running++
        this.board.patchAgent(id, { status: 'running', step: 'Mulai' })
        fn()
          .then(resolve, reject)
          .finally(() => {
            this.running--
            this.drain()
          })
      }
      this.queue.push(start)
      this.drain()
    })
  }

  private drain() {
    while (this.running < this.board.parallel && this.queue.length) this.queue.shift()?.()
  }

  private schedule(id: string, role: 'planner' | 'worker') {
    const start = () => {
      if (role !== 'planner') this.running++
      const ac = new AbortController()
      this.aborts.set(id, ac)
      this.board.patchAgent(id, { status: 'running', step: 'Mulai' })
      this.runBrain(id, role, ac)
        .then(() => {
          const a = this.board.agents.get(id)
          if (a && a.status === 'running') this.board.patchAgent(id, { status: 'done', endedAt: Date.now() })
        })
        .catch((e) => this.fail(id, e))
        .finally(() => {
          this.aborts.delete(id)
          if (role !== 'planner') this.running--
          this.drain()
        })
    }
    if (role === 'planner') start()
    else {
      this.queue.push(start)
      this.drain()
    }
  }

  private async runBrain(id: string, role: 'planner' | 'worker', abortController: AbortController) {
    const signal = abortController.signal
    const agent = this.board.agents.get(id)
    if (!agent) return
    const { chat, toolDefinition } = await import('@tanstack/ai')
    const ctx = this.ctx(id)
    const tools = (Object.keys(toolSpecs) as ToolName[])
      .filter((n) => role === 'planner' || n !== 'spawn_agent')
      .map((name) =>
        toolDefinition({ name, description: toolSpecs[name].description, inputSchema: toolSpecs[name].input }).server(
          async (input: unknown) => runTool(ctx, name, input),
        ),
      )
    const system = systemPrompt({
      role,
      agentName: agent.name,
      memory: this.board.memory,
      source: this.sectors.kind,
      parallel: this.board.parallel,
    })
    const messages = [{ role: 'user' as const, content: agent.task }]

    let stream: AsyncIterable<{ type: string; delta?: string }>
    if (this.brain.kind === 'anthropic') {
      const { anthropicText } = await import('@tanstack/ai-anthropic')
      const model = (process.env.RUMINO_MODEL ?? 'claude-sonnet-4-6') as Parameters<typeof anthropicText>[0]
      stream = chat({
        adapter: anthropicText(model),
        systemPrompts: [system],
        messages,
        tools,
        abortController,
        threadId: `${this.board.id}:${id}`,
      }) as never
    } else {
      // A coding agent on the user's own machine, signed in with their own plan
      // (`claude login` / `codex login`). No container: the local-process provider
      // runs the CLI on the host, the way pen.dev does.
      const { defineSandbox, withSandbox } = await import('@tanstack/ai-sandbox')
      const { localProcessSandbox } = await import('@tanstack/ai-sandbox-local-process')
      const sandbox = defineSandbox({
        id: 'rumino-local',
        provider: localProcessSandbox({
          scrubEnv: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'CODEX_API_KEY'],
          passEnv: ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS'],
        }),
        lifecycle: { reuse: 'none', destroyOnComplete: true },
        fileEvents: false,
      })
      let adapter: unknown
      if (this.brain.kind === 'codex') {
        const { codexText } = await import('@tanstack/ai-codex')
        const model = (process.env.RUMINO_MODEL ?? 'gpt-5.3-codex') as Parameters<typeof codexText>[0]
        adapter = codexText(model, { authMode: 'host', sandboxMode: 'read-only' } as never)
      } else {
        const { claudeCodeText } = await import('@tanstack/ai-claude-code')
        const model = (process.env.RUMINO_MODEL ?? 'sonnet') as Parameters<typeof claudeCodeText>[0]
        adapter = claudeCodeText(model, {
          authMode: 'host',
          permissionMode: 'default',
          // Only Rumino's tools: no file, shell or web access for the brain.
          disallowedTools: ['Bash', 'Edit', 'Write', 'Read', 'Glob', 'Grep', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Task'],
          systemPromptMode: 'append',
          emitDiff: false,
        })
      }
      stream = chat({
        adapter: adapter as never,
        systemPrompts: [system],
        messages,
        tools,
        abortController,
        threadId: `${this.board.id}:${id}`,
        middleware: [withSandbox(sandbox)],
      }) as never
    }
    for await (const chunk of stream) {
      if (signal.aborted) break
      if (chunk.type === 'RUN_ERROR') throw new Error((chunk as { message?: string }).message ?? 'Brain error')
    }
  }
}

const g = globalThis as unknown as { ruminoOrch?: Map<string, Orchestrator> }
const orchs = (g.ruminoOrch ??= new Map())

export function orchestratorFor(board: Board): Orchestrator {
  let o = orchs.get(board.id)
  if (!o) {
    o = new Orchestrator(board)
    orchs.set(board.id, o)
  }
  return o
}
