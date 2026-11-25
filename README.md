# Rumino

An infinite-canvas research board for the Indonesian stock market (IDX). You ask a question; several AI agents work in parallel and draw the answer on the board (charts, news, ownership, findings), with every number traceable to the data it came from.

**The AI is the brain, Rumino is the harness.** Agents only act through Rumino's tools: fetch data (Sectors), derive numbers, create frames, place validated blocks, connect frames, ask you questions, suggest next steps. See `../explore/` for the product, interaction catalogue, stack and harness design.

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

Market data: set `SECTORS_API_KEY` (Insider plan) to use the live Sectors MCP server. Without it Rumino uses a **fictional** dataset (`$KRYA`, PT Karya Contoh Tbk), and the UI says so.

`VITE_TLDRAW_LICENSE_KEY` removes tldraw's development notice in production.

## Checks

```bash
pnpm check   # oxlint + tsc + vitest
pnpm fmt     # oxfmt
```

Tests cover what matters: IDX number formatting, the "no hand-typed numbers" rule and template resolution, derive maths, block validation, agent frame ownership, layout, and a full demo run through the harness.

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
