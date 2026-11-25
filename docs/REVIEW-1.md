# Rumino review 1 (flow + UX)

Two reviewers ran the app in demo mode (headless browser) and read the code. Nothing here is fixed yet; this is the backlog, in fix order.

## P0: broken or misleading

| # | Area | Problem | Fix |
|---|---|---|---|
| 1 | Harness | "Numbers only from data" lets bare 4-digit numbers through (`Harga 1935`, `Harga 9750`, `3 juta lot`): every 4-digit token is treated as a year (`values.ts:97`) | Allow 4 digits only as 19xx/20xx years or next to a month; add the cases to tests |
| 2 | Harness | Hentikan does nothing in demo mode; real brains: queued workers start after Stop, children of a stopped planner keep running, pending `ask_user` never resolves | AbortController per agent in `slot()`/`spawn()`, cancel queue + subtree, `board.ask` rejects on abort and clears the card |
| 3 | Demo | Ghost clicks, follow-ups, suggestions 2–4 and "pakai 2 agen" dead-end ("Selesai · 1 agen") with the reason hidden | Script short runs for ghosts/follow-up; otherwise a visible text frame with clickable examples |
| 4 | UX | The broker question sits under the prompt after fit; at 390px the topbar pushes the pill/Hentikan off-screen; wrapped suggestions overlap | Pad fit bounds (top 56, bottom 110); responsive topbar; `min-height` on suggestions |
| 5 | UX | Answer ✓ chip arrives 0–520ms late (inherits the frame's sweep delay `--d`) | Separate `--sweep-d` variable |
| 6 | UX | Agent cursors park on buttons/text ("Broker" over "1 bulan") | Park at the frame's right edge; fade while waiting |
| 7 | MCP | `rumino_ask_user` blocks the HTTP call up to 5 min; clients time out, answer lost | Return `questionId`; add `rumino_wait_answer(questionId, timeout ≤ 50s)` |

## P1: harness gaps a real brain will hit

- Agents can't see the board or wait for each other: add `read_board(scope)` and `wait_for(agentIds)`; `spawn_agent` returns a pre-made frameId and draws parent→child arrow. Findings wait for all evidence.
- Follow-up context is just titles: send frameIds, expand to resolved text + `dr_` refs server-side, place the answer beside the selection with an arrow; clear the chip after sending.
- Same question twice re-runs everything and re-asks answered questions: memory check (replay) + `read_board` (real).
- Status rules: `finish` should be final; MCP agents need an idle timeout; gate `spawn_agent` over MCP.
- Concurrency per run + cap per board; planners count toward a board cap. Memory as `{fact, refs, by}` with `recall`.
- Validation: no self/duplicate arrows; deleting a frame removes its arrows; the broker answer must change the fetch; verify Claude Code `permissionMode` allows Rumino tools headless.

## P1: UX and motion

- Drag lift never shows (selected rule overrides it) and the dragged frame slides under neighbours: lift rule after `.is-selected`, bring to front on drag.
- Selection ring fades in (box-shadow transition always on): animate only transform; shadow only while lifting.
- Reloading a finished board replays every entrance: seed "seen" from the first snapshot.
- 59 shimmers at once (background-position, also under reduced motion): one transform shimmer per frame; off under reduced motion.
- Frame entrance 380ms + 4px blur on large layers: 280ms, 6px, blur ≤ 2px.
- Pill click silently selects the frame and scopes the next question: focus without selecting.
- Waiting frame shows a blank body: intent skeleton at 50% + "Menunggu jawabanmu…".
- Hover indicator looks like selection: hide tldraw's shape indicator.
- Focus states missing on ghost frames and suggestions; parallel selector rings on mouse click.
- Esc in the popover also stops all agents.
- Findings list shows no numbers (preflight `list-style: none`): number badges like the news list.
- Smaller: KPI tabular-nums; sidebar wrapping; suggestion alignment; collapse sidebar < 1024px; Bahasa column names in the popover (Kode/Tanggal/Buka/Tertinggi/Terendah/Penutupan); timeline auto-scrolls; bigger flag hit areas; hover legend collides with candles; hide "/ fokus" on touch; attention ring 3 times only and uniform scale; launch 300ms from the textarea; popover exit; hover gating for touch.

## New details (pass the skills' gates)

1. Status → Selesai: check icon swap (`.rm-icon-in`) + label fade 200ms.
2. Suggestion `:active` scale .98; empty card exits opacity/scale .98, 200ms.
3. Answer chosen: strip exits (opacity, 4px, 180ms), chip arrives 60ms later.
4. Bars draw once: `clip-path inset(0 100% 0 0) → inset(0)`, 420ms, rows `waveDelay(i, n, 120)`.
5. After the pill flies to a question: one ring on the strip, 600ms.
6. Drop settle: 1.012 → 1 with `--ease-out-back`, 220ms.
7. Agent "click" when its block lands: cursor scale .9 → 1, 140ms.
8. Progress reaches 1: fade out 200ms before the block replaces the skeleton.
9. MCP "Disalin": check icon crossfade, hold 1.5s.
10. Popover exit 120ms.

## Missing features (ranked) — all built

| # | Feature | Status |
|---|---|---|
| 1 | Persistence | Built: one JSON file per board in `.rumino/boards/` (snapshot, data refs, event history), atomic debounced writes, safe ids; in-flight agents come back as "stopped", open questions are cleared |
| 2 | Board list + per-question regions | Built: sidebar lists every board (live spinner, age); each question is a run with its own region placed below earlier ones; follow-ups and ghost clicks stay in their region |
| 3 | Replay | Built: "Putar ulang" rebuilds the board from its event history with the original rhythm (gaps ≤ 1.1s), play/pause, scrub, 1×/2×/4×, entrances replay; Esc or "Kembali ke langsung" returns to live |
| 4 | Fork a frame | Built: "Cabangkan" copies a frame (same blocks and data refs) beside the original with a "cabang" arrow |
| 5 | Export with citations | Built: `/laporan/<board>` report in reading order, numbered frames, [n] citations and a sources appendix (tool, params, origin, time, rows); print to PDF; download data as JSON |
| 6 | Watchlist + playbooks | Built: watchlist in the sidebar (per browser; click a ticker to ask); 6 playbooks via "/" in the prompt (↑↓ Enter), filled with the watchlist ticker |
