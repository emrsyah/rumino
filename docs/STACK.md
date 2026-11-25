# Rumino: stack and design system

How Rumino is built, and the design rules every screen follows. Product: `RUMINO.md`. Every interaction: `INTERACTIONS.md`.

---

## 1. Stack

| Layer | Choice | Why |
|---|---|---|
| App framework | **TanStack Start** (React, Vite, server functions) | Full-stack TypeScript; server routes for the agent runtime; streaming |
| Routing | **TanStack Router** | Type-safe routes: `/`, `/papan/$boardId`, `/papan/$boardId/cerita` (mobile story), `/pengaturan/ai` |
| Server state | **TanStack Query** | Cache MCP data refs on the client, dedupe across frames, background refresh ("Perbarui") |
| Tables | **TanStack Table** | Screener and triage tables inside frames (sort, filter, column pinning) |
| Long lists | **TanStack Virtual** | News, broker and filings lists |
| AI | **TanStack AI** with the Claude Code and Codex adapters | Run the user's coding-agent subscription as the agent backend (below) |
| Canvas | **tldraw SDK** | Custom shapes for IDX charts, bindings for arrows, scriptable editor for agents, sync for multiplayer later |
| Charts | Custom SVG shapes (d3-scale / d3-shape for maths) | Candlestick with ARA/ARB markers, Sankey, treemap need IDX-specific drawing; declarative spec validated on the server |
| Data | **Sectors MCP** (`sectors-mcp.supertype.ai/mcp`) | 65+ tools for IDX / SGX / KLSE / mining |
| Motion | CSS transitions first; Motion (motion.dev) for springs and layout | Per the Emil / Jakub rules below |
| Styling | Tailwind CSS v4 + CSS variables for tokens | Tokens below; dark mode via variables |

This replaces the "Python server" in `RUMINO.md` section 8: the whole thing is TypeScript so TanStack AI, tldraw and the agent runtime live in one codebase.

---

## 2. AI: bring your own subscription (like pen.dev)

pen.dev (formerly pencil.dev) is a design canvas that generates nothing itself: it hands the work to the user's own Claude Code, so the user's subscription pays for it. Rumino works the same way.

### How
TanStack AI ships adapters that run a coding agent as the chat backend:

| Provider | Package | Auth modes |
|---|---|---|
| Claude Code | `@tanstack/ai-claude-code` (`claudeCodeText(...)`) | `authMode: 'host'` uses the machine's `claude login` (subscription); `'api-key'` uses `ANTHROPIC_API_KEY` |
| Codex | `@tanstack/ai-codex` (`codexText(...)`) | `'host'` uses `codex login` (ChatGPT plan sign-in); `'api-key'` uses `CODEX_API_KEY` |
| Others | OpenCode / ACP agents (check TanStack AI docs for current status) | Varies |

- Each `chat()` call runs inside a sandbox (`@tanstack/ai-sandbox`, `-docker`): **the sandbox is the safety boundary**, since Claude Code's adapter defaults to bypassing its own permission prompts. Rumino's sandbox has no file system access the agent needs, no shell beyond what the adapter requires, and network only to the Sectors MCP host.
- **Tools:** Rumino's canvas toolset (`create_frame`, `add_chart`, `ask_user`, …) is passed as TanStack AI server tools (`toolDefinition(...).server(fn)`); Claude Code sees them as `mcp__tanstack__<name>`. The Sectors MCP server is added as an MCP server in the agent config.
- **Sessions:** each agent frame keeps its provider session id (`claude-code.session-id` / `codex.session-id` stream events) so follow-ups on a frame resume the same agent. Resume only works in the same sandbox.
- **Structured output:** `outputSchema` (Zod) for plans and card payloads.
- **Limits:** the agent owns its loop (no per-step middleware), no sampling options, cold starts. Parallel agents = parallel sandboxes; cap them (`AGT-10`).
- **Settings screen** (`/pengaturan/ai`, `ERR-05`): pick provider, show login status ("Terhubung: Claude Code"), fallback to an API key.

### Deployment modes
| Mode | Who pays | Where it runs | Use for |
|---|---|---|---|
| **Local** (`npx rumino`) | The user's own Claude Code / Codex subscription (`authMode: 'host'`) | User's machine, Docker sandbox | Power users, our own team, demo recording |
| **Hosted demo** | Our API keys (`authMode: 'api-key'`) with per-IP limits | Our server | Public LinkedIn demo |

