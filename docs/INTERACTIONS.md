# Rumino: interaction catalogue

Every interaction Rumino should support, so nothing gets lost between design and build. See `RUMINO.md` for the product and `STACK.md` for how it is built.

**Phase:** `v0` = in the first public demo, `v1` = right after, `later` = parked.
**IDs** are stable; reference them in issues and commits (e.g. `SEL-03`).

---

## 1. Board and navigation (NAV)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| NAV-01 | Pan | Space + drag, trackpad two-finger, middle mouse | Board moves; momentum on trackpad flick | v0 |
| NAV-02 | Zoom | Pinch, Ctrl/Cmd + scroll, `+` / `-` | Zooms around the pointer, not the centre | v0 |
| NAV-03 | Semantic zoom | Zoom level crosses a threshold | Far: title + one-line takeaway + agent colour. Mid: thumbnails. Close: full charts, callouts, sources | v0 |
| NAV-04 | Zoom to fit | `Shift+1` | Fits all frames | v0 |
| NAV-05 | Zoom to selection | `Shift+2` or double-click a frame header | Camera eases to the frame | v0 |
| NAV-06 | Minimap | Always visible, bottom-right | Frames coloured by agent, ghost frames as outlines, viewport box draggable | v0 |
| NAV-07 | Breadcrumbs | Header | Path of the current frame (IHSG → Grup Contoh → $KRYA → kenapa turun?); click jumps there | v1 |
| NAV-08 | Follow agent | Click an agent chip, or `F` on a selected agent | Camera follows its drawing; any user pan/zoom stops following | v0 |
| NAV-09 | Jump to waiting | Click the "Menunggu kamu" pill in the header | Camera flies to the frame with the open question and selects it | v0 |
| NAV-12 | Activity drawer | Click the agent tags in the header, or `I` | Floating drawer over the canvas (agents, timeline, board memory); not a permanent panel. `Esc` closes it. Keyboard toggles are instant, clicks animate | v0 |
| NAV-10 | Sector overlay | Minimap toggle | IDX sector treemap shading sectors the board hasn't touched | later |
| NAV-11 | Search board | `Cmd+K` | Find frames, tickers, notes; Enter flies to it | v1 |

## 2. Asking (ASK)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| ASK-01 | Ask on empty board | Type in prompt bar + Enter | Planner frame appears, agents fan out | v0 |
| ASK-02 | Suggested questions | Empty board | 6 starter prompts (Bahasa) as buttons | v0 |
| ASK-03 | Ticker autocomplete | Type `$` | List of emiten (ticker, name, sector); inserts a ticker chip | v0 |
| ASK-04 | Playbook picker | Type `/` | Menu above the prompt (no animation: keyboard-triggered): ARB/ARA post-mortem, Due diligence, Pemburu dividen, Arus asing & broker, Peta konglomerasi, Musim laporan; ↑↓ Enter/Tab, Esc; fills the watchlist's first ticker | **built** |
| ASK-05 | Context chips | Anything selected | Prompt bar shows chips for the selection ("Area terpilih · Harga & ARB, 20–24 Nov"); `×` removes | v0 |
| ASK-06 | Drop a ticker | Drag a ticker chip onto empty board | Starts a company card + default playbook | v1 |
| ASK-07 | Drop on a chart | Drag a ticker chip onto a chart | Adds it as a series (same axes) | v1 |
| ASK-08 | Credit estimate | Before sending | "~40 kredit" shown next to send; confirm if above the board budget | v0 |
| ASK-09 | Stop | `Esc` while running, or stop button | Stops all agents started by that prompt | v0 |
| ASK-10 | Edit and re-run | Click the origin question card | Edit the text; re-run replaces or forks (user chooses) | v1 |
| ASK-11 | Voice | Hold mic button (mobile) | Speech to text in Bahasa | later |

## 3. Selection and context (SEL)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| SEL-01 | Select shape | Click | Selection ring; prompt bar context updates | v0 |
| SEL-02 | Multi-select | Shift+click, drag a box | Same | v0 |
| SEL-03 | Lasso and ask | `L`, draw around anything (incl. part of a chart) | Inline prompt appears next to the lasso ("kenapa turun di sini?"); answer frame placed beside it with an arrow back to the region | v0 |
| SEL-04 | Point on a chart | Click a candle/bar/point | Tooltip with values + "Tanya tentang titik ini" | v0 |
| SEL-05 | Range on a chart | Drag along the x-axis | Highlights a date range; becomes context | v0 |
| SEL-06 | Comment = prompt | Pin a comment on a shape, toggle "kirim ke agen" | Comment becomes an agent task anchored there | v1 |
| SEL-07 | Hover preview | Hover a ticker chip, news pin, or source link | Small card (company / headline / tool call) after 300 ms | v0 |

