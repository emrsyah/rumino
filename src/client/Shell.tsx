import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Editor } from 'tldraw'
import type { BrainStatus } from '#/harness/orchestrator'
import { Toaster, toast } from 'sonner'
import { DetailLayer } from './blocks/Detail'
import { type KeyInfo, SettingsList } from './Settings'
import { type Ticker, TickerOptions, markTickers, searchTickers, tickerQueryAt, useTickers } from './Tickers'
import { celebrate, markGenesis, onPromptDraft, waveDelay } from './fx'
import { PLAYBOOKS, type Playbook, fill, useWatchlist, watchlist } from './playbooks'
import { useBoard } from './store'
import { AgentTag, Check, Icon, PlaybookIcon, Picker, Spinner, StatusText } from './ui'

const Canvas = lazy(() => import('./Canvas').then((m) => ({ default: m.Canvas })))

const SUGGESTIONS = [
  '$KRYA ARB 4 hari berturut-turut, ada apa?',
  'Bandingkan 4 bank besar: valuasi dan arus asing 3 bulan',
  'Peta konglomerasi Grup Contoh dan kinerja sahamnya',
  'Saham dividen rutin 5 tahun dengan yield di atas 6%',
]

/** "baru", "5m", "2j", "3h": short relative time for the board list. */
function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return 'baru'
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  return h < 24 ? `${h}j` : `${Math.round(h / 24)}h`
}

const time = (t: number) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

// ---- sidebar: drag its edge to resize, collapse it away; remembered per browser ----

const SIDE_MIN = 200
const SIDE_MAX = 440
const SIDE_DEFAULT = 232
type Side = { width: number; open: boolean }
const SIDE_SERVER: Side = { width: SIDE_DEFAULT, open: true }
let side: Side | null = null
const sideListeners = new Set<() => void>()
function readSide(): Side {
  if (side) return side
  try {
    const raw = JSON.parse(localStorage.getItem('rumino:sidebar') ?? 'null') as Partial<Side> | null
    side = {
      width: Math.min(SIDE_MAX, Math.max(SIDE_MIN, Number(raw?.width) || SIDE_DEFAULT)),
      open: raw?.open !== false,
    }
  } catch {
    side = { ...SIDE_SERVER }
  }
  return side
}
function setSide(next: Partial<Side>, persist = true) {
  side = { ...readSide(), ...next }
  if (persist)
    try {
      localStorage.setItem('rumino:sidebar', JSON.stringify(side))
    } catch {
      // private window or blocked storage: it still works for this visit
    }
  for (const f of sideListeners) f()
}
function useSide() {
  return useSyncExternalStore(
    (f) => {
      sideListeners.add(f)
      return () => sideListeners.delete(f)
    },
    readSide,
    () => SIDE_SERVER,
  )
}

/** The sidebar's right edge: drag to resize (snap shut below the minimum), double-click to reset, arrows from the keyboard. */
function SidebarEdge({ width }: { width: number }) {
  const [dragging, setDragging] = useState(false)
  return (
    // a focusable, draggable window splitter (WAI-ARIA separator pattern); an <hr> cannot take focus or a value
    <div
      className="sidebar-edge"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="separator"
      aria-orientation="vertical"
      aria-label="Ubah lebar sidebar"
      aria-valuemin={SIDE_MIN}
      aria-valuemax={SIDE_MAX}
      aria-valuenow={width}
      tabIndex={0}
      data-dragging={dragging || undefined}
      title="Seret untuk ubah lebar · klik dua kali untuk reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        const startX = e.clientX
        const startW = width
        setDragging(true)
        document.body.dataset.resizing = 'col'
        const move = (ev: PointerEvent) => {
          const w = startW + ev.clientX - startX
          // dragged well past the minimum: it folds away, like closing it
          if (w < SIDE_MIN - 70) setSide({ open: false, width: startW }, false)
          else setSide({ open: true, width: Math.min(SIDE_MAX, Math.max(SIDE_MIN, w)) }, false)
        }
        const up = () => {
          setDragging(false)
          delete document.body.dataset.resizing
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          setSide({})
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      }}
      onDoubleClick={() => setSide({ width: SIDE_DEFAULT })}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 16
        if (e.key === 'ArrowLeft') setSide({ width: Math.max(SIDE_MIN, width - step) })
        else if (e.key === 'ArrowRight') setSide({ width: Math.min(SIDE_MAX, width + step) })
        else return
        e.preventDefault()
      }}
    />
  )
}

