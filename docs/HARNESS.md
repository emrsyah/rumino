# Rumino: the AI is the brain, Rumino is the harness

**Principle.** We don't build features like "an ARB post-mortem screen" or "a broker Sankey page". We build **building blocks** and a **harness**: data access, a library of visual blocks, layout, interaction verbs, standards and checks. The agent decides what to fetch, what to compute, what to draw, how to lay it out and what to ask next. When no block fits, the agent can **create a new one**, and the harness makes sure it meets the same standards as ours.

Playbooks ("ARB post-mortem", "Peta konglomerasi") are not code paths. They are prompts plus example boards the agent can learn from.

Related: `RUMINO.md` (product), `INTERACTIONS.md` (every interaction), `STACK.md` (stack and design rules).

---

## 1. Layers

```
┌──────────────────────────────────────────────────────────────┐
│  BRAIN   Claude Code / Codex / other (via TanStack AI)        │
│          plans, decides, composes, critiques its own output   │
└───────────────▲───────────────────────────────┬──────────────┘
                │ observations                   │ tool calls
┌───────────────┴───────────────────────────────▼──────────────┐
│  HARNESS                                                      │
│  tools · validator · standards gate · budgets · permissions   │
│  board memory · event stream · sandbox                        │
├──────────────────────────────────────────────────────────────┤
│  BUILDING BLOCKS                                              │
│  data      Sectors MCP tools + data engine (derive, never     │
│            type numbers)                                      │
│  visual    block registry: primitives, charts, IDX composites │
│  layout    frame, district, stack, grid, narrative path       │
│  verbs     fork, compare, refresh, ask, suggest, spawn        │
├──────────────────────────────────────────────────────────────┤
│  STANDARDS                                                    │
│  tokens · block contract · motion rules · IDX formatting ·    │
│  copy & guardrails · a11y · performance budgets               │
└──────────────────────────────────────────────────────────────┘
```

---

## 2. Data blocks

- **Fetch:** every Sectors MCP tool, called through the harness so results are cached, metered (credits) and stored as a **data ref** (`dr_…`: tool, params, fetched-at, rows).
- **Derive:** a data engine (DuckDB, server-side) where the agent runs SQL over data refs: joins, returns, resampling, aligning on an event day, ranking, percent of total. The result is a new data ref with its lineage (`derived from dr_12, dr_15 via SQL …`).
- **Rule:** numbers on the board come only from data refs. The agent never writes a number into a block by hand; text blocks reference values (`{dr_31.close_change_pct | pct}`), so every number stays traceable (`DATA-02`).

## 3. Visual blocks (the registry)

| Kind | Blocks |
|---|---|
| Primitives | frame, text, note, callout, arrow, chip, badge, divider, image, icon |
| Charts | line, area, bar, candlestick, scatter, histogram, heatmap, treemap, sankey, timeline, small multiples, sparkline, table, map (Indonesia) |
| IDX composites | company card, ownership tree, broker flow, dividend calendar, ARA/ARB + suspension layer, news-pin layer, corporate-action layer, sector map, DuPont tree, value chain |
| Interaction | question card, next-step chips, ghost frame, compare strip, source line, stale badge |
| Layout | frame, district, stack, grid, narrative path |

### Block contract
Every block, whether we wrote it or the agent did, ships the same parts:

| Part | What it is |
|---|---|
| `id`, `version` | `chart.candlestick@1` |
| `props` schema | Zod; also exported as JSON Schema for the agent |
| `data slots` | Which data-ref fields it needs (`x: date`, `open/high/low/close: number`) and how they map |
| `size rules` | Min/max size, aspect, how it reflows |
| `zoom renderers` | far (title + takeaway), mid (thumbnail), near (full) |
| `a11y` | Generates a text description from its data (screen readers, export alt text) |
| `export` | PNG/PDF renderer with source line and disclaimer |
| `docs` | One paragraph + 2 examples; compiled into the block catalogue the agent reads |
| `tests` | Schema fixtures, render snapshot (light/dark), standards gate |

The **block catalogue** (generated from the registry) is what the agent sees: names, when to use, schemas, examples. Add a block → the agent can use it on the next turn, no prompt rewrite.

## 4. How the agent composes

The agent never draws pixels or picks colours. It emits a **scene** (JSON): blocks, props, data slots, parent frame, relations (arrows, "explains", "derived from"). The harness:

1. **Validates** against block schemas and data refs (missing field → error back to the agent, not a broken render).
2. **Lays out** inside the agent's frame (auto-placement, no overlaps, user-placed frames never move).
3. **Styles** with tokens only; agent identity colour applied by the harness.
4. **Renders and animates** per the motion rules (`STACK.md` §4).
5. **Returns observations**: what rendered, size, any warnings, and optionally a screenshot of the frame so the agent can check its own work.

## 5. New blocks: three tiers

When nothing in the catalogue fits, the agent can make something new. The further from existing blocks, the stricter the gate.

