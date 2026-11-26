import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import type { Agent } from '#/harness/board'

/**
 * A small choice menu in our style, in place of a native select: a ghost trigger, a white overlay
 * with a crisp ring, the chosen option in strong ink (no tick). Keyboard: arrows, Home/End, Enter,
 * Escape; a click outside closes it. Opens upward by default (it lives in bottom bars).
 */
export function Picker<T extends string | number>({
  value,
  options,
  onChange,
  label,
  icon,
  title,
  placement = 'up',
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  /** for screen readers: what this picks */
  label: string
  icon?: ReactNode
  title?: string
  placement?: 'up' | 'down'
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const chosen = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    list.current?.querySelectorAll<HTMLElement>('[role="option"]')[active]?.focus()
  }, [open, active])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (root.current && e.target instanceof Node && !root.current.contains(e.target)) setOpen(false)
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [open])

  const show = () => {
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    )
    setOpen(true)
  }
  const pick = (v: T) => {
    onChange(v)
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <div ref={root} className="picker">
      <button
        ref={trigger}
        type="button"
        className="parallel"
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${label}: ${chosen?.label ?? ''}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            show()
          }
        }}
      >
        {icon}
        <span>{chosen?.label}</span>
        <svg
          className="picker-chevron"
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
      </button>
      {open && (
        <div
          ref={list}
          id={id}
          // a custom listbox on purpose: a native select's menu cannot be styled
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
          role="listbox"
          aria-label={label}
          className="picker-menu"
          data-placement={placement}
          tabIndex={-1}
          onKeyDown={(e) => {
            const last = options.length - 1
            if (e.key === 'ArrowDown') setActive((i) => (i >= last ? 0 : i + 1))
            else if (e.key === 'ArrowUp') setActive((i) => (i <= 0 ? last : i - 1))
            else if (e.key === 'Home') setActive(0)
            else if (e.key === 'End') setActive(last)
            else if (e.key === 'Escape' || e.key === 'Tab') {
              setOpen(false)
              if (e.key === 'Escape') trigger.current?.focus()
              return
            } else return
            e.preventDefault()
          }}
        >
          {options.map((o, i) => (
            <div
              key={String(o.value)}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
              role="option"
              aria-selected={o.value === value}
              tabIndex={i === active ? 0 : -1}
              className="picker-option"
              onPointerMove={() => i !== active && setActive(i)}
              onClick={() => pick(o.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                pick(o.value)
              }}
            >
              {o.label}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Agent identity colours: the dataviz reference categorical palette, validated against the
// canvas (#F4F4F3). Light hues sit below 3:1, so a colour never appears without its name/code.
const AGENT_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
// text inside a coloured fill: white or near-black by the fill's luminance
const ON_COLOR = ['#fff', '#111113', '#111113', '#111113', '#111113', '#fff', '#fff', '#fff']

export interface AgentLook {
  color: string
  tint: string
  ring: string
  onColor: string
}

export function agentLook(agent: Pick<Agent, 'color' | 'code'>): AgentLook {
  const i = (agent.code === 'PR' ? 0 : agent.color) % AGENT_COLORS.length
  const color = agent.code === 'PR' ? '#45464D' : AGENT_COLORS[i]
  return {
    color,
    tint: `color-mix(in oklab, ${color} 15%, white)`,
    ring: `color-mix(in oklab, ${color} 45%, transparent)`,
    onColor: agent.code === 'PR' ? '#fff' : ON_COLOR[i],
  }
}

export function AgentTag({ agent }: { agent: Pick<Agent, 'code' | 'name' | 'color'> }) {
  const look = agentLook(agent)
  return (
    <span
      className="tag"
      style={{ background: look.tint, color: 'var(--ink)', boxShadow: `inset 0 0 0 1px ${look.ring}` }}
      title={agent.name}
    >
      {agent.code}
    </span>
  )
}

export function Spinner({ size = 11 }: { size?: number }) {
  return (
    <svg className="spin" width={size} height={size} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="4.5" stroke="rgba(0,0,0,0.12)" strokeWidth="1.5" />
      <path d="M6 1.5 A4.5 4.5 0 0 1 10.5 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

export function Check() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 6.2 L5 8.5 L9.5 3.5" />
    </svg>
  )
}

const LABEL: Record<Agent['status'], string> = {
  queued: 'Menunggu giliran',
  running: 'Berjalan',
  waiting: 'Menunggu kamu',
  done: 'Selesai',
  failed: 'Gagal',
  stopped: 'Dihentikan',
}

export function StatusText({ agent }: { agent: Agent }) {
  const s = agent.status
  const color = s === 'waiting' ? '#A1490C' : s === 'failed' ? 'var(--down)' : 'var(--ink-3)'
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color, fontWeight: s === 'waiting' ? 500 : 400 }}>
      {s === 'running' && <Spinner />}
      {s === 'done' && <Check />}
      {s === 'waiting' && <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--wait)' }} />}
      {LABEL[s]}
    </span>
  )
}

export const Icon = {
  select: (
    <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M2.5 1.5 L2.5 11.5 L5.3 8.9 L7.4 12.8 L8.9 12 L6.9 8.2 L10.6 8.2 Z" fill="currentColor" />
    </svg>
  ),
  hand: (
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
      <path d="M5 8 V3.5 a1 1 0 0 1 2 0 V7 M7 6.5 V2.5 a1 1 0 0 1 2 0 V7 M9 6.5 V3.5 a1 1 0 0 1 2 0 V8 M11 7 a1 1 0 0 1 2 0 V10 a4.5 4.5 0 0 1 -8.4 2.2 L3.2 9.6 a1 1 0 0 1 1.7 -1.1 L5 8.7" />
    </svg>
  ),
  note: (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 2.5 H13 V10 L9.5 13.5 H3 Z" />
      <path d="M9.5 13.5 V10 H13" />
    </svg>
  ),
  arrow: (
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
      <path d="M3 13 L13 3" />
      <path d="M7 3 H13 V9" />
    </svg>
  ),
  send: (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 13 V3" />
      <path d="M3.5 7.5 L8 3 L12.5 7.5" />
    </svg>
  ),
  stop: (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor" />
    </svg>
  ),
  spark: (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M6 0.8 L7 4.6 L11 6 L7 7.4 L6 11.2 L5 7.4 L1 6 L5 4.6 Z" fill="#C46A45" />
    </svg>
  ),
  // a small tile with thickness: a dark face over its own darker edge, a lit rim along the top,
  // and the mark standing off the face with its shadow under it. Same artwork as public/favicon.svg.
  logo: (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="rm-logo-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2b2b31" />
          <stop offset="1" stopColor="#111113" />
        </linearGradient>
        <linearGradient id="rm-logo-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="rm-logo-dot" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#6fb2ff" />
          <stop offset="1" stopColor="#006bcd" />
        </radialGradient>
      </defs>
      <rect x="1" y="2.5" width="22" height="21" rx="6.5" fill="#000" />
      <rect x="1" y="0.5" width="22" height="21" rx="6.5" fill="url(#rm-logo-face)" />
      <rect x="1.5" y="1" width="21" height="20" rx="6" fill="none" stroke="url(#rm-logo-rim)" />
      <g fill="none" strokeLinecap="round" strokeWidth="2.4">
        <path d="M7.5 16.8 V10.6 C7.5 8.8 8.8 7.5 10.6 7.5 H13.4" stroke="#000" strokeOpacity="0.55" transform="translate(0 1.1)" />
        <path d="M7.5 16.8 V10.6 C7.5 8.8 8.8 7.5 10.6 7.5 H13.4" stroke="#fff" />
      </g>
      <circle cx="16.3" cy="16.4" r="2.5" fill="#000" fillOpacity="0.55" />
      <circle cx="16.3" cy="15.3" r="2.5" fill="url(#rm-logo-dot)" />
    </svg>
  ),
}

/** One simple line icon per playbook (1.5px stroke, currentColor, 16px grid). */
export function PlaybookIcon({ id }: { id: string }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  switch (id) {
    case 'arb': // a price falling hard, with the down-arrow
      return (
        <svg {...common}>
          <path d="M2 4 L6 7.5 L8.5 5.5 L13.5 11" />
          <path d="M10.5 11 H13.5 V8" />
        </svg>
      )
    case 'dd': // a magnifier over a report
      return (
        <svg {...common}>
          <path d="M9 2.5 H3.5 V13.5 H8" />
          <path d="M5.5 5.5 H8" />
          <path d="M5.5 8 H7" />
          <circle cx="11" cy="10" r="2.5" />
          <path d="M12.8 11.8 L14.5 13.5" />
        </svg>
      )
    case 'dividen': // a stack of coins
      return (
        <svg {...common}>
          <ellipse cx="8" cy="4.5" rx="5" ry="2" />
          <path d="M3 4.5 V8 C3 9.1 5.2 10 8 10 C10.8 10 13 9.1 13 8 V4.5" />
          <path d="M3 8 V11.5 C3 12.6 5.2 13.5 8 13.5 C10.8 13.5 13 12.6 13 11.5 V8" />
        </svg>
      )
    case 'asing': // a globe with an arrow crossing it (foreign flow)
      return (
        <svg {...common}>
          <circle cx="7" cy="8" r="5" />
          <path d="M2 8 H12" />
          <path d="M7 3 C5.5 5 5.5 11 7 13" />
          <path d="M11 3.5 L14.5 3.5 L14.5 7" />
          <path d="M14.5 3.5 L10.5 7.5" />
        </svg>
      )
    case 'grup': // a holding with three members
      return (
        <svg {...common}>
          <rect x="5.75" y="1.75" width="4.5" height="3.5" rx="1" />
          <rect x="1.75" y="10.75" width="3.5" height="3.5" rx="1" />
          <rect x="6.25" y="10.75" width="3.5" height="3.5" rx="1" />
          <rect x="10.75" y="10.75" width="3.5" height="3.5" rx="1" />
          <path d="M8 5.25 V10.75 M3.5 10.75 V8 H12.5 V10.75" />
        </svg>
      )
    case 'laporan': // a quarterly bar chart
      return (
        <svg {...common}>
          <path d="M2.5 13.5 H13.5" />
          <path d="M4.5 13.5 V9" />
          <path d="M7 13.5 V6.5" />
          <path d="M9.5 13.5 V8" />
          <path d="M12 13.5 V4" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5" />
        </svg>
      )
  }
}
