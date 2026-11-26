import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Popover } from 'radix-ui'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { BrainStatus } from '#/harness/orchestrator'
import { price } from '#/lib/format'
import { Spinner } from './ui'

// The sidebar's settings: one quiet list of rows (agent, data, permissions, MCP), each showing its
// state at a glance and opening a popover beside the sidebar for the details and the controls.
// Radix Popover handles focus, Escape, outside clicks and staying on screen.

export type KeyInfo = { origin: 'web' | 'env' | 'none'; masked: string | null }
type PermissionMode = 'allow' | 'ask' | 'deny'
type CapInfo = { id: string; label: string; hint: string; modes: PermissionMode[] }
type SettingsData = { permissions: Record<string, PermissionMode>; capabilities: CapInfo[] }

const MODE_LABEL: Record<PermissionMode, string> = { allow: 'Izinkan', ask: 'Tanya', deny: 'Tolak' }

const svg = (d: ReactNode) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {d}
  </svg>
)
const ICON = {
  agent: svg(<path d="M8 1.8 L9.5 6.5 L14.2 8 L9.5 9.5 L8 14.2 L6.5 9.5 L1.8 8 L6.5 6.5 Z" />),
  data: svg(
    <>
      <ellipse cx="8" cy="3.8" rx="5" ry="2" />
      <path d="M3 3.8 V12.2 C3 13.3 5.2 14.2 8 14.2 C10.8 14.2 13 13.3 13 12.2 V3.8" />
      <path d="M3 8 C3 9.1 5.2 10 8 10 C10.8 10 13 9.1 13 8" />
    </>,
  ),
  shield: svg(<path d="M8 1.8 L13 3.6 V7.6 C13 10.6 10.9 13 8 14.2 C5.1 13 3 10.6 3 7.6 V3.6 Z" />),
  plug: svg(
    <>
      <path d="M6 1.8 V4.5 M10 1.8 V4.5" />
      <path d="M4 4.5 H12 V7.5 A4 4 0 0 1 4 7.5 Z" />
      <path d="M8 11.5 V14.2" />
    </>,
  ),
  copy: svg(
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 3.2 V3 A1.2 1.2 0 0 0 9.3 1.8 H3 A1.2 1.2 0 0 0 1.8 3 V9.3 A1.2 1.2 0 0 0 3 10.5 H3.2" />
    </>,
  ),
  tick: svg(<path d="M3 8.5 L6.5 12 L13 4.5" />),
  chevron: (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M3.5 2 L6.5 5 L3.5 8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
}

/** One row: icon, name, its state on the right; opens its popover beside the sidebar. */
function Row({
  icon,
  label,
  value,
  title,
  description,
  width = 300,
  children,
}: {
  icon: ReactNode
  label: string
  value: ReactNode
  title: string
  description?: ReactNode
  width?: number
  children: ReactNode
}) {
  return (
    <Popover.Root>
      <Popover.Trigger className="set-row">
        <span className="set-icon">{icon}</span>
        <span className="set-label">{label}</span>
        <span className="set-value">{value}</span>
        <span className="set-chevron">{ICON.chevron}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="set-pop"
          side="right"
          align="end"
          sideOffset={12}
          collisionPadding={12}
          style={{ width }}
        >
          <div className="set-pop-head">
            <span className="set-pop-title">{title}</span>
            {description && <span className="set-pop-desc">{description}</span>}
          </div>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Copy with the tick shown on the click, not after the clipboard answers; reverts if it refuses. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <button
      type="button"
      className="btn set-copy"
      aria-label={label}
      onClick={() => {
        setState('done')
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setState('idle'), 1500)
        void navigator.clipboard?.writeText(text).catch(() => setState('failed'))
      }}
    >
      {state === 'done' ? ICON.tick : ICON.copy}
      {state === 'done' ? 'Tersalin' : state === 'failed' ? 'Gagal menyalin' : 'Salin'}
    </button>
  )
}

