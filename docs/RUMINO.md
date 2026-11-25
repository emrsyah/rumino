# Rumino: Sectors MCP on a canvas

Status: exploration, not yet in the build order. Branch: `rumino`.

**The AI is the brain, Rumino is the harness:** we provide building blocks (data, visual blocks, layout, verbs) and standards; agents compose them and can create new blocks that pass the same standards. See `HARNESS.md`.

**Rumino is a live research board for the Indonesian stock market (IDX).** You don't chat with one agent; you work on a canvas with several agents at once. They draw on the board: charts, diagrams, maps, tables, notes and arrows, all built from real IDX data through the Sectors MCP server. The board keeps growing. Every result can be questioned, extended or handed to another agent, and the agents ask you things too.

Inspiration: a "board" harness demo (x.com/momito, "why does your harness need to be a chat?"). It shows a plan drawn as a diagram, agent cards with `Running` / `Done` badges, live previews placed next to the plan step that made them, task chips, and one prompt box. Rumino takes that idea and makes it an analyst's desk for IDX.

---

## 1. Principles

1. **The board is the conversation.** No chat log. Every question, answer, follow-up and agent question lives on the canvas, placed next to what it is about. Scrolling back means panning around.
2. **Continuous, never "done".** Every agent finishes with next steps ("Lanjut: bandingkan dengan BMRI?", "Cek arus asing saat laba turun?"). One click starts the next agent. Any shape can be selected and asked about.
3. **Many agents, one board.** Agents run in parallel, each with a name, colour and cursor, each working in its own frame. You can watch one, redirect one, or stop one without blocking the others.
4. **Agents draw, not just answer.** An agent can lay out a whole explanation: a frame with a title, a value-chain diagram, three charts, sticky notes with findings, and arrows connecting them. Not one figure per question.
5. **IDX-native.** Bahasa, Rupiah, IDX terms, IDX sectors, IDX trading rules. It should feel built by someone who trades on IDX, not translated.
6. **Every number is traceable.** Each chart and number links to the MCP call that produced it. Click → see tool, parameters, raw data, time fetched. Agents never type numbers by hand.
7. **Read-only.** No trading, no orders, no write actions. Every board says "Bukan rekomendasi investasi."

---

## 2. Ingredients

### Sectors API (v2) and MCP server
- MCP: `https://sectors-mcp.supertype.ai/mcp` (Streamable HTTP, `Authorization: Bearer <key>`), 65+ tools. Needs an Insider plan key (5,000 credits/month; most calls cost 1 credit). REST base: `https://api.sectors.app/v2/`.
- Daily prices are capped at 90 days per request, so long charts need several calls and a cache.

| Group | Example tools | Drawn as |
|---|---|---|
| Screener | `fetch-companies-by-subsector` (natural-language `q`) | Ranked table, scatter plot |
| Company | `fetch-company-report`, `fetch-shareholders-composition`, `fetch-corporate-actions`, `fetch-listing-performance`, `fetch-company-segments` | Company card, ownership chart, corporate-action timeline, segment breakdown |
| Financials | `fetch-quarterly-financials` | Quarterly bars, margin lines, DuPont tree |
| Market | `fetch-index-daily`, `fetch-daily-transaction`, `fetch-foreign-flow`, `fetch-companies-top-changes`, `fetch-most-traded-stocks`, `fetch-free-float` | Candlestick, foreign-flow bars, movers list |
| Sector | `get-subsectors`, `fetch-industries`, `fetch-subsector-report` | Sector treemap, sector comparison |
| Brokers | `fetch-broker-summary`, `fetch-broker-activity`, `fetch-top-brokers` | Broker flow (Sankey), accumulation chart |
| News & filings | `fetch-news`, `fetch-filings`, `fetch-suspensions` | News cards pinned on a price chart, insider-trade markers |
| Mining | `fetch-mining-*` (sites, production, reserves, licenses, exports, commodity prices) | Map of Indonesia with sites, production vs commodity price, export flows |

### Canvas
- **tldraw SDK** (recommended): free-form canvas, custom shapes can hold any React component, arrows bind to shapes, the editor API is scriptable so agents can draw, and tldraw sync handles multiplayer state. Needs a licence key for production; check terms before launch.
- React Flow (MIT) as fallback, but it is node-graph shaped and weaker for free drawing.

---

## 3. How it works

