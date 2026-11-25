import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from 'tldraw'
import type { BrainStatus } from '#/harness/orchestrator'
import { price } from '#/lib/format'
import { Toaster, toast } from 'sonner'
import { celebrate, waveDelay } from './fx'
import { useBoard } from './store'
import { AgentTag, Check, Icon, Spinner, StatusText } from './ui'

const Canvas = lazy(() => import('./Canvas').then((m) => ({ default: m.Canvas })))

const SUGGESTIONS = [
  '$KRYA ARB 4 hari berturut-turut, ada apa?',
  'Bandingkan 4 bank besar: valuasi dan arus asing 3 bulan',
  'Peta konglomerasi Grup Contoh dan kinerja sahamnya',
  'Saham dividen rutin 5 tahun dengan yield di atas 6%',
]

function McpCard({ boardId }: { boardId: string }) {
  const [copied, setCopied] = useState(false)
  const cmd = `claude mcp add -t http rumino ${typeof window === 'undefined' ? '' : window.location.origin}/mcp`
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: 10,
        borderRadius: 10,
        background: '#fff',
        boxShadow: 'var(--shadow-surface)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontWeight: 500 }}>Sambungkan agen</span>
        <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
          MCP
        </span>
      </div>
      <span className="muted" style={{ fontSize: 12, textWrap: 'pretty' }}>
        Claude Code, Codex atau Cursor bisa bekerja di papan <span className="mono">{boardId}</span>.
      </span>
      <button
        type="button"
        className="btn mono"
        style={{
          justifyContent: 'flex-start',
          fontSize: 11,
          height: 'auto',
          minHeight: 28,
          padding: '6px 8px',
          textAlign: 'left',
          whiteSpace: 'normal',
          wordBreak: 'break-all',
        }}
        onClick={() => {
          void navigator.clipboard
            ?.writeText(cmd)
            .then(() => setCopied(true))
            .catch(() => toast('Tidak bisa menyalin otomatis', { description: cmd }))
          window.setTimeout(() => setCopied(false), 1500)
        }}
        aria-label="Salin perintah untuk menyambungkan Claude Code"
      >
        {copied ? 'Disalin' : cmd}
      </button>
    </div>
  )
}

const time = (t: number) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