**Check before shipping:** Anthropic's Agent SDK docs say third-party developers may not offer claude.ai login or subscription rate limits in their products without prior approval. A local tool where each person runs their *own* `claude login` on their *own* machine is the pen.dev pattern, but confirm it is allowed for a product we distribute; the hosted demo must use API keys. Codex: confirm OpenAI's terms for ChatGPT-plan sign-in in third-party harnesses.

---

## 3. Visual direction: crisp product UI

Reference points: Tembo's quiet neutral shell, and the precision of the best YC-era product tools (dense, monochrome, keyboard-first). Inspired by, not copied from: no other company's assets, logos or brand fonts.

### Anti-slop rules
- **Monochrome first.** Ink on near-white. Colour only carries meaning: up/down, the one accent (selection, focus, links), and "needs you" (amber). No rainbow of agent colours.
- **Agents are monogram tags**, not coloured dots or glowing frames: an 18 px square with two letters (HR, BR, KP, BK, RG) on a soft tint. The tint appears only in the tag.
- **No glows, gradients, tilted sticky notes, emoji or decorative badges.** Elevation is one hairline ring plus a short soft shadow; selection is a 1.5 px accent ring with corner handles.
- **One frame anatomy:** 40 px header (tag, title, meta, status) with a divider → content → footer (source in mono, quiet actions). Questions from an agent live inside its frame, not in a separate card.
- **Status is text plus a small icon:** spinner (running), check (done), amber dot (waiting for you). No coloured pills.
- **Type:** Inter 13 px base, 500 for titles, tabular numbers everywhere, Geist Mono only for tool names, times and credits. No display font in the app.
- **Keyboard visible:** physical keycaps (`⌘K`, `$`, `/`, `↵`, `Esc`) wherever a shortcut exists.
- **Copy is specific:** real states ("Pembeli · dijeda, 2/4 hari dimuat"), never filler.

### Tokens
```css
:root {
  --bg: #FBFBFA;  --sidebar: #F7F7F6;  --canvas: #F4F4F3;  --surface: #FFFFFF;
  --ink: #111113; --ink-2: #45464D;    --ink-3: #6E6F78;   --ink-4: #B4B5BB;
  --hair: rgba(0,0,0,0.07);
  --accent: #006BCD;  --accent-ink: #0054A5;  --accent-tint: #EBF5FF;   /* true cobalt, oklch(0.53 0.175 253): no violet lean; 5.3:1 on white */
  --up: #1A7F4B;      --down: #CD2B31;        --wait: #E0782C;   /* IDX: green up, red down, always with +/− */
  --radius-control: 8px; --radius-frame: 12px; --radius-float: 14px;   /* float 14 = button 8 + padding 6 */
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --shadow-surface: 0 0 0 1px rgba(0,0,0,0.06), 0 1px 2px -1px rgba(0,0,0,0.06), 0 2px 4px rgba(0,0,0,0.03);
  --shadow-float: 0 0 0 1px rgba(0,0,0,0.08), 0 16px 40px -16px rgba(0,0,0,0.25), 0 2px 6px -2px rgba(0,0,0,0.08);
  --keycap: 0 0 0 1px rgba(0,0,0,0.10), 0 1px 0 1px rgba(0,0,0,0.08);
}
```
Agent tag tints: HR `#E6F0FB/#0054A5`, BR `#E4F3EA/#1A6640`, KP `#EFE9FA/#5B3A9E`, BK `#FBEBDD/#8F420F`, RG `#EDEDEC/#45464D`.

### Charts
Charts are the product, so they get their own rules (on top of the dataviz method: recessive hairline grid, thin marks, selective labels, one axis, hover by default).
- **Readout first:** last price large (proportional figures), signed change in up/down colour, the "as of" stamp, range switcher (1B 3B 6B 1T) on the same row.
- **Panes, not overlays:** price pane, hairline separator, volume pane (direction colour at ~30% opacity), date axis. Never a second y-scale on the price pane.
- **Axis on the right, in mono, few ticks** (1.000 / 4.000); the last-price tag sits on the axis in the down/up colour and replaces the tick it would collide with.
- **Crosshair, not a floating card:** hairline crosshair with ink tags on both axes; the hovered candle's OHLC, change and volume print as a quiet legend line top-left of the plot.
- **Events are flags, not text:** small numbered ink flags on the top edge with a short leader to the candle; the numbers match the news frame.
- **IDX states are marks:** ARA as a small up-triangle under the candle (labelled once); a run of ARB summarised by one data-computed label ("ARB ×4 · −47,7%") instead of a label per candle; suspension as a 45° hatched band.
- **Selection is a range, not a lasso blob:** accent tint band with hairline edges and drag handles; the ask popover anchors to it.
- **Every label is computed from the data ref**, never typed.