### The board
- One infinite canvas per board, with a shareable link (read-only for viewers).
- A floating **prompt bar** at the bottom. It knows what is selected: select a chart and type, and the question is about that chart.
- **Header**: live counters (`3 bekerja`, `2 menunggu kamu`, `5 selesai`), credit meter, IHSG ticker, market status (Sesi 1 / Istirahat / Sesi 2 / Tutup, WIB).
- **Agent dock**: one chip per agent with name, colour, status and current step ("Menarik laporan keuangan BBRI kuartal 3…"). Click → camera flies to its frame. Hover → pause / stop / redirect.

### Agents
- Each agent gets a **frame** (a titled region on the board) and draws inside it. Frames auto-place so they never overlap; an agent can grow its frame.
- Agents can **spawn sub-agents** for parallel work ("1 agen per bank"), drawn as child frames linked by arrows.
- Agents **read the board**: they see shapes in their frame, what the user selected, and summaries of other frames, so a new agent can build on earlier work ("pakai daftar emiten dari frame Screener").
- Agents **ask questions** when something is ambiguous, as a question card on the board with clickable answers:
  - "Laba bersih atau laba yang dapat diatribusikan ke pemilik entitas induk?"
  - "Periode: YTD, 1 tahun, atau 5 tahun?"
  The agent waits on that question only; other agents keep working.
- Agents **end with next-step chips** attached to their frame. Click one → a new agent starts next to it, linked by an arrow.

### What agents can draw
Agents get a **canvas toolset** in addition to the Sectors MCP tools:

| Tool | Purpose |
|---|---|
| `read_board(scope)` | Shapes in frame / selection / whole board (summarised) |
| `create_frame(title, near?)` | Claim a region |
| `add_note(text, colour)` | Sticky note with a finding |
| `add_text`, `add_shape`, `draw_path` | Headings, boxes, free drawing (circles, highlights) |
| `add_diagram(nodes, edges, layout)` | Value chains, ownership trees, process flows |
| `add_chart(type, data_ref, encoding, annotations)` | Any chart; data comes by reference to an MCP result, never typed in |
| `add_table(data_ref, columns)` | Sortable table |
| `annotate(shape, at, text)` | Callout on a chart point ("Laba turun 18% setelah rights issue") |
| `connect(a, b, label)` | Arrow between any two shapes |
| `ask_user(question, options)` | Question card |
| `suggest_next(options)` | Next-step chips |
| `spawn_agent(task, near)` | Start a sub-agent |

Charts are **declarative specs** (a small Vega-Lite-like schema validated on the server), not generated code. That keeps them safe, consistent in style, and refreshable: a chart keeps its `data_ref`, so "Perbarui" re-runs the MCP call.

### IDX-native chart and shape library
- **Candlestick + volume** with IDX tick-size (fraksi harga), ARA/ARB markers, suspension gaps, corporate actions (dividen, stock split, HMETD) and news pinned on the timeline.
- **Sector treemap** of IDX market cap by IDX-IC sector / subsector, coloured by change.
- **Valuation scatter**: PER vs ROE, PBV vs ROE, bubble = market cap, by subsector.
- **Quarterly bars** with YoY / QoQ labels; margin lines; DuPont tree.
- **Foreign vs local flow** (net asing) bars over price.
- **Broker flow Sankey**: top buyers → stock ← top sellers, broker codes coloured by foreign / local.
- **Ownership tree**: controlling shareholder → group companies, from shareholder composition.
- **Dividend timeline** (cum date, ex date, payment date) with yield.
- **Mining map of Indonesia**: sites, licences, reserves by province, export destinations.
- **Company card**: logo, ticker, board (Utama / Pengembangan / Akselerasi / Pemantauan Khusus), sector, market cap, key ratios.

### IDX conventions
- Bahasa UI and Bahasa agent output; English-only terms kept where traders use them (PER, PBV, ROE, free float).
- Rupiah formatting: `Rp 1,2 T`, `Rp 850 M`, comma as decimal separator. Prices in Rupiah, volume in lot (1 lot = 100 lembar).
- Tickers as chips (`$BBCA`), typed with `$` autocomplete; dropping a ticker chip onto a chart adds it as a series.
- WIB time, IDX trading sessions and holidays; "data per penutupan 24 Nov 2026" on every data shape.
- Indices: IHSG, LQ45, IDX30, Kompas100.
- IDX market rules shown where relevant: ARA/ARB price bands (ARB is asymmetric), special notation letter codes, Papan Pemantauan Khusus and full call auction (rules changed 28 Sep 2026), UMA notices, pre-opening and pre-closing sessions.
- Retail vocabulary understood in prompts and explained neutrally: bandar, akumulasi/distribusi, haka/haki, gorengan, cum date, lot.

