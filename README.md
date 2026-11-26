<p align="center">
  <img src="docs/logo.svg" width="72" height="72" alt="Rumino logo">
</p>

<h1 align="center">Rumino</h1>

<p align="center">
  <strong>Research IDX stocks on an infinite canvas.</strong><br>
  Ask a question. Several AI agents work in parallel and draw the answer on the board,<br>
  and every number traces back to the data it came from.
</p>

<p align="center">
  <a href="#run-it">Run it</a> ·
  <a href="#use-it-from-any-coding-agent-mcp">Use it over MCP</a> ·
  <a href="docs/RUMINO.md">Product</a> ·
  <a href="docs/HARNESS.md">Harness</a> ·
  <a href="docs/STACK.md">Stack</a>
</p>

<p align="center">
  <img src="docs/rumino-hero.png" alt="A Rumino board: a question about the Grup Contoh conglomerate, answered with price charts for INDF, ICBP and LSIP, an ownership map, a clarifying question the agent asked, and a follow-up with related news" width="100%">
</p>

<p align="center"><sub>Charts, news, ownership and findings drawn by the agents. Not investment advice.</sub></p>

---

An infinite-canvas research board for the Indonesian stock market (IDX). You ask a question; several AI agents work in parallel and draw the answer on the board (charts, news, ownership, findings), with every number traceable to the data it came from.

**The AI is the brain, Rumino is the harness.** Agents only act through Rumino's tools: fetch data (Sectors), derive numbers, create frames, place validated blocks, connect frames, ask you questions, suggest next steps. See `docs/` for the product, interaction catalogue, stack and harness design.

## Run it

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

Which brain runs is picked automatically:

| Brain | When | How you pay |
|---|---|---|
| **Claude Code** | `claude` is installed and you ran `claude login` | Your own Claude subscription, like pen.dev. No API key, no container: the CLI runs on your machine. |
| **Codex** | `RUMINO_BRAIN=codex` and `codex login` | Your ChatGPT plan |
| **Claude API** | `RUMINO_BRAIN=anthropic` + `ANTHROPIC_API_KEY` | API usage |
| **Demo (tanpa AI)** | nothing above is available, or `RUMINO_BRAIN=replay` | Free; a scripted run of the `$KRYA` scenario through the same tools |

`RUMINO_MODEL` overrides the model (default `sonnet` for Claude Code).

Market data: set a Sectors API key (Insider plan) to use the live Sectors MCP server, either from the web (sidebar → **Atur kunci**; checked against Sectors, saved in `.rumino/settings.json`, takes effect without a restart, only changeable from localhost) or with `SECTORS_API_KEY`. A key saved from the web wins over the env var. Without it Rumino uses a **fictional** dataset (`$KRYA`, PT Karya Contoh Tbk), and the UI says so.

`VITE_TLDRAW_LICENSE_KEY` removes tldraw's development notice in production.

## Use it from any coding agent (MCP)

Rumino is also an MCP server at `http://localhost:3000/mcp` (Streamable HTTP). An agent can open a board, join it as an agent and work through the same validated tools Rumino's own agents use; anyone with the board open watches it happen.

```bash
# Claude Code
claude mcp add -t http rumino http://localhost:3000/mcp

# Codex (~/.codex/config.toml)
[mcp_servers.rumino]
url = "http://localhost:3000/mcp"

# Cursor / VS Code: .mcp.json in this folder is ready to use
```

Clients that only launch stdio servers can use the bridge: `node bin/rumino-mcp.mjs` (env `RUMINO_URL`, `RUMINO_MCP_TOKEN`).

Tools:

| Tool | What it does |
|---|---|
| `rumino_open_board`, `rumino_boards`, `rumino_read_board` | Open/create a board, list boards, read frames (with resolved text), arrows, agents, data refs, memory |
| `rumino_join` | Register as an agent (name + two-letter tag) → `agentId` |
| `rumino_ask` | Let Rumino's own agents answer a question on the board |
| `rumino_sectors_call`, `rumino_derive` | Fetch data / derive numbers → data refs (`dr_N`) |
| `rumino_list_blocks`, `rumino_create_frame`, `rumino_place`, `rumino_connect`, `rumino_suggest_next` | Draw on the board (validated: schemas, data slots, no hand-typed numbers, no advice) |
| `rumino_ask_user`, `rumino_set_step`, `rumino_remember`, `rumino_finish`, `rumino_spawn_agent` | Talk to the user, show progress, save memory, finish, start a Rumino agent |
| `rumino_render_text` | Preview a template before placing it |

Set `RUMINO_MCP_TOKEN` to require `Authorization: Bearer <token>` whenever Rumino is reachable beyond localhost. `RUMINO_PUBLIC_URL` sets the board URLs returned to agents.

## Checks

```bash
pnpm check   # oxlint + tsc + vitest
pnpm fmt     # oxfmt
```

Tests cover what matters: IDX number formatting, the "no hand-typed numbers" rule and template resolution, derive maths, block validation, agent frame ownership, layout, and a full demo run through the harness, and the MCP surface (join, validation, read-back).

## Layout

```
src/
  harness/            the harness (server)
    data/             Sectors sources (fixture + live MCP), data refs
    values.ts         templates {dr_N.field@sel|fmt}, literal-number lint, derive ops
    blocks.ts         block registry: schemas, data slots, sizes, catalogue for the brain
    board.ts          board state, layout, questions, event stream
    tools.ts          the tools the brain calls (validated)
    orchestrator.ts   picks the brain, runs agents in parallel (max 4)
    prompt.ts         system prompt
    replay.ts         demo brain
  client/             canvas (tldraw), blocks, shell
  routes/             TanStack Start pages and API (SSE stream, ask, answer, stop, frames, refs, status)
```

Not investment advice. Read-only: Rumino never places orders.