/** "Tambah emiten": search IDX tickers by code or name, pick one to add it to the watchlist. */
function WatchAdd() {
  const all = useTickers()
  const list = useWatchlist()
  const [q, setQ] = useState('')
  const [focused, setFocused] = useState(false)
  const [index, setIndex] = useState(0)
  const query = q.replace(/^\$/, '').trim()
  const open = focused && query.length > 0
  const items = open
    ? searchTickers(
        all.filter((t) => !list.includes(t.symbol)),
        query,
        6,
      )
    : []
  const active = Math.min(index, Math.max(0, items.length - 1))
  const add = (symbol: string) => {
    if (watchlist.add(symbol)) {
      setQ('')
      setIndex(0)
    } else
      toast(list.includes(symbol.toUpperCase()) ? `$${symbol.toUpperCase()} sudah ada di watchlist` : 'Emiten tidak ditemukan', {
        description: 'Cari dengan kode (BBCA) atau nama (Bank Central).',
      })
  }
  return (
    <form
      className="watch-add"
      onSubmit={(e) => {
        e.preventDefault()
        if (items[active]) add(items[active].symbol)
        else if (query) add(query)
      }}
    >
      <label htmlFor="rumino-watch" className="sr-only">
        Cari emiten untuk watchlist
      </label>
      <input
        id="rumino-watch"
        className="watch-input"
        value={q}
        maxLength={40}
        autoComplete="off"
        spellCheck={false}
        placeholder="+ Tambah emiten"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? 'rumino-watch-list' : undefined}
        aria-activedescendant={open && items[active] ? `rumino-watch-list-${items[active].symbol}` : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setQ(e.target.value)
          setIndex(0)
        }}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
            e.preventDefault()
            setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            setQ('')
            e.currentTarget.blur()
          }
        }}
      />
      {open && (
        <div className="watch-menu">
          <TickerOptions
            id="rumino-watch-list"
            items={items}
            active={active}
            query={query}
            onPick={(t) => add(t.symbol)}
            onActive={setIndex}
            empty={/^[A-Za-z]{4}$/.test(query) ? `Enter untuk menambah $${query.toUpperCase()}` : undefined}
          />
        </div>
      )}
    </form>
  )
}

/** The board's name in the top bar: click to rename in place; Enter or leaving saves, Esc cancels. */
function BoardTitle({ title, rename }: { title: string; rename: (t: string) => Promise<{ error?: string }> }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(title)
  // shown until the server's own update arrives, so the new name never flickers back
  const [pending, setPending] = useState<string | null>(null)
  const shown = pending ?? title
  if (pending !== null && pending === title) setPending(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) input.current?.select()
  }, [editing])
  const save = () => {
    setEditing(false)
    const t = draft.replace(/\s+/g, ' ').trim()
    if (!t || t === title) return
    setPending(t)
    void rename(t).then((r) => {
      if (r.error) {
        setPending(null)
        toast.error(r.error)
      }
    })
  }
  if (editing)
    return (
      <input
        ref={input}
        className="board-title-input"
        value={draft}
        maxLength={80}
        aria-label="Nama papan"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') save()
          else if (e.key === 'Escape') setEditing(false)
        }}
        style={{ width: `${Math.min(48, Math.max(12, draft.length + 2))}ch` }}
      />
    )
  return (
    <h1 className="board-title">
      <button
        type="button"
        onClick={() => {
          setDraft(shown)
          setEditing(true)
        }}
        title="Klik untuk ganti nama"
      >
        {shown}
      </button>
    </h1>
  )
}

const SidebarIcon = (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <rect x="2" y="3" width="12" height="10" rx="2" />
    <path d="M6 3 V13" />
  </svg>
)