### Guardrails
- Never: price targets, buy/sell signals, "layak beli", "saham pilihan", "bandar masuk = akan naik".
- Interpretations (e.g. labelling a broker "retail" or "institusi") are marked as interpretation; broker charts carry "ini bukan sinyal".
- Public share links must not become promotion boards; every board and every export says "Bukan rekomendasi investasi".

### Interaction details that make it feel seamless
- **Select → ask**: lasso any shapes, type a question; the answer appears beside them, linked.
- **Comment = prompt**: a comment pinned on a chart point ("kenapa turun di sini?") can be sent to an agent.
- **Follow mode**: the camera follows an agent while it draws; any pan or zoom by the user stops following.
- **Live build**: shapes fade in as the agent creates them; charts render empty first with a skeleton, then fill.
- **Zoom levels**: zoomed out shows frame titles and the one-line takeaway per frame; zoomed in shows full detail.
- **Replay**: a timeline slider replays how the board was built. Great for the demo video.
- **Undo across agents**: any agent's shapes can be removed as a group.
- **Templates (playbooks)** to start a board: "Due diligence emiten", "Peta sektor", "Pemburu dividen", "Arus asing & broker", "Tracker IPO", "Peta tambang".

---

## 4. Example session

1. User: *"Bandingkan 4 bank besar: valuasi, pertumbuhan laba, dan arus asing 3 bulan terakhir."*
2. A planner agent draws a plan diagram and spawns 4 bank agents plus a market agent. The dock shows `5 bekerja`.
3. Bank agents fill their frames in parallel: company card, quarterly profit bars, foreign-flow bars. The market agent adds a PBV vs ROE scatter linking all four.
4. One bank agent asks: "Laba bersih atau laba yang dapat diatribusikan?" User clicks the second option; only that agent was waiting.
5. A summary agent writes 3 sticky-note findings with arrows to the charts that support them, then suggests next steps: "Lihat broker yang akumulasi BBNI", "Bandingkan dengan bank digital", "Cek dividen 5 tahun".
6. User circles a dip on the BBNI price chart and writes "kenapa?". A new agent pins the news and filings from that week on the chart and draws a short cause-and-effect diagram.
7. The board is now a full research map. Share link → read-only replay.

---

## 5. Exploring the infinite canvas

From a review of canvas and AI-canvas tools (tldraw agent starter kit and "Fairies", FigJam / Miro AI, Heptabase, Muse, Kosmik, Flora, ComfyUI, Claude / ChatGPT canvas). The goal: Rumino should feel like exploring a space, not a chat pasted onto a canvas.

### Core loop
1. **Ask or drop**: type a question, or drop a `$TICKER` or a template on the board.
2. **Watch it fan out**: a planner frame plus parallel agent frames, built live (follow mode optional).
3. **Scan from altitude**: zoom out, read one-line takeaways, see ghost "belum dijelajahi" frames at the edges.
4. **Poke**: select any shape and ask; answer agents' question cards.
5. **Branch**: fork a frame or open a ghost frame to try a what-if beside the original.
6. **Converge**: tidy into clusters; a summary agent links findings to evidence.
7. **Narrate**: order frames into an "Alur cerita", then share, export or replay.

### Exploration patterns