function McpBody({ boardId }: { boardId: string }) {
  const cmd = `claude mcp add -t http rumino ${typeof window === 'undefined' ? '' : window.location.origin}/mcp`
  return (
    <div className="set-stack">
      <code className="set-code">{cmd}</code>
      <div className="set-actions">
        <span className="set-meta">
          Papan <span className="mono">{boardId}</span>
        </span>
        <CopyButton text={cmd} label="Salin perintah untuk menyambungkan agen" />
      </div>
    </div>
  )
}

function PermissionsBody({ settings, set }: { settings?: SettingsData; set: (id: string, m: PermissionMode) => void }) {
  if (!settings) return <span className="set-meta">Memuat…</span>
  return (
    <div className="set-stack">
      {settings.capabilities.map((c) => (
        <fieldset key={c.id} className="set-field">
          <legend>{c.label}</legend>
          <span className="set-meta">{c.hint}</span>
          <div className="rm-seg">
            {c.modes.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={settings.permissions[c.id] === m}
                data-mode={m}
                onClick={() => set(c.id, m)}
              >
                {MODE_LABEL[m]}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <span className="set-meta set-foot">"Tanya" memunculkan kartu izin di papan. Tanpa jawaban lima menit, dianggap ditolak.</span>
    </div>
  )
}

/** Set, replace or remove the Sectors API key. Saved on the server, checked against Sectors first. */
function KeyForm({ info, onDone }: { info?: KeyInfo; onDone: () => void }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  // the user just asked for the field, so it gets focus
  useEffect(() => {
    if (open) field.current?.focus()
  }, [open])

  const save = async (sectorsApiKey: string | null) => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sectorsApiKey }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Gagal menyimpan')
      await qc.invalidateQueries({ queryKey: ['status'] })
      toast(sectorsApiKey ? 'Kunci Sectors tersimpan · data langsung aktif' : 'Kunci Sectors dihapus')
      setValue('')
      setOpen(false)
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!open)
    return (
      <div className="set-key">
        <div className="set-key-text">
          <span className="set-key-label">Kunci API</span>
          <span className="set-meta">
            {info?.masked ? (
              <>
                <span className="mono">{info.masked}</span>
                {info.origin === 'env' ? ' · dari env' : ''}
              </>
            ) : (
              'Belum ada kunci'
            )}
          </span>
        </div>
        <button type="button" className="btn" onClick={() => setOpen(true)}>
          {info?.masked ? 'Ganti' : 'Atur kunci'}
        </button>
      </div>
    )

  return (
    <form
      className="set-stack"
      style={{ gap: 8 }}
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) void save(value.trim())
      }}
    >
      <label htmlFor="sectors-key" className="set-key-label">
        Kunci API Sectors (paket Insider)
      </label>
      <input
        id="sectors-key"
        type="password"
        autoComplete="off"
        spellCheck={false}
        ref={field}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Tempel kunci di sini"
        className="set-input mono"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'sectors-key-error' : undefined}
      />
      {error && (
        <span id="sectors-key-error" role="alert" className="set-error">
          {error}
        </span>
      )}
      {info?.origin === 'env' && <span className="set-meta">Kunci yang disimpan di sini dipakai, bukan SECTORS_API_KEY.</span>}
      <div className="set-actions">
        {info?.origin === 'web' && (
          <button type="button" className="ghost set-danger" disabled={busy} onClick={() => void save(null)}>
            Hapus kunci
          </button>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn" disabled={busy} onClick={() => (setOpen(false), setError(null), setValue(''))}>
          Batal
        </button>
        <button type="submit" className="btn-primary" disabled={busy || !value.trim()}>
          {busy && <Spinner />}
          {busy ? 'Memeriksa…' : 'Simpan'}
        </button>
      </div>
    </form>
  )
}