## 4. Design-engineering rules

The two skills are installed in `.claude/skills/` so every Claude Code session on this repo uses them:
- `emil-design-eng` (Emil Kowalski, from animations.dev)
- `make-interfaces-feel-better` (Jakub Krehel, "Details that make interfaces feel better")

Run `make-interfaces-feel-better` in review mode on every UI PR.

### Motion (Emil)
- Never `ease-in` for UI. Enter/exit: `--ease-out`. Moving on screen: `--ease-in-out`. Hover/colour: `ease`.
- Durations: press 100–160 ms; tooltips 125–200 ms; menus 150–250 ms; drawers/modals 200–500 ms. Everything else under 300 ms. Exit faster than enter.
- **Don't animate keyboard-initiated actions** or anything done 100+ times a day (pan, zoom, select, typing in the prompt).
- Never enter from `scale(0)`: start at `scale(0.95)` + `opacity: 0`. Popovers scale from their trigger (`transform-origin`), modals from centre.
- Stagger 30–80 ms (agent shapes appearing: `MOT-02`).
- Animate only `transform` and `opacity`. Transitions (interruptible) for state, keyframes only for one-shot sequences.
- Springs only where physical (dragging frames, momentum pan): bounce 0.1–0.3.
- Reduced motion: keep opacity/colour, drop movement.

### Surfaces and detail (Jakub)
- **Concentric radius:** outer = inner + padding (frame 18 = card 10 + padding 8).
- **Shadow instead of border** on cards and frames (`--shadow-surface`); keep real borders for dividers and inputs.
- **Optical alignment:** icon-side padding = text-side padding − 2 px on buttons with icons.
- **Press:** `scale(0.96–0.97)` on `:active`, 150 ms ease-out, never below 0.95.
- **Hover** only under `@media (hover: hover) and (pointer: fine)`.
- **Numbers:** `font-variant-numeric: tabular-nums` on every price, %, lot, credit and time.
- **Text:** `text-wrap: balance` on headings, `pretty` on short body text; `-webkit-font-smoothing: antialiased`.
- **Icons:** one stroke set; 1.5 px at 14–16 px for regular text, 2 px for medium/semibold; `currentColor`.
- **Hit areas:** ≥ 40×40 on desktop, 44×44 on touch, via padding or pseudo-elements.
- **Performance:** never `transition: all`; `will-change` only on transform/opacity and only when needed.

### Tactile
Controls should feel physical without skeuomorphic decoration:
- Buttons have depth from a hairline ring, a 1 px soft drop and a faint inner bottom edge; on `:active` they scale to 0.96 and the drop disappears, like a key being pressed. Keycaps use a 1 px bottom edge for the same reason.
- Frames lift slightly while dragged (`--shadow-float`, scale 1.01) and settle with a short spring.
- Toggles and segmented controls slide their thumb (`--ease-in-out`, 200 ms).
- Every agent action that changes the board has a visible, local response at the place it happened (shape fade-in, cursor), never only a toast.

### Usability heuristics (checklist per screen)
Nielsen's 10, as they apply to Rumino:
1. **Visibility of system status:** agent badges, step text, "menunggu kamu" counter, credit meter, "data per" stamps.
2. **Match the real world:** Bahasa, IDX terms, Rupiah/lot formatting.
3. **User control:** stop any agent, undo an agent's work as one step, frames the user moves stay put.
4. **Consistency:** one frame anatomy (header → content → source line → actions) for every agent.
5. **Error prevention:** credit estimate before runs; confirmation above budget.
6. **Recognition over recall:** ticker autocomplete, playbooks, next-step chips, ghost frames.
7. **Flexibility:** keyboard map (`INTERACTIONS.md` §17) for experts; buttons for everyone else.
8. **Minimalist design:** one-line takeaways when zoomed out; no decorative data.
9. **Recover from errors:** Bahasa error text with a retry on the failed step only.
10. **Help:** empty board explains itself with starter questions.