| Pattern | Seen in | In Rumino (IDX example) |
|---|---|---|
| **Select → ask, answer beside it** | tldraw agent kit, Claude/ChatGPT canvas, Heptabase | Lasso a dip on the BBNI candlestick, type "kenapa?" → answer frame next to the lasso, arrow back to the point |
| **Ghost frames at the edges** | Perplexity related questions, made spatial | Faint "Belum dijelajahi" frames around a cluster: "Bank digital (ARTO, BBYB)?", "Broker yang akumulasi BBNI?". Click → a real agent frame in the same spot. Free until clicked |
| **Fork a frame** ("Cabangkan") | tldraw branching chat, Flora, ComfyUI | Clone a frame with its data refs, change one parameter (5-year window, attributable profit), place it to the right with a dashed arrow |
| **What-if small multiples** ("Bandingkan dengan…") | Flora, ComfyUI sweeps | One chart becomes a strip with shared axes: PBV vs ROE for Bank / Bank Digital / Asuransi |
| **Semantic zoom** | Muse, Heptabase | Far: title + takeaway + agent colour ("BBNI: asing net jual Rp 1,2 T, 3 bln"). Mid: thumbnails. Close: full charts, callouts, sources |
| **Stable placement + districts** | Muse, Obsidian Canvas groups | Never move a frame the user placed. Sector "districts" (Perbankan, Tambang) as landmarks |
| **Tidy on demand** ("Rapikan") | FigJam / Miro AI clustering | Group findings by theme (valuasi / arus asing / dividen); preview first, user confirms |
| **Explored-vs-unexplored minimap** | minimaps + fog of war | Minimap coloured by agent, ghost frames as outlines; optional IDX sector treemap overlay shading sectors the board hasn't touched |
| **Selective refresh** | ComfyUI re-execution | "Perbarui" re-runs a data ref; only dependent shapes re-render; stale shapes marked "data per 24 Nov" |
| **Replay / time travel** | canvas version history | Timeline with one track per agent; "kembalikan ke titik ini" |
| **Narrative path** ("Alur cerita") | Prezi paths, Heptabase | Ordered path through frames, arrow-key presentation; the same order drives export |
| **Live frames across boards** | Kosmik, Muse | Pin "Daftar 4 bank besar" into another board; it stays live |
| **Playbooks** | Miro templates / Flows | A skeleton of empty frames with agent tasks; drop a `$TICKER` and it fills |
| **Agents as characters** | tldraw Fairies, Miro Sidekicks | Cursor + chip with current step; drag an agent onto another frame to redirect it |

### Pitfalls and how Rumino avoids them
- **Clutter**: each agent has a shape budget (e.g. 6 shapes, then a summary note); frames collapse; ghost frames fade after a while; free drawing only for highlights.
- **Agents overwriting each other**: an agent writes only inside its own frame. Elsewhere it can only leave a suggestion card. Every op is attributed, so one agent's work can be undone as a group.
- **The view jumping**: never move user-touched frames; animate new placements; the camera moves only in follow mode.
- **Losing the thread**: every frame has a parent arrow and an origin question; breadcrumbs (IHSG → Perbankan → BBNI → kenapa turun?); takeaways readable when zoomed out.
- **Slow rendering**: off-screen and far-zoomed charts render as images; downsample long price series; tldraw culling.
- **Cost**: show estimated credits before a fork or template runs; shared data-ref cache across agents; concurrency cap.

---

## 6. Use cases

From two reviews: retail investors (about 32 million IDX investor accounts as of Sep 2026, 99.8% retail, over half under 30, researching mostly on phones) and professionals (analysts, fund managers, IPO/M&A teams, IR, journalists, mining analysts, lecturers).

### Retail
| Use case | Sample prompt | Board after agents work | Gaps to confirm with Sectors |
|---|---|---|---|
| **ARA/ARB post-mortem** | "$XXXX ARB 4 hari berturut-turut, ada apa?" | Candlestick with ARA/ARB and suspension gaps; news, filings and UMA pinned on dates; daily broker Sankey; cause-and-effect diagram. Ghosts: free float, controlling holder, same-group stocks | UMA notices, special notation codes |
| **Bandarmology → broker pivot** | "Broker mana yang akumulasi $XXXX sebulan terakhir?" | Accumulation lines per broker over price, Sankey, foreign/local colours. Pivot: "broker ini main di saham apa lagi?" → new frame | "Retail vs institution" broker labels are our interpretation; label them so |
| **Peta konglomerasi** | "Petakan grup [konglomerat] dan kinerja sahamnya YTD." | Ownership tree of company cards, % on edges, coloured by free float, group performance strip | Ultimate owners, KSEI >1% holders, unlisted entities (allow manual nodes) |
| **Pemburu dividen** | "Saham dividen rutin 5 tahun, yield > 6%, cum date bulan depan." | Screener table, dividend calendar, payout vs earnings per stock. Ghost: "dividend trap?" | – |
| **Tracker IPO** | "Kinerja IPO 2026 sejak listing, mana yang masih di atas harga IPO?" | Listing table, small multiples day 1→90, lock-up timeline | IPO pipeline, bookbuilding, underwriters |
| **Rights issue / HMETD explainer** | "$XXXX rights issue, berapa dilusinya dan buat apa dananya?" | Before/after share diagram, use of funds, price around cum/ex, EPS before/after | Structured ratio and exercise price |
| **Musim laporan keuangan** | "Watchlist saya: siapa yang laba Q3 naik, siapa turun?" | Heat grid of the watchlist, one card per ticker, price reaction on release day | – |
| **Rotasi sektor & arus asing** | "Asing keluar dari sektor apa minggu ini?" | Sector treemap coloured by net foreign flow, drill-down frames for top 3 | – |
| **Cek red flag "gorengan"** | "Saham ini naik 300% sebulan, apa red flag-nya?" | Checklist board: free float, holder concentration, losses, broker concentration, notation/FCA and suspension history, each linked to data. Risk literacy, not a verdict | Notation/FCA history |
| **Rebalancing indeks** | "Kandidat masuk/keluar LQ45 berikutnya?" | Criteria table + candidates scatter, labelled "spekulasi, bukan pengumuman" | Official review announcements and thresholds |
| **Morning board** | (saved board) | Movers, ARA/ARB list, most traded, new suspensions, watchlist news | – |