| Tier | What the agent produces | Example | Gate |
|---|---|---|---|
| **1. Recipe** | A composite of existing blocks with parameters, saved under a name | "Kartu red flag" = company card + 6 badges + mini charts | Schema check only |
| **2. Grammar** | A new chart as a declarative spec over marks (rect, line, area, point, text, rule, path), scales and encodings, Vega-Lite style | Event-study chart: returns aligned on day 0 with a band for IHSG | Spec validation, tokens, a11y text, render check |
| **3. Code** | A new React block (TSX) written in the sandbox, implementing the full block contract | Broker "relay" diagram that doesn't exist yet | Full standards gate (below) + human review before it's shared |

### Standards gate (tier 3, and the relevant parts for tiers 1–2)
Automated, runs in the sandbox, results shown to the agent so it can fix and retry:

- **Contract:** exports schema, data slots, three zoom renderers, a11y description, export renderer, docs + examples.
- **Tokens only:** lint fails on raw hex colours, px font sizes outside the type scale, non-token radii/shadows.
- **No data literals:** numbers must come from data slots (lint + runtime check against the bound data).
- **IDX formatting:** uses the shared `format` library (Rupiah, lot, %, WIB dates, id-ID separators).
- **Copy & guardrails:** Bahasa labels; banned-phrase lint (`SAFE-02`); "bukan sinyal" where flow data is shown.
- **Accessibility:** axe checks, contrast, keyboard focus for interactive parts, text alternative present.
- **Motion:** only transform/opacity animated, durations within the rules, respects reduced motion.
- **Performance:** render time and DOM/SVG node budget at 1k and 10k data points; downsampling required above the limit.
- **Visual:** snapshot light + dark at three zoom levels; an LLM reviewer runs the `make-interfaces-feel-better` checklist on the screenshots.
- **Security:** no network, no `eval`, no access outside its props; runs in an isolated frame.

Pass → the block is usable **on that board** as a draft ("Blok baru"). A person reviews it (`BLK-02`) to promote it to the shared registry, after which every agent can use it.

## 6. The harness loop

```
perceive  → read_board (summaries, selection, screenshot), board memory, user prefs
plan      → steps + which agents; credit estimate shown to the user
act       → fetch / derive / place blocks / ask / spawn
verify    → validator + standards gate + self-check on a screenshot of its frame
report    → takeaway, next-step chips, ghost frames
```

Bounded by:
- **Budgets:** credits, wall time, max shapes per agent, max parallel agents.
- **Permissions:** an agent writes only inside its own frame; elsewhere it can only suggest (`AU-05`). Read-only on the market (no orders, ever).
- **Board memory:** facts with their data refs, the user's answers ("laba diatribusikan", "periode sejak UMA") so other agents don't ask again.

## 7. Tools the brain gets

| Tool | Purpose |
|---|---|
| `sectors.*` | All Sectors MCP tools (proxied: cache, credits, data refs) |
| `query_data(sql, refs)` | Derive new data refs in the data engine |
| `list_blocks()`, `get_block(id)` | Read the catalogue |
| `place(scene)` / `update(id, patch)` / `remove(id)` | Compose inside its frame |
| `connect(a, b, relation, label)` | Arrows and relations |
| `read_board(scope)`, `screenshot(frame)` | Perceive |
| `remember(fact, refs)` / `recall(query)` | Board memory |
| `ask_user(question, options, default)` | Question card |
| `suggest_next(options)` | Next-step chips and ghost frames |
| `spawn_agent(task, near)` | Parallel work |
| `save_recipe(name, scene)` | Tier 1 block |
| `define_chart(spec)` | Tier 2 block |
| `propose_block(files)` | Tier 3 block → standards gate |

### External brains over MCP
Rumino is also an MCP server (`/mcp`, Streamable HTTP, plus a stdio bridge). Any coding agent (Claude Code, Codex, Cursor) can open a board, `rumino_join` as an agent and call every tool above as `rumino_<tool>`, under the same validation, frame ownership and budgets. The board shows it as "<name> · via MCP". So the brain can live inside Rumino (orchestrator) or outside it (any MCP client); the harness is the same.

## 8. What the brain is told

Generated, not hand-maintained:
- Block catalogue (from the registry).
- Standards summary: tokens, formatting, motion, copy rules, guardrails.
- IDX knowledge: trading rules, glossary, sector taxonomy, what Sectors can and can't provide.
- Example boards (playbooks) as few-shot references.
- The user's board memory and preferences.

## 9. How we know it works

The eval runner (same spirit as Tally's) scores the brain + harness together:
- **Numbers:** values shown vs. the REST API directly.
- **Validity:** share of scenes that pass validation first time; retries per block.
- **Standards:** gate pass rate for tier 2 and 3 blocks; reviewer findings per screenshot.
- **Usefulness:** human rating of boards for the playbook questions; time to first useful frame.
- **Cost:** credits and tokens per question.
- Run per provider (Claude Code, Codex, others) to compare brains on the same harness.