export function Shell({ boardId }: { boardId: string }) {
  const { state, store } = useBoard(boardId)
  const sidebar = useSide()
  const [selected, setSelected] = useState<{ frames: string[]; notes: string[] }>({ frames: [], notes: [] })
  const [text, setText] = useState('')
  const [tool, setTool] = useState<'select' | 'hand' | 'note' | 'arrow'>('select')
  // following re-fits the camera as frames appear: opt-in, since it takes the zoom out of your hands
  const [follow, setFollow] = useState(false)
  const tickers = useWatchlist()
  useEffect(
    () =>
      onPromptDraft((d) => {
        setText(d.text)
        requestAnimationFrame(() => {
          const el = input.current
          if (!el) return
          el.focus()
          el.setSelectionRange(el.value.length, el.value.length)
        })
      }),
    [],
  )
  const [pbIndex, setPbIndex] = useState(0)
  const boardsQ = useQuery({
    queryKey: ['boards'],
    queryFn: async () =>
      (await (await fetch('/api/boards')).json()) as Array<{ id: string; title: string; updatedAt: number; running: boolean }>,
    refetchInterval: 5000,
  })
  // "/" at the start of the prompt opens the playbook menu, filtered by what follows
  const pbQuery = text.startsWith('/') ? text.slice(1).trim().toLowerCase() : null
  const pbMatches = pbQuery === null ? [] : PLAYBOOKS.filter((p) => `${p.name} ${p.hint}`.toLowerCase().includes(pbQuery))
  // "$" opens a ticker search at the caret, filtered by the letters typed after it
  const allTickers = useTickers()
  const knownTickers = useMemo(() => new Set(allTickers.map((t) => t.symbol)), [allTickers])
  const [caret, setCaret] = useState(0)
  const [tkIndex, setTkIndex] = useState(0)
  // Esc closes the menu for this one "$" (remembered by where it starts) until another is typed
  const [tkClosed, setTkClosed] = useState<number | null>(null)
  const tk = pbQuery === null ? tickerQueryAt(text, caret) : null
  const tkOpen = tk !== null && tk.start !== tkClosed && allTickers.length > 0
  const tkMatches = tkOpen ? searchTickers(allTickers, tk.query) : []
  const tkActive = Math.min(tkIndex, Math.max(0, tkMatches.length - 1))
  const mirror = useRef<HTMLDivElement>(null)
  const pickTicker = (t: Ticker) => {
    if (!tk) return
    const before = text.slice(0, tk.start)
    const after = text.slice(caret).replace(/^[A-Za-z]*/, '')
    const insert = `$${t.symbol}${after.startsWith(' ') ? '' : ' '}`
    const pos = before.length + insert.length
    setText(before + insert + after)
    setCaret(pos)
    setTkIndex(0)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(pos, pos)
    })
  }
  const usePlaybook = (p: Playbook, ticker = tickers[0] ?? 'KRYA') => {
    setText(fill(p, ticker))
    setPbIndex(0)
    requestAnimationFrame(() => input.current?.focus())
  }
  // how many agents may run at once; remembered per browser (a convenience, not shared state)
  const [parallel, setParallel] = useState<'auto' | number>(() => {
    try {
      const v = localStorage.getItem('rumino:parallel')
      return v && v !== 'auto' ? Number(v) : 'auto'
    } catch {
      return 'auto'
    }
  })
  const pickParallel = (v: 'auto' | number) => {
    setParallel(v)
    try {
      localStorage.setItem('rumino:parallel', String(v))
    } catch {}
  }
  const [activityOpen, setActivityOpen] = useState(false)
  // keyboard toggles are instant (no animation for actions people repeat); clicks animate
  const [instant, setInstant] = useState(false)
  const toggleActivity = (open = !activityOpen, viaKeyboard = false) => {
    setInstant(viaKeyboard)
    setActivityOpen(open)
  }
  const focusFrame = (frameId: string) => {
    setFollow(false)
    if (editor.current) void import('./Canvas').then((m) => editor.current && m.focusFrame(editor.current, frameId))
  }
  const editor = useRef<Editor | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const setEditor = useCallback((e: Editor) => {
    editor.current = e
  }, [])
  const status = useQuery({
    queryKey: ['status'],
    queryFn: async () =>
      (await (await fetch('/api/status')).json()) as { brain: BrainStatus; sectors: 'mcp' | 'fixture'; sectorsKey?: KeyInfo },
    staleTime: 60_000,
  })

  const agents = useMemo(() => state.agents.toSorted((a, b) => a.startedAt - b.startedAt), [state.agents])
  // workers actually running now (the planner mostly waits on them, so it isn't counted)
  const running = agents.filter((a) => a.status === 'running' && a.code !== 'PR').length
  const waiting = agents.filter((a) => a.status === 'waiting').length
  const queued = agents.filter((a) => a.status === 'queued').length
  const waitingFrame = [...state.frames.values()].find((f) => f.question && !f.question.answer)
  // selected frames travel as real context (ids, expanded on the server); notes as their text
  const selectedFrames = selected.frames.map((id) => state.frames.get(id)).filter((f): f is NonNullable<typeof f> => Boolean(f && !f.ghost))
  const hasContext = selectedFrames.length > 0 || selected.notes.length > 0
  const deselect = (frameId: string) => {
    const ed = editor.current
    const shape = ed?.getSelectedShapes().find((sh) => (sh.props as { frameId?: string }).frameId === frameId)
    if (ed && shape) ed.deselect(shape.id)
  }
  const empty = state.connected && state.frames.size === 0 && agents.length === 0
  // the tab says which board this is, and that agents are at work on it
  const working = agents.some((a) => a.status === 'running' || a.status === 'queued' || a.status === 'waiting')
  useEffect(() => {
    const name = state.title && state.title !== 'Papan baru' ? state.title : 'Papan baru'
    document.title = `${working ? '● ' : ''}${name} · Rumino`
  }, [state.title, working])

  // ---- run clock: from the latest question until every agent of that run is finished
  const runStart = agents.filter((a) => a.code === 'PR').at(-1)?.startedAt
  const runAgents = runStart ? agents.filter((a) => a.startedAt >= runStart) : []
  const live = runAgents.some((a) => a.status === 'running' || a.status === 'queued' || a.status === 'waiting')
  const runEnd = live ? undefined : Math.max(0, ...runAgents.map((a) => a.endedAt ?? 0)) || undefined
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!live) return
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [live])
  const elapsed = runStart ? Math.max(0, Math.round(((runEnd ?? now) - runStart) / 1000)) : 0
  const clock = elapsed >= 60 ? `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}` : `${elapsed} dtk`

  // ---- the run just finished cleanly: one light sweep across the board (delight, once per run)
  const wasLive = useRef(false)
  useEffect(() => {
    if (wasLive.current && !live && runAgents.length > 1 && runAgents.every((a) => a.status === 'done')) celebrate()
    wasLive.current = live
  }, [live, runAgents])

  // ---- the sent question lifts off the prompt toward the board
  const [launches, setLaunches] = useState<Array<{ id: number; text: string }>>([])
  const [leaving, setLeaving] = useState<string | null>(null)
  const launchSeq = useRef(0)
  const send = (q = text) => {
    const question = q.trim()
    if (!question) return
    // the board's first question: marked before asking, since the ask adds its card at once
    if (empty) markGenesis()
    void store.ask(
      question,
      selected.notes.map((n) => `Catatan pengguna: ${n}`),
      undefined,
      parallel,
      selectedFrames.map((f) => f.id),
    )
    // the context was used: clear it so the next question starts fresh
    editor.current?.selectNone()
    // ...and the welcome card dissolves while the question card arrives with ceremony
    if (empty) {
      setLeaving(question)
      window.setTimeout(() => setLeaving(null), 460)
    }
    const id = ++launchSeq.current
    setLaunches((l) => [...l, { id, text: question }])
    window.setTimeout(() => setLaunches((l) => l.filter((x) => x.id !== id)), 450)
    setText('')
  }

  const pickTool = (t: typeof tool) => {
    setTool(t)
    editor.current?.setCurrentTool(t === 'note' ? 'note' : t)
  }

  // Keyboard: / focuses the prompt, Esc stops all agents (outside text fields), V/H/N/A pick tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inField = e.target instanceof HTMLElement && e.target.closest('textarea,input,[contenteditable="true"]') !== null
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault()
        setSide({ open: !readSide().open })
      } else if (e.key === '/' && !inField) {
        e.preventDefault()
        input.current?.focus()
      } else if (e.key === 'Escape' && !inField && activityOpen) {
        toggleActivity(false, true)
      } else if (e.key === 'Escape' && !inField && state.replay) {
        store.stopReplay()
      } else if (e.key === 'Escape' && !inField && live) {
        void store.stop()
      } else if (!inField && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'i') {
        toggleActivity(!activityOpen, true)
      } else if (!inField && e.shiftKey && e.key === '!') {
        if (editor.current) void import('./Canvas').then((m) => editor.current && m.fitAll(editor.current))
      } else if (!inField && !e.metaKey && !e.ctrlKey) {
        const map: Record<string, typeof tool> = { v: 'select', h: 'hand', n: 'note', a: 'arrow' }
        const t = map[e.key.toLowerCase()]
        if (t) pickTool(t)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const brain = status.data?.brain
  return (
    <div className="shell">
      <DetailLayer boardId={boardId} />
      <Toaster
        position="top-center"
        offset={56}
        toastOptions={{
          style: { fontFamily: 'var(--font)', fontSize: 13, borderRadius: 12, boxShadow: 'var(--shadow-float)', border: 0 },
        }}
      />
      <aside
        className="sidebar"
        id="rm-sidebar"
        aria-label="Navigasi"
        data-collapsed={!sidebar.open || undefined}
        inert={!sidebar.open}
        style={{ '--side-w': `${sidebar.width}px` } as React.CSSProperties}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, height: 32, padding: '0 4px 0 6px' }}>
          {Icon.logo}
          <span style={{ fontWeight: 600, fontSize: 14, letterSpacing: '-0.01em', marginLeft: 6 }}>Rumino</span>
          <button
            type="button"
            className="ghost icon-btn"
            style={{ marginLeft: 'auto' }}
            onClick={() => setSide({ open: false })}
            aria-label="Tutup sidebar"
            aria-controls="rm-sidebar"
            title="Tutup sidebar (Ctrl+\)"
          >
            {SidebarIcon}
          </button>
          <button
            type="button"
            className="ghost icon-btn"
            onClick={() => window.location.assign(`/papan/${crypto.randomUUID().slice(0, 8)}`)}
            aria-label="Papan baru"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M7 2.5 V11.5" />
              <path d="M2.5 7 H11.5" />
            </svg>
          </button>
        </div>
        <nav
          aria-label="Papan"
          style={{ display: 'flex', flexDirection: 'column', gap: 1, minHeight: 0, overflowY: 'auto', maxHeight: '38vh' }}
        >
          <span style={{ padding: '0 8px', height: 26, display: 'flex', alignItems: 'center', fontSize: 12 }} className="muted">
            Papan
          </span>
          {[{ id: boardId, title: state.title, running: live, updatedAt: 0 }, ...(boardsQ.data ?? []).filter((b) => b.id !== boardId)].map(
            (b) => {
              const current = b.id === boardId
              return (
                <a
                  key={b.id}
                  className="row"
                  href={`/papan/${b.id}`}
                  aria-current={current ? 'page' : undefined}
                  style={current ? { background: '#fff', color: 'var(--ink)', boxShadow: 'var(--shadow-surface)' } : undefined}
                >
                  {b.running ? (
                    <Spinner size={12} />
                  ) : (
                    <span style={{ width: 12, display: 'flex', justifyContent: 'center' }}>
                      <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--ink-4)' }} />
                    </span>
                  )}
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {b.title}
                  </span>
                  {b.updatedAt > 0 && (
                    <span className="num muted" style={{ fontSize: 11.5, flexShrink: 0 }}>
                      {ago(b.updatedAt)}
                    </span>
                  )}
                </a>
              )
            },
          )}
        </nav>

        <section aria-label="Watchlist" style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <span style={{ padding: '0 8px', height: 26, display: 'flex', alignItems: 'center', fontSize: 12 }} className="muted">
            Watchlist
          </span>
          {tickers.map((t) => (
            <div key={t} className="row watch-row">
              <button type="button" className="watch-main" title={`Due diligence $${t}`} onClick={() => usePlaybook(PLAYBOOKS[1], t)}>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink)' }}>
                  ${t}
                </span>
                <span className="muted" style={{ fontSize: 12 }}>
                  Tanya
                </span>
              </button>
              <button
                type="button"
                className="ghost icon-btn watch-x"
                aria-label={`Hapus $${t} dari watchlist`}
                onClick={() => watchlist.remove(t)}
              >
                <svg
                  width="9"
                  height="9"
                  viewBox="0 0 10 10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M2 2 L8 8" />
                  <path d="M8 2 L2 8" />
                </svg>
              </button>
            </div>
          ))}
          <WatchAdd />
        </section>
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <SettingsList
            boardId={boardId}
            brain={brain}
            fixture={status.data?.sectors === 'fixture'}
            credits={state.credits}
            keyInfo={status.data?.sectorsKey}
            onKeySaved={() => input.current?.focus()}
          />
          <span className="muted" style={{ padding: '0 4px', fontSize: 11.5, lineHeight: '16px' }}>
            {status.data?.sectors === 'fixture' ? 'Data ilustrasi · ' : ''}Bukan rekomendasi investasi
          </span>
        </div>
        <SidebarEdge width={sidebar.width} />
      </aside>

      <div className="main">
        <header className="topbar">
          {!sidebar.open && (
            <button
              type="button"
              className="ghost icon-btn"
              style={{ marginLeft: -6 }}
              onClick={() => setSide({ open: true })}
              aria-label="Buka sidebar"
              aria-controls="rm-sidebar"
              aria-expanded={false}
              title="Buka sidebar (Ctrl+\)"
            >
              {SidebarIcon}
            </button>
          )}
          <BoardTitle title={state.title} rename={store.rename} />
          {agents.length > 0 && (
            <button
              type="button"
              className="ghost"
              aria-expanded={activityOpen}
              aria-controls="rumino-activity"
              onClick={() => toggleActivity()}
              title="Aktivitas (I)"
              style={{ gap: 8, paddingLeft: 6 }}
            >
              <span style={{ display: 'flex' }}>
                {agents.slice(-5).map((a, i) => (
                  <span
                    key={a.id}
                    className="rm-tag-in"
                    style={
                      {
                        position: 'relative',
                        marginLeft: i ? 3 : 0,
                        '--d': `${waveDelay(i, Math.min(agents.length, 5), 160)}ms`,
                      } as React.CSSProperties
                    }
                  >
                    <span style={{ opacity: a.status === 'queued' ? 0.45 : 1, transition: 'opacity 200ms ease', display: 'inline-flex' }}>
                      <AgentTag agent={a} />
                    </span>
                    {(a.status === 'running' || a.status === 'waiting' || a.status === 'failed') && (
                      <span
                        className="rm-dot"
                        style={{
                          position: 'absolute',
                          right: -2,
                          bottom: -2,
                          width: 7,
                          height: 7,
                          borderRadius: '50%',
                          boxShadow: '0 0 0 1.5px var(--bg)',
                          background: a.status === 'waiting' ? 'var(--wait)' : a.status === 'failed' ? 'var(--down)' : 'var(--accent)',
                        }}
                      />
                    )}
                  </span>
                ))}
              </span>
              {live ? (
                <span className="num" style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {running > 0 ? `${running} berjalan` : waiting > 0 ? 'menunggu kamu' : 'menyusun'}
                  {queued > 0 ? ` · ${queued} antre` : ''} · maks {state.parallel} · {clock}
                  <Spinner />
                </span>
              ) : (
                <span
                  key={`done-${runStart}`}
                  className="num"
                  style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  {runStart && (
                    <span className="rm-icon-in" style={{ color: 'var(--up)' }}>
                      <Check />
                    </span>
                  )}
                  {runStart ? `Selesai · ${runAgents.length} agen · ${clock}` : `${agents.length} agen`}
                </span>
              )}
            </button>
          )}
          {waitingFrame && (
            <button type="button" className="btn rm-attn" style={{ color: '#A1490C' }} onClick={() => focusFrame(waitingFrame.id)}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--wait)' }} />
              <span className="num">{waiting > 1 ? `${waiting} menunggu kamu` : 'Menunggu kamu'}</span>
            </button>
          )}
          <span style={{ marginLeft: 'auto' }} />
          {!state.connected && (
            <span className="muted" style={{ fontSize: 12 }}>
              Menyambung…
            </span>
          )}
          {state.replay ? (
            <span className="num" style={{ fontSize: 12, color: 'var(--accent-ink)', fontWeight: 500 }}>
              Memutar ulang
            </span>
          ) : (
            <>
              <button
                type="button"
                className="ghost"
                onClick={() => void store.startReplay()}
                disabled={live || state.frames.size === 0}
                title="Putar ulang cara papan ini dibangun"
              >
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 14 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M2.5 7 A4.5 4.5 0 1 0 4 3.6" />
                  <path d="M2.5 1.8 V4.3 H5" />
                </svg>
                Putar ulang
              </button>
              <a className="ghost" href={`/laporan/${boardId}`} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 14 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M7 2 V9" />
                  <path d="M4 6 L7 9 L10 6" />
                  <path d="M2.5 11.5 H11.5" />
                </svg>
                Ekspor
              </a>
            </>
          )}
          {live && !state.replay && (
            <button type="button" className="ghost" onClick={() => store.stop()}>
              {Icon.stop}Hentikan <span className="kbd">Esc</span>
            </button>
          )}
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              const url = window.location.href
              navigator.clipboard
                .writeText(url)
                .then(() => toast('Tautan papan disalin', { description: 'Siapa pun yang membukanya melihat papan ini secara langsung.' }))
                .catch(() => toast('Tidak bisa menyalin otomatis', { description: url }))
            }}
          >
            Salin tautan
          </button>
        </header>

        <div className="canvas-wrap">
          <Suspense fallback={<div className="skel" style={{ position: 'absolute', inset: 0, borderRadius: 0 }} />}>
            <Canvas
              boardId={boardId}
              state={state}
              follow={follow}
              onUserCamera={() => setFollow(false)}
              onSelect={setSelected}
              onEditor={setEditor}
            />
          </Suspense>

          {(empty || leaving !== null) && (
            <div className="empty">
              <div className="empty-card" data-leaving={leaving !== null || undefined} inert={leaving !== null}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em' }}>Tanya apa saja tentang saham IDX</span>
                  <span className="muted" style={{ textWrap: 'pretty' }}>
                    Agen bekerja paralel dan menggambar jawabannya di papan: grafik, berita, kepemilikan, temuan. Setiap angka bisa
                    ditelusuri ke datanya.
                  </span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {SUGGESTIONS.map((s, i) => (
                    <button
                      key={s}
                      type="button"
                      className="suggest rm-suggest"
                      data-chosen={leaving === s || undefined}
                      style={{ '--d': `${120 + waveDelay(i, SUGGESTIONS.length, 180)}ms` } as React.CSSProperties}
                      onClick={() => send(s)}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="dock" role="toolbar" aria-label="Alat">
            {(
              [
                ['select', 'Pilih (V)', Icon.select],
                ['hand', 'Geser (H)', Icon.hand],
                ['note', 'Catatan (N)', Icon.note],
                ['arrow', 'Panah (A)', Icon.arrow],
              ] as const
            ).map(([t, label, icon]) => (
              <button
                key={t}
                type="button"
                className="ghost icon-btn"
                aria-label={label}
                title={label}
                aria-pressed={tool === t}
                onClick={() => pickTool(t)}
              >
                {icon}
              </button>
            ))}
            <span style={{ width: 1, height: 16, background: 'rgba(0,0,0,0.08)', margin: '0 3px' }} />
            <button
              type="button"
              className="ghost"
              title="Rapikan: susun ulang frame per pertanyaan"
              disabled={state.frames.size === 0 || Boolean(state.replay)}
              onClick={() => {
                void store.tidy().then(() => {
                  window.setTimeout(
                    () => editor.current && void import('./Canvas').then((m) => editor.current && m.fitAll(editor.current)),
                    460,
                  )
                })
              }}
            >
              Rapikan
            </button>
            <button
              type="button"
              className="ghost"
              title="Tampilkan semua frame sekali (Shift+1)"
              onClick={() => {
                if (editor.current) void import('./Canvas').then((m) => editor.current && m.fitAll(editor.current))
              }}
            >
              Tampilkan semua
            </button>
            <button
              type="button"
              className="ghost"
              aria-pressed={follow}
              title={
                follow
                  ? 'Kamera mengikuti frame baru. Klik untuk berhenti (atau geser/zoom sendiri)'
                  : 'Kamera menyesuaikan setiap ada frame baru'
              }
              onClick={() => {
                const next = !follow
                setFollow(next)
                if (next && editor.current) void import('./Canvas').then((m) => editor.current && m.fitAll(editor.current))
              }}
            >
              {follow ? 'Mengikuti agen' : 'Ikuti agen'}
            </button>
          </div>

          {state.replay && (
            <fieldset className="prompt replay-bar" aria-label="Putar ulang">
              <button
                type="button"
                className="btn-primary icon-btn"
                style={{ width: 30 }}
                onClick={store.togglePlay}
                aria-label={state.replay.playing ? 'Jeda' : 'Putar'}
              >
                {state.replay.playing ? (
                  <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
                    <rect x="2" y="1.5" width="3" height="9" rx="1" fill="currentColor" />
                    <rect x="7" y="1.5" width="3" height="9" rx="1" fill="currentColor" />
                  </svg>
                ) : (
                  <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M3 1.8 L10 6 L3 10.2 Z" fill="currentColor" />
                  </svg>
                )}
              </button>
              <label htmlFor="rumino-scrub" className="sr-only">
                Posisi putar ulang
              </label>
              <input
                id="rumino-scrub"
                type="range"
                min={0}
                max={state.replay.total}
                value={state.replay.index}
                onChange={(e) => store.seek(Number(e.target.value))}
                className="rm-range"
                style={{ '--p': `${(state.replay.index / Math.max(1, state.replay.total)) * 100}%` } as React.CSSProperties}
              />
              <span className="num muted" style={{ fontSize: 12, minWidth: 64, textAlign: 'right' }}>
                {state.replay.index}/{state.replay.total}
              </span>
              <Picker
                label="Kecepatan putar ulang"
                value={state.replay.speed}
                onChange={(n) => store.setSpeed(n)}
                options={[1, 2, 4].map((n) => ({ value: n, label: `${n}×` }))}
              />
              <button type="button" className="btn" onClick={store.stopReplay}>
                Kembali ke langsung
              </button>
            </fieldset>
          )}
          <form
            className="prompt"
            hidden={Boolean(state.replay)}
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
          >
            {pbQuery !== null && (
              <div className="pb-menu" aria-label="Playbook">
                <span className="muted" style={{ fontSize: 11.5, padding: '4px 10px 6px' }}>
                  Playbook · untuk ${tickers[0] ?? 'KRYA'}
                </span>
                {pbMatches.length === 0 && (
                  <span className="muted" style={{ padding: '6px 10px', fontSize: 12.5 }}>
                    Tidak ada playbook yang cocok
                  </span>
                )}
                {pbMatches.map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-current={i === pbIndex ? 'true' : undefined}
                    className="pb-item"
                    onMouseEnter={() => setPbIndex(i)}
                    onClick={() => usePlaybook(p)}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className="pb-icon">
                        <PlaybookIcon id={p.id} />
                      </span>
                      <span style={{ fontWeight: 500 }}>{p.name}</span>
                    </span>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {p.hint}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {tkOpen && tk && (
              <div className="pb-menu tk-menu">
                <TickerOptions
                  id="rumino-tk"
                  items={tkMatches}
                  active={tkActive}
                  query={tk.query}
                  onPick={pickTicker}
                  onActive={setTkIndex}
                  head={<span className="tk-head">{tk.query ? 'Emiten' : 'Emiten terbesar · ketik kode atau nama'}</span>}
                />
              </div>
            )}
            {launches.map((l) => (
              <span key={l.id} className="rm-launch" aria-hidden="true">
                {l.text}
              </span>
            ))}
            {hasContext && (
              <div style={{ display: 'flex', gap: 6, padding: '6px 6px 0 8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="muted" style={{ fontSize: 11.5 }}>
                  Konteks
                </span>
                {selectedFrames.map((f) => {
                  const agent = state.agents.find((a) => a.id === f.agentId)
                  return (
                    <span key={f.id} className="ctx-chip">
                      {agent && <AgentTag agent={agent} />}
                      <span style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.title}</span>
                      <button type="button" aria-label={`Lepas ${f.title} dari konteks`} onClick={() => deselect(f.id)}>
                        <svg
                          width="8"
                          height="8"
                          viewBox="0 0 8 8"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <path d="M1.5 1.5 L6.5 6.5" />
                          <path d="M6.5 1.5 L1.5 6.5" />
                        </svg>
                      </button>
                    </span>
                  )
                })}
                {selected.notes.map((n, i) => (
                  <span key={`note-${i}`} className="ctx-chip" style={{ background: '#FFF6D6', color: '#6E5208' }}>
                    <span style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Catatan: {n}</span>
                  </span>
                ))}
              </div>
            )}
            <label htmlFor="rumino-ask" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
              Tanya di papan
            </label>
            <div className="prompt-field">
              {/* under the field: the same text, with $TICKER mentions marked; the field's own text stays on top */}
              <div ref={mirror} className="prompt-mirror" aria-hidden="true">
                {markTickers(text, knownTickers)}
              </div>
              <textarea
                id="rumino-ask"
                ref={input}
                rows={1}
                value={text}
                // a multi-line field that also drives the "$" ticker list
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={tkOpen}
                aria-controls={tkOpen ? 'rumino-tk' : undefined}
                aria-activedescendant={tkOpen && tkMatches[tkActive] ? `rumino-tk-${tkMatches[tkActive].symbol}` : undefined}
                onScroll={(e) => {
                  if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop
                }}
                onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
                placeholder={
                  selectedFrames.length > 1
                    ? `Tanya tentang ${selectedFrames.length} frame yang dipilih…`
                    : hasContext
                      ? 'Tanya tentang yang dipilih…'
                      : 'Tanya, mis. "$KRYA ARB 4 hari, ada apa?" atau ketik / untuk playbook'
                }
                onChange={(e) => {
                  setText(e.target.value)
                  setCaret(e.target.selectionStart)
                  setPbIndex(0)
                  setTkIndex(0)
                  // a new "$" (or a deleted one) brings the menu back
                  const at = tickerQueryAt(e.target.value, e.target.selectionStart)
                  if (!at || at.start !== tkClosed) setTkClosed(null)
                }}
                onKeyDown={(e) => {
                  if (tkOpen && tk) {
                    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && tkMatches.length) {
                      e.preventDefault()
                      setTkIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : tkMatches.length - 1)) % tkMatches.length)
                      return
                    }
                    if ((e.key === 'Enter' || e.key === 'Tab') && tkMatches.length) {
                      e.preventDefault()
                      pickTicker(tkMatches[tkActive])
                      return
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      e.stopPropagation()
                      setTkClosed(tk.start)
                      return
                    }
                  }
                  if (pbQuery !== null && pbMatches.length) {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault()
                      setPbIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : pbMatches.length - 1)) % pbMatches.length)
                      return
                    }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault()
                      usePlaybook(pbMatches[Math.min(pbIndex, pbMatches.length - 1)])
                      return
                    }
                  }
                  if (e.key === 'Escape' && pbQuery !== null) {
                    e.preventDefault()
                    setText('')
                    return
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span className="ghost" style={{ cursor: 'default' }}>
                {Icon.spark}
                {brain?.label ?? 'Agen'}
              </span>
              <Picker<'auto' | number>
                label="Agen paralel"
                title="Berapa agen boleh bekerja bersamaan. Bisa juga ditulis di pertanyaan, mis. “pakai 6 agen”."
                value={parallel}
                onChange={pickParallel}
                options={[{ value: 'auto', label: 'Otomatis' }, ...[1, 2, 4, 6, 8].map((n) => ({ value: n, label: `${n} agen` }))]}
                icon={
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 14 14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M2 3.5 H12" />
                    <path d="M2 7 H12" />
                    <path d="M2 10.5 H12" />
                  </svg>
                }
              />
              <span className="muted" style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, marginLeft: 4 }}>
                <span className="kbd">/</span>fokus
              </span>
              <button
                type="submit"
                className="send-btn"
                aria-label="Kirim"
                title="Kirim (Enter)"
                disabled={!text.trim()}
              >
                <span className="send-arrow">{Icon.send}</span>
              </button>
            </div>
          </form>

          <aside
            id="rumino-activity"
            className="activity"
            data-open={activityOpen}
            data-instant={instant}
            aria-label="Aktivitas"
            aria-hidden={!activityOpen}
            inert={!activityOpen}
          >
            <div
              style={{
                height: 44,
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '0 8px 0 16px',
                borderBottom: '1px solid var(--hair)',
              }}
            >
              <span style={{ fontWeight: 500 }}>Aktivitas</span>
              <span className="kbd" style={{ marginLeft: 'auto' }}>
                I
              </span>
              <button type="button" className="ghost icon-btn" aria-label="Tutup aktivitas" onClick={() => toggleActivity(false, false)}>
                <svg
                  width="10"
                  height="10"
                  viewBox="0 0 10 10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M2 2 L8 8" />
                  <path d="M8 2 L2 8" />
                </svg>
              </button>
            </div>
            <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 4, borderBottom: '1px solid var(--hair)' }}>
              <span className="muted" style={{ fontSize: 12, marginBottom: 6 }}>
                Agen di papan ini
              </span>
              {agents.length === 0 && <span className="muted">Belum ada agen.</span>}
              {agents.map((a) => (
                <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 28 }}>
                  <AgentTag agent={a} />
                  <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                    <span>
                      {a.name}
                      {a.via === 'mcp' && (
                        <span className="muted" style={{ fontSize: 11.5 }}>
                          {' '}
                          · via MCP
                        </span>
                      )}
                    </span>
                    {(a.status === 'running' || a.status === 'failed') && (
                      <span
                        className="muted"
                        style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      >
                        {a.step}
                      </span>
                    )}
                  </span>
                  <StatusText agent={a} />
                </div>
              ))}
            </div>
            <div style={{ padding: '14px 16px', overflowY: 'auto', flex: 1, minHeight: 0 }}>
              <span className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 10 }}>
                Linimasa
              </span>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '40px 18px 1fr',
                  columnGap: 8,
                  rowGap: 12,
                  alignItems: 'start',
                  fontSize: 12.5,
                  lineHeight: '17px',
                }}
              >
                {state.timeline.slice(-60).map((t) => {
                  const a = state.agents.find((x) => x.id === t.agentId)
                  return (
                    <div key={t.id} style={{ display: 'contents' }}>
                      <span className="mono muted" style={{ fontSize: 11, paddingTop: 1 }}>
                        {time(t.at)}
                      </span>
                      {a ? <AgentTag agent={a} /> : <span />}
                      <span style={{ textWrap: 'pretty' }}>{t.text}</span>
                    </div>
                  )
                })}
              </div>
            </div>
            {state.memory.length > 0 && (
              <div style={{ padding: '12px 16px', borderTop: '1px solid var(--hair)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="muted" style={{ fontSize: 12 }}>
                  Memori papan
                </span>
                {state.memory.map((m) => (
                  <span key={m} style={{ fontSize: 12 }}>
                    {m}
                  </span>
                ))}
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}