export function Shell({ boardId }: { boardId: string }) {
  const { state, store } = useBoard(boardId)
  const [selected, setSelected] = useState<string[]>([])
  const [text, setText] = useState('')
  const [tool, setTool] = useState<'select' | 'hand' | 'note' | 'arrow'>('select')
  const [follow, setFollow] = useState(true)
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
    queryFn: async () => (await (await fetch('/api/status')).json()) as { brain: BrainStatus; sectors: 'mcp' | 'fixture' },
    staleTime: 60_000,
  })

  const agents = useMemo(() => state.agents.toSorted((a, b) => a.startedAt - b.startedAt), [state.agents])
  // workers actually running now (the planner mostly waits on them, so it isn't counted)
  const running = agents.filter((a) => a.status === 'running' && a.code !== 'PR').length
  const waiting = agents.filter((a) => a.status === 'waiting').length
  const queued = agents.filter((a) => a.status === 'queued').length
  const waitingFrame = [...state.frames.values()].find((f) => f.question && !f.question.answer)
  const selectedTitles = selected.map((id) => state.frames.get(id)?.title).filter(Boolean) as string[]
  const empty = state.connected && state.frames.size === 0 && agents.length === 0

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
  const launchSeq = useRef(0)
  const send = (q = text) => {
    const question = q.trim()
    if (!question) return
    void store.ask(question, selectedTitles, undefined, parallel)
    const id = ++launchSeq.current
    setLaunches((l) => [...l, { id, text: question }])
    window.setTimeout(() => setLaunches((l) => l.filter((x) => x.id !== id)), 450)
    setText('')
    setFollow(true)
  }

  const pickTool = (t: typeof tool) => {
    setTool(t)
    editor.current?.setCurrentTool(t === 'note' ? 'note' : t)
  }

  // Keyboard: / focuses the prompt, Esc stops all agents (outside text fields), V/H/N/A pick tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inField = e.target instanceof HTMLElement && e.target.closest('textarea,input,[contenteditable="true"]') !== null
      if (e.key === '/' && !inField) {
        e.preventDefault()
        input.current?.focus()
      } else if (e.key === 'Escape' && !inField && activityOpen) {
        toggleActivity(false, true)
      } else if (e.key === 'Escape' && !inField && live) {
        void store.stop()
      } else if (!inField && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'i') {
        toggleActivity(!activityOpen, true)
      } else if (!inField && e.shiftKey && e.key === '!') {
        setFollow(true)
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
      <Toaster
        position="top-center"
        offset={56}
        toastOptions={{
          style: { fontFamily: 'var(--font)', fontSize: 13, borderRadius: 12, boxShadow: 'var(--shadow-float)', border: 0 },
        }}
      />
      <aside className="sidebar" aria-label="Navigasi">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 32, padding: '0 4px 0 6px' }}>
          {Icon.logo}
          <span style={{ fontWeight: 600, fontSize: 14, letterSpacing: '-0.01em' }}>Rumino</span>
          <button
            type="button"
            className="ghost icon-btn"
            style={{ marginLeft: 'auto' }}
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
        <nav style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <span style={{ padding: '0 8px', height: 26, display: 'flex', alignItems: 'center', fontSize: 12 }} className="muted">
            Papan ini
          </span>
          <a
            className="row"
            href={`/papan/${boardId}`}
            style={{ background: '#fff', color: 'var(--ink)', boxShadow: 'var(--shadow-surface)' }}
          >
            {live ? (
              <Spinner size={12} />
            ) : (
              <span style={{ width: 12, display: 'flex', justifyContent: 'center' }}>
                <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--ink-4)' }} />
              </span>
            )}
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{state.title}</span>
          </a>
        </nav>
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <McpCard boardId={boardId} />
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: 10,
              borderRadius: 10,
              background: '#fff',
              boxShadow: 'var(--shadow-surface)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {Icon.spark}
              <span style={{ fontWeight: 500 }}>{brain?.label ?? '…'}</span>
              {brain && (
                <span
                  style={{
                    marginLeft: 'auto',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 12,
                    color: brain.ready ? 'var(--up)' : 'var(--down)',
                  }}
                >
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor' }} />
                  {brain.ready ? 'Terhubung' : 'Belum siap'}
                </span>
              )}
            </div>
            <span className="muted" style={{ fontSize: 12 }}>
              {brain?.detail}
            </span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', fontSize: 12, color: 'var(--ink-2)' }}>
                <span>Kredit Sectors</span>
                <span className="num" style={{ marginLeft: 'auto', color: 'var(--ink)' }}>
                  {status.data?.sectors === 'fixture' ? 'data fiktif' : `${price(state.credits.used)} / ${price(state.credits.limit)}`}
                </span>
              </div>
              <div style={{ height: 4, borderRadius: 2, background: 'rgba(0,0,0,0.07)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.min(100, (state.credits.used / state.credits.limit) * 100)}%`,
                    height: 4,
                    background: 'var(--ink)',
                  }}
                />
              </div>
            </div>
          </div>
          <span className="muted" style={{ padding: '0 4px', fontSize: 11.5, lineHeight: '16px' }}>
            {status.data?.sectors === 'fixture' ? 'Data ilustrasi · ' : ''}Bukan rekomendasi investasi
          </span>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <h1 style={{ margin: 0, fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {state.title}
          </h1>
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
          {live && (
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

          {empty && (
            <div className="empty">
              <div className="empty-card">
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
              aria-pressed={follow}
              title="Tampilkan semua frame dan ikuti agen (Shift+1)"
              onClick={() => {
                setFollow(true)
                if (editor.current) void import('./Canvas').then((m) => editor.current && m.fitAll(editor.current))
              }}
            >
              {follow ? 'Mengikuti' : 'Tampilkan semua'}
            </button>
          </div>

          <form
            className="prompt"
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
          >
            {launches.map((l) => (
              <span key={l.id} className="rm-launch" aria-hidden="true">
                {l.text}
              </span>
            ))}
            {selectedTitles.length > 0 && (
              <div style={{ display: 'flex', gap: 6, padding: '6px 6px 0 8px', flexWrap: 'wrap' }}>
                {selectedTitles.map((t) => (
                  <span
                    key={t}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      height: 22,
                      padding: '0 7px',
                      borderRadius: 6,
                      background: 'var(--accent-tint)',
                      color: 'var(--accent-ink)',
                      fontSize: 12,
                    }}
                  >
                    {t}
                  </span>
                ))}
              </div>
            )}
            <label htmlFor="rumino-ask" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
              Tanya di papan
            </label>
            <textarea
              id="rumino-ask"
              ref={input}
              rows={1}
              value={text}
              placeholder={selectedTitles.length ? 'Tanya tentang yang dipilih…' : 'Tanya, mis. "$KRYA ARB 4 hari, ada apa?"'}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span className="ghost" style={{ cursor: 'default' }}>
                {Icon.spark}
                {brain?.label ?? 'Agen'}
              </span>
              <label
                className="parallel"
                title="Berapa agen boleh bekerja bersamaan. Bisa juga ditulis di pertanyaan, mis. “pakai 6 agen”."
              >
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
                <span className="sr-only">Agen paralel</span>
                <select
                  value={String(parallel)}
                  onChange={(e) => pickParallel(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}
                >
                  <option value="auto">Otomatis</option>
                  {[1, 2, 4, 6, 8].map((n) => (
                    <option key={n} value={n}>
                      {n} agen
                    </option>
                  ))}
                </select>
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
                  <path d="M2.5 4 L5 6.5 L7.5 4" />
                </svg>
              </label>
              <span className="muted" style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, marginLeft: 4 }}>
                <span className="kbd">/</span>fokus
              </span>
              <button
                type="submit"
                className="btn-primary icon-btn"
                aria-label="Kirim"
                style={{ marginLeft: 'auto', width: 30 }}
                disabled={!text.trim()}
              >
                {Icon.send}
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