## 4. Agents (AGT)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| AGT-01 | Agent spawn | Planner, sub-agent, ghost click, fork | New frame claims a free spot (never overlaps); agent chip appears in dock | v0 |
| AGT-02 | Live status | While running | Badge: Menunggu / Berjalan / Menunggu kamu / Selesai / Gagal; dock shows current step ("Menarik ringkasan broker 20 Nov, 2/4") | v0 |
| AGT-03 | Agent cursor | While working | Each agent has its own colour (validated categorical palette); its named cursor glides to the frame it is working on, drawn above the frames and fixed in size at any zoom. Queued agents have no cursor | v0 |
| AGT-04 | Work in progress | Agent creates its frame with an `intent` | Frame shows a skeleton shaped like the coming block (chart, list, ownership, bars, text), outlined in the agent's colour, with a progress line (current step + done/total) | v0 |
| AGT-05 | Pause / resume | Hover agent chip → pause | Agent stops at next step; frame shows paused | v1 |
| AGT-06 | Stop agent | Chip → stop | Stops one agent; others continue | v0 |
| AGT-07 | Redirect | Drag agent chip onto another frame, or type in its frame | Agent gets new instruction with that frame as context | v1 |
| AGT-08 | Retry | Failed badge → Coba lagi | Re-runs the failed step only | v0 |
| AGT-09 | Sub-agents | Agent decides | Child frames linked by arrows; parent waits for them | v0 |
| AGT-10 | Parallel agents | Prompt selector (Otomatis, 1, 2, 4, 6, 8) or in the question ("pakai 6 agen", "enam sub-agent", "secara paralel") | The question wins over the selector, the selector over the default (4). Extra agents queue (`antre`, dimmed tag) and start as slots free up; the planner doesn't take a slot. Header shows `N berjalan · M antre · maks K` | v0 |
| AGT-11 | Choose model/provider per agent | Chip menu | Claude Code / Codex / other (see STACK.md) | v1 |
| AGT-12 | Agent log | Activity drawer (`NAV-12`) | Agent statuses and a timestamped timeline of every tool call | v0 |

## 5. Agent → user (AU)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| AU-01 | Question card | Agent calls `ask_user` | Card beside the agent's frame with 2–4 buttons + free text; only that agent waits; counter "menunggu kamu" +1 | v0 |
| AU-02 | Default answer | Question unanswered for N min | Agent continues with its stated default; card shows "dilanjutkan dengan …, ubah?" | v1 |
| AU-03 | Next-step chips | Agent finishes | 2–3 chips on its frame; click starts a linked agent next to it | v0 |
| AU-04 | Ghost frames | Agent finishes | Dashed "Belum dijelajahi" frames at the cluster edge; click turns one into a real frame in place; fade after inactivity | v0 |
| AU-05 | Suggestion card | Agent wants to change a frame it doesn't own | Card with "Terapkan / Abaikan" instead of a direct edit | v1 |
| AU-06 | Notifications | Agent done or waiting while tab hidden | Browser notification + tab title badge | v1 |

## 6. Frames (FRM)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| FRM-01 | Move / resize | Drag header / corner | User-moved frames are pinned; auto-layout never moves them again | v0 |
| FRM-02 | Collapse | Click header chevron | Frame shrinks to title + takeaway | v0 |
| FRM-03 | Fork ("Cabangkan") | Frame footer button | Copy with the same blocks and data refs, placed beside the original with a "cabang" arrow; then select it and ask to change a parameter | **built** |
| FRM-04 | Compare ("Bandingkan dengan…") | Frame/chart button | Small multiples with shared axes | v1 |
| FRM-05 | Refresh ("Perbarui") | Frame button | Re-runs its data refs; dependent shapes marked stale, then update | v1 |
| FRM-06 | Delete | `Backspace` | Removes frame; arrows to it removed; undoable | v0 |
| FRM-07 | Undo agent's work | Agent chip → Urungkan semua | Removes every shape that agent created, as one step | v0 |
| FRM-08 | Lock | Frame menu | Agents and tidy can't change it | v1 |
| FRM-09 | Pin to another board | Frame menu | Live copy in another board | later |