### Professional
| Use case | Sample prompt | Board after agents work | Gaps |
|---|---|---|---|
| **Earnings-season triage** | "Laporan Q3 sudah keluar: tandai emiten LQ45 yang labanya meleset dari tren." | Triage table fans out to one child frame per flagged ticker (bars, margin, filing card), arrows back to rows | No consensus estimates (surprise vs trend only) |
| **Nickel / EV hilirisasi value chain** | "Rantai nilai nikel dari tambang ke baterai: emiten di tiap tahap, produksi, ekspor." | Ore → smelter → precursor → battery diagram with emiten chips per stage; mining map with arrows from sites to emiten | Smelter capacity, unlisted partners |
| **Coal exposure & export flows** | "Emiten batu bara mana yang paling sensitif ke harga HBA dan ekspor ke Tiongkok/India?" | Export Sankey, margin vs coal price scatter, reserves map | – |
| **Cross-border peer comps** | "Bandingkan valuasi bank IDX dengan bank SGX dan KLSE." | Three country frames feeding one PBV vs ROE scatter | FX normalisation; check SGX/KLSE tool depth |
| **IPO comps** | "IPO 2024–2026 sektor konsumer: kinerja sejak listing vs peer." | Listing table, cohort lines, peer scatter | Offer structure |
| **Event study** | "Bagaimana harga emiten setelah HMETD dalam 2 tahun terakhir?" | Event list → charts aligned on event day vs IHSG, outlier annotated | 90-day price cap → many calls, cache needed |
| **IR: "how the market sees us"** | "Posisi $XXXX vs peer: valuasi, kepemilikan asing, broker aktif." | Company card centre, peers around it, foreign flow, broker Sankey | – |
| **Journalism: explain a move** | "Kenapa IHSG turun 3% hari ini?" | Index candles with movers, news pinned on timeline, foreign flow, cause-and-effect diagram | – |
| **Thematic sector map** | "Peta subsektor energi terbarukan dan siapa yang diuntungkan." | Treemap → theme diagram → screener tables per node; agent asks which emiten are in scope | Theme tags are subjective |
| **Finance class** | "Jelaskan DuPont ROE BBRI vs BBCA langkah demi langkah." | DuPont trees, explanatory notes, quiz cards via `ask_user` | – |
| **Research note builder** | "Susun board ini jadi catatan riset 5 halaman." | Frames ordered thesis → evidence → risks, exported | Needs export |

### Demo video picks
1. **ARB post-mortem**: the most emotional retail moment. News, broker and ownership agents converge on one candlestick, and the "kenapa?" circle is the hook.
2. **Peta konglomerasi / nickel value chain**: an ownership tree or value chain spreading across the canvas is the shot chat cannot make, and it shows sub-agent fan-out.
3. **Earnings-season triage**: recurring every quarter, one agent per emiten, the clearest case where a board beats terminal + Excel.