export function SettingsList({
  boardId,
  brain,
  fixture,
  credits,
  keyInfo,
  onKeySaved,
}: {
  boardId: string
  brain?: BrainStatus
  fixture: boolean
  credits: { used: number; limit: number }
  keyInfo?: KeyInfo
  onKeySaved: () => void
}) {
  const qc = useQueryClient()
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: async () => (await (await fetch('/api/settings')).json()) as SettingsData,
  })
  const perms = settings.data?.permissions ?? {}
  const restricted = (settings.data?.capabilities ?? []).filter((c) => perms[c.id] && perms[c.id] !== 'allow').length

  const setPermission = async (id: string, mode: PermissionMode) => {
    // optimistic: the control answers at once, the server confirms
    qc.setQueryData<SettingsData>(['settings'], (d) => (d ? { ...d, permissions: { ...d.permissions, [id]: mode } } : d))
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ permissions: { [id]: mode } }),
      })
      const data = (await res.json()) as SettingsData & { error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Gagal menyimpan')
      qc.setQueryData(['settings'], data)
    } catch (e) {
      toast('Izin tidak tersimpan', { description: e instanceof Error ? e.message : String(e) })
      void qc.invalidateQueries({ queryKey: ['settings'] })
    }
  }

  const share = Math.min(100, (credits.used / Math.max(1, credits.limit)) * 100)

  return (
    <div className="set-list">
      <Row
        icon={ICON.agent}
        label={brain?.label ?? 'Agen'}
        value={
          brain ? (
            <span className="set-status" data-ready={brain.ready || undefined} title={brain.ready ? 'Terhubung' : 'Belum siap'}>
              <span className="sr-only">{brain.ready ? 'Terhubung' : 'Belum siap'}</span>
            </span>
          ) : (
            '…'
          )
        }
        title={brain?.label ?? 'Agen'}
        description="Otak yang menjalankan agen di papan."
      >
        <div className="set-stack">
          <div className="set-kv">
            <span>Status</span>
            <span className="set-status" data-ready={brain?.ready || undefined}>
              {brain?.ready ? 'Terhubung' : 'Belum siap'}
            </span>
          </div>
          <span className="set-meta">{brain?.detail}</span>
        </div>
      </Row>

      <Row
        icon={ICON.data}
        label="Data Sectors"
        value={<span className="num">{fixture ? 'Fiktif' : `${price(credits.used)} / ${price(credits.limit)}`}</span>}
        title="Data Sectors"
        description={fixture ? 'Tanpa kunci API, papan memakai data contoh.' : 'Data pasar IDX dari Sectors.'}
      >
        <div className="set-stack">
          {!fixture && (
            <div className="set-figure">
              <span className="set-figure-num num">
                {price(credits.used)}
                <span className="set-figure-of"> / {price(credits.limit)}</span>
              </span>
              <span className="set-meta">Kredit terpakai</span>
              {/* the figure above says the numbers; the bar only shows them */}
              <div className="set-meter" aria-hidden="true">
                <span style={{ width: `${share}%` }} />
              </div>
            </div>
          )}
          <div className="set-divider" />
          <KeyForm info={keyInfo} onDone={onKeySaved} />
        </div>
      </Row>

      <Row
        icon={ICON.shield}
        label="Izin agen"
        value={settings.data ? (restricted ? `${restricted} dibatasi` : 'Semua') : '…'}
        title="Izin agen"
        description="Yang boleh dilakukan agen tanpa bertanya dulu."
        width={316}
      >
        <PermissionsBody settings={settings.data} set={(id, m) => void setPermission(id, m)} />
      </Row>

      <Row
        icon={ICON.plug}
        label="Sambungkan agen"
        value={null}
        title="Sambungkan agen lain"
        description="Claude Code, Codex atau Cursor bisa bekerja di papan ini. Jalankan di terminal:"
        width={340}
      >
        <McpBody boardId={boardId} />
      </Row>
    </div>
  )
}