## 7. Shapes, drawing and charts (DRW)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| DRW-01 | Sticky note | `N` | Yellow note; can be sent to an agent | v0 |
| DRW-02 | Text | `T` | Free text | v0 |
| DRW-03 | Arrow | `A`, drag between shapes | Binds both ends; label on double-click | v0 |
| DRW-04 | Highlighter | `H` | Free-hand highlight (only free drawing agents may also use) | v1 |
| DRW-05 | Chart tooltip | Hover | Values with IDX formatting (Rp 1,2 T, lot, WIB) | v0 |
| DRW-06 | Chart type switch | Chart menu | Line ↔ candle ↔ bar where valid | v1 |
| DRW-07 | Change period | Chart chips (1B, 3B, 1T, 5T) | Refetch through cache | v0 |
| DRW-08 | Annotation callout | Agent `annotate` or user `C` on a point | Callout attached to a data point; moves with the chart | v0 |
| DRW-09 | Table sort/filter | Header click | Client-side | v0 |
| DRW-10 | Diagram edit | Drag nodes | Edges follow | v1 |

## 8. Data and provenance (DATA)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| DATA-01 | Source line | Every data shape | Tool name + call count + "data per 25 Nov 2026" | v0 |
| DATA-02 | Inspect tool call | Click source line | Drawer: tool, parameters, raw JSON, fetched at, credits | v0 |
| DATA-03 | Number → source | Click any number | Highlights the row in the raw data | v1 |
| DATA-04 | Stale marker | Data older than last close | Subtle "basi" badge + Perbarui | v1 |
| DATA-05 | Interpretation label | Agent writes an interpretation | "Interpretasi agen" label, different style from data | v0 |
| DATA-06 | Upload own data | Drop CSV/XLSX | Becomes a data ref labelled "data kamu" | later |

## 9. Organise and tell the story (ORG)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| ORG-01 | Tidy ("Rapikan") | Header button | Preview of clustered layout by theme; Terapkan / Batal | v1 |
| ORG-02 | Question regions | Automatic per question (run) | Each question's frames sit in a soft region labelled "Pertanyaan N"; new questions start below; follow-ups stay in their region | **built** |
| ORG-03 | Narrative path ("Alur cerita") | Header button, click frames in order | Numbered path; arrow keys present it full screen | v1 |
| ORG-04 | Summary agent | "Ringkas papan" | Findings note with arrows to evidence | v0 |

## 10. History (HIS)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| HIS-01 | Undo / redo | `Cmd+Z` / `Cmd+Shift+Z` | User and agent ops, attributed | v0 |
| HIS-02 | Replay | Header "Putar ulang" | Rebuilds the board from its event history (gaps compressed to 1.1s): play/pause, scrub, 1×/2×/4×; entrances, cursors and skeletons replay; Esc returns to live | **built** |
| HIS-03 | Restore point | Replay → "Kembalikan ke titik ini" | Forks the board at that point | later |
| HIS-04 | Snapshot | "Bekukan per penutupan" | Read-only copy with data frozen | v1 |

## 11. Share, export, collaborate (SHR)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| SHR-01 | Share link | "Bagikan" | Read-only link; opens in replay or final view | v0 |
| SHR-02 | Save frame as image | Frame menu / mobile button | PNG with source line and disclaimer burned in | v0 |
| SHR-03 | Export report | Header "Ekspor" | `/laporan/<board>`: questions and frames in reading order, [n] citations per frame, sources appendix; print → PDF; download JSON | **built** |
| SHR-04 | Export data | Frame menu | CSV/XLSX of its data refs | v1 |
| SHR-05 | Multiplayer | Invite | Live cursors for people too, comments, mentions | later |

## 12. Watchlist (WL)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| WL-01 | Watchlist | Sidebar | Add a 4-letter ticker; click it to ask a due-diligence question; × removes; stored per browser | **built** |
| WL-02 | Morning board | Open app on a trading day | Saved board refreshes; "sejak kunjungan terakhir" diff | later |

## 13. Mobile (MOB)

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| MOB-01 | Story view | Phone width | One frame per screen, progress bar, swipe left/right | v0 |
| MOB-02 | Ask about frame | Bottom input | Context = current frame | v0 |
| MOB-03 | Board peek | Pinch out | Read-only zoomed-out board, tap a frame to open | v1 |
| MOB-04 | Share image | Button | SHR-02 + native share sheet | v0 |

## 14. Motion and feedback (MOT)

Rules come from Emil Kowalski's design-engineering skill and Jakub Krehel's "make interfaces feel better" (see `STACK.md`).