### What these users need beyond v0
- **Mobile**: a vertical frame-by-frame "story" view, and snapshot export as an image or short clip for X / IG / TikTok. Sharing is how retail spreads things.
- **Watchlist** (local, no brokerage link).
- **Citations and export**: every number with tool, parameters and "data per" date; PDF / PPTX / XLSX in frame order.
- **Snapshots and versions**: freeze a board "per penutupan" for a published note; diff against a refresh.
- **Team boards**: multiplayer, comments, mentions, assign a frame.
- **Own data**: upload CSV/XLSX (estimates, unlisted entities) as data refs, clearly labelled as user data.

---

## 7. Other directions (kept for later)

- **Morning board**: a saved board that refreshes each trading day (IHSG, movers, asing, watchlist news, suspensions) with a "catatan pagi" from an agent.
- **Tally on the canvas**: same harness with the Tally semantic layer (fake ERP) as the data source instead of Sectors. This is the client-work story; build the canvas so the data source is a plug-in.
- **Export**: board → report (PDF / doc) in the order frames are linked.
- **Model compare**: the same frame run by Claude and an open-weight model side by side.
- Never: trading, orders, price targets, buy/sell signals.

---

## 8. Architecture

Superseded in detail by `STACK.md` (TanStack Start + TanStack AI, everything in TypeScript, AI via the user's own Claude Code / Codex subscription). Every interaction is listed in `INTERACTIONS.md`.

```
browser (Next.js + tldraw)
  ├─ canvas, IDX shape library, prompt bar, agent dock
  └─ tldraw sync (board state)  ◄───────────────────────┐
                                                         │ shape ops + agent status
server (TanStack Start)                                        │
  ├─ orchestrator: agent pool, concurrency limit, credit budget per board
  ├─ agent runtime: Claude tool loop per agent
  │    tools = Sectors MCP + canvas toolset
  ├─ canvas toolset → validated shape ops → board state
  ├─ data store: MCP results by data_ref (cache per tool+params+trading day)
  └─ eval runner
                │
      Sectors MCP (sectors-mcp.supertype.ai)
```

- **Agents write to the board through the server**, never directly, so every shape op is validated (schema, frame bounds, data_ref exists) and attributed to an agent.
- **Concurrency**: e.g. max 6 running agents per board; extra ones queue and show as `menunggu`.
- **Credits**: cache by trading day; show the credit meter; daily cap per IP for the public demo; prebuilt boards for the video.
- Model-agnostic like Tally: Claude by default, OpenAI-compatible endpoints as an option.

---

## 9. Build order

1. **Spike**: one Claude agent with Sectors MCP + a minimal canvas toolset (`create_frame`, `add_note`, `add_chart`, `connect`) drawing onto a tldraw board. One question end to end.
2. **Data refs and charts**: data store, declarative chart spec, the first IDX shapes (candlestick, quarterly bars, scatter, table, company card). Eval: 20 questions with expected numbers fetched from the REST API, checked against what the charts show.
3. **Many agents**: orchestrator, agent frames and auto-placement, agent dock, cursors, sub-agents, `read_board`.
4. **Exploration loop** (the five patterns to build first): select → ask with the answer beside it; ghost "belum dijelajahi" frames; fork a frame; semantic zoom with takeaways; agent-scoped frames with attribution and group undo. Plus `ask_user` question cards.
5. **IDX depth**: candlestick with ARA/ARB and news markers, broker Sankey, sector treemap, ownership tree, mining map; the three demo boards (ARB post-mortem, konglomerasi, earnings triage) as playbooks.
6. **Polish**: follow mode, tidy, narrative path, replay, share link, mobile story view, rate limits.
7. **Deploy and record** a 60-second video: "Kenapa riset saham harus lewat chat?"

---

## 10. Open questions

- **Positioning**: Tally's "all data is fake" rule exists because Tally stands for client work. Sectors data is public market data from our own product, so it is fine here, but Rumino should be presented as a Sectors / Supertype demo. Decided: its own repository.
- **Credits**: a 5-agent question may use 30 to 60 calls. Is the Insider quota enough for a public demo, or do we need an internal key?
- **tldraw licence** for a public deployment.
- **Data gaps to confirm with Sectors**: UMA notices and notation codes, KSEI >1% holders, IPO pipeline, index-review announcements, consensus estimates, intraday data, structured rights-issue terms, SGX/KLSE tool depth.
- **Agent freedom vs. polish**: how much free drawing to allow before boards get messy. Start with frames + typed shapes, add free drawing (`draw_path`) for highlights only.