| ID | Moment | Behaviour | Phase |
|---|---|---|---|
| MOT-01 | Button press | `scale(0.97)` on `:active`, 100–150 ms ease-out | v0 |
| MOT-02 | Shape enters | Opacity 0→1, scale 0.96→1, 200–250 ms ease-out; siblings staggered 30–50 ms | v0 |
| MOT-03 | Frame placement | Animates from the parent's edge to its spot | v0 |
| MOT-04 | Camera moves | Eased, ≤ 400 ms; never on its own unless follow mode | v0 |
| MOT-05 | Hover | Only under `@media (hover: hover)`; no layout shift | v0 |
| MOT-06 | Status change | Badge cross-fades; Selesai gets a brief tick, no confetti | v0 |
| MOT-07 | Skeletons | Shimmer only while loading, max 1 per frame | v0 |
| MOT-08 | Reduced motion | `prefers-reduced-motion` → fades only, no scale/slide | v0 |
| MOT-09 | Interruptible | Every transition can be interrupted (CSS transitions, not keyframes, for state) | v0 |

## 15. Errors, limits, empty states (ERR)

| ID | Case | Behaviour | Phase |
|---|---|---|---|
| ERR-01 | Tool call fails | Frame shows what failed in Bahasa + Coba lagi; other agents unaffected | v0 |
| ERR-02 | Data not available | Agent says so on the board ("Sectors belum punya data UMA"), never guesses | v0 |
| ERR-03 | Credits low | Meter turns amber at 80%; new runs need confirmation | v0 |
| ERR-04 | Rate limit | Queue with countdown | v0 |
| ERR-05 | AI provider not connected | Setup card: connect Claude Code / Codex / API key (STACK.md) | v0 |
| ERR-06 | Market closed / suspended stock | Banner on affected shapes | v0 |
| ERR-07 | Empty board | Suggested questions + playbooks + short explainer | v0 |

## 16. Guardrails (SAFE)

| ID | Rule | Phase |
|---|---|---|
| SAFE-01 | "Bukan rekomendasi investasi" on every board, frame image and export | v0 |
| SAFE-02 | No price targets, buy/sell signals, "layak beli", "saham pilihan", "bandar masuk = akan naik" | v0 |
| SAFE-03 | Broker and flow charts carry "ini bukan sinyal" | v0 |
| SAFE-04 | Read-only: no orders, no brokerage links | v0 |

## 17. Blocks made by agents (BLK)

How a person sees and controls the blocks agents create (`HARNESS.md` §5).

| ID | Interaction | Trigger | Behaviour | Phase |
|---|---|---|---|---|
| BLK-01 | "Blok baru" badge | Agent places a tier 2/3 block | Badge on the block; click shows its spec/code, gate results and the agent's reason | v1 |
| BLK-02 | Review and promote | Badge → Tinjau | Side-by-side: block, gate report, screenshots light/dark/zoom; Terima (shared registry) / Hanya papan ini / Tolak | v1 |
| BLK-03 | Gate failure | Gate fails | Agent sees the report and retries; the person sees only "agen sedang memperbaiki blok" unless it gives up | v1 |
| BLK-04 | Block gallery | Sidebar → Blok | Every registry block with examples and who made it | v1 |
| BLK-05 | Save as recipe | Select shapes → Simpan sebagai blok | Tier 1 recipe from the selection | v1 |

## 18. Motion map (built)

Built with Emil Kowalski's `animate` and `choreograph` skills (installed in `.claude/skills/`). Nothing animates on pan, zoom, select, typing or keyboard shortcuts.

| Moment | Tier | Motion |
|---|---|---|
| Send a question | occasional | the text lifts off the prompt (−36px, blur 2px, 420ms ease-out); a question card appears on the board |
| Agents spawn | rare | header tags pop in on a shrinking-gap wave (≤160ms total); live cursors glide to each agent's frame (700ms ease-in-out) |
| Frame appears | once per frame | rise 8px + scale 0.97 + de-blur 4px, 380ms ease-out; never replayed on remount |
| Chart first draw | once per data ref | candles sweep left→right (520ms, ease-out applied to the delays), ARA marks pop, event flags drop with a small overshoot, range band fades, its label lands, last-price tag slides in |
| Findings | once per block | lines write in with shrinking gaps |
| Arrows | once per arrow | stroke draws source→target (620ms ease-in-out); head and label fade in after |
| Question | per question | strip slides in; header pill pops, then an attention ring after 2.5s, every 6s |
| Answer | per answer | becomes a ✓ chip in the frame footer (icon swap: scale 0.25→1, blur 4px→0) |
| Run finished | once per run | one light sweep across the frames in reading order; header turns into ✓ Selesai · N agen · time |
| Drag a frame | per drag | lifts (scale 1.012 + float shadow), settles on drop |
| Hover news ↔ flag | hover | linked highlight, 150ms colour/scale |
| Source popover | per open | scales from its trigger, 180ms ease-out |
| Reduced motion | all | everything collapses to opacity fades; sweep, rings and cursor travel are removed |

### Magic moments (built)

| Moment | Tier | What happens |
|---|---|---|
| **Summon** | rare, once per agent | Each agent's cursor launches from the centre of the question card with a three-dot comet trail (780–960ms, `--ease-in-out`) and lands on its frame; the frame unfolds from that exact point (`clip-path: circle()` 560ms `--ease-out`, origin `--ox/--oy`). Other entrances keep the plain fade |
| **Evidence spotlight** | hover (mouse only) | Hover a finding: every frame holding the data behind that line (derived refs traced to their source) steps forward with an accent ring, the rest dims to 28% (220ms), a light packet runs along a beam from the finding to each piece of evidence (linear, 900ms loop), and a "(pin N)" in the line lights chart flag N |
| **Brush to ask** | direct manipulation | Drag across candles: a live band follows the pointer with the move computed from the data ("5 Nov–17 Nov · +110,8%", no easing while dragging). Release: an ask chip lands above it (260ms `--ease-out-back`); "Tanya agen" sends agents with that range as context and places the question card next to the chart. Esc or × clears it |

### Selection, size and tidy (built)

| Interaction | What happens |
|---|---|
| **Resize a frame** | Frames have resize handles (no rotate). Content reflows; the new size is saved and marked `userSized`, so agents placing blocks later keep it. Min 220×64 |
| **Multi-select as context** | Shift-click or brush several frames (and your own sticky notes). Each shows as a chip under "Konteks" in the prompt with the agent's code; × removes one. On send, frame ids go to the server and expand into their text, numbers and `dr_` data refs, so agents reuse the data instead of fetching again. The answer is placed beside the selection, and the chips clear after sending |
| **Selection bar** | Floats above any selection (hidden while dragging or resizing, no animation: selecting is high-frequency): "N dipilih", Tanya, Bandingkan and Ringkas (2+ frames: writes a ready question into the prompt), Cabangkan (one frame), Hapus |
| **Delete key** | Delete/Backspace on a selected frame removes it on the server too, with its arrows |
| **Rapikan** | Dock button: re-packs every question's frames into a tidy grid, questions top to bottom in the order asked. Frames glide to their new places (420ms ease-in-out), then the view fits all |
| **Frame "⋯" menu** | Every finished frame has a "⋯" in its header (replaces the footer fork button). Opens at screen size (readable at any zoom), scales from the button, 160ms ease-out; Esc goes back one level, then closes; ↑↓ move between items. It holds: an **ask field** ("Tanya tentang …", Enter sends; the frame goes along as context and the answer lands beside it) with up to 3 **quick questions** that fit the frame's blocks (chart: what moved the price; news: which story mattered; ownership: who changed; brokers: who accumulated; findings: show the evidence; always: explain simply). **Ganti emiten** (re-run the same frame for another 4-letter code, watchlist suggested), **Bandingkan dengan…** (same frame, two tickers), **Ubah periode** (charts: 1/3/6 bulan, 1 tahun), **Cabangkan**, **Salin sebagai teks** (title, lines, data range for charts, sources, disclaimer), **Salin data (CSV)** (the frame's data rows), **Lihat sumber**, **Fokuskan** (zoom to it), **Hapus** |
| **Playbook icons** | Each "/" playbook has its own 16px line icon (ARB/ARA: falling arrow; due diligence: document with magnifier; dividends: coin stack; foreign flow: globe with arrows; conglomerate: org tree; earnings season: bar chart) |

## 19. Keyboard map

| Key | Action |
|---|---|
| `V` | Select |
| `L` | Lasso and ask |
| `N` / `T` / `A` / `H` | Note / text / arrow / highlighter |
| `F` | Follow selected agent |
| `Space` + drag | Pan |
| `Shift+1` / `Shift+2` | Fit all / fit selection |
| `Cmd+K` | Search board |
| `/` | Focus prompt (in prompt: playbooks) |
| `$` | Ticker autocomplete (in prompt) |
| `I` | Open / close the activity drawer |
| `Esc` | Close the drawer, else stop the current run |
| `Delete` / `Backspace` | Delete the selected frames |
| `Shift`+click / drag | Add frames to the selection (they become context for the next question) |
| `Cmd+Z` / `Cmd+Shift+Z` | Undo / redo |
| `←` / `→` | Narrative path / mobile story |
