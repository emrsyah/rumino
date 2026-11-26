import type { CSSProperties } from 'react'
import type { Agent } from '#/harness/board'
import { agentLook } from './ui'

// What a frame shows while its agent is still working: a skeleton shaped like the block
// it will become (so nothing jumps when the real block lands), plus a live progress line.

const bar = (w: string, h = 8, extra?: CSSProperties) => (
  <span className="skel" style={{ display: 'block', height: h, width: w, ...extra }} />
)

// deterministic "chart" heights: a rising wave, not random noise
const CANDLES = Array.from({ length: 22 }, (_, i) => 18 + Math.round(40 * (i / 21) ** 1.6 + 8 * Math.sin(i * 1.3)))

export function Skeleton({ intent }: { intent?: string }) {
  switch (intent) {
    case 'candlestick':
      return (
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {bar('64px', 18)}
            {bar('92px', 10)}
          </div>
          <div style={{ position: 'relative', height: 200, display: 'flex', alignItems: 'flex-end', gap: 6, padding: '0 44px 22px 4px' }}>
            {[0, 1, 2, 3].map((g) => (
              <span key={g} style={{ position: 'absolute', left: 4, right: 44, top: 16 + g * 44, height: 1, background: '#F1F1F0' }} />
            ))}
            {CANDLES.map((h, i) => (
              <span
                key={i}
                className="skel"
                style={{ flex: 1, height: `${h}%`, marginBottom: 46, borderRadius: 2, animationDelay: `${i * 40}ms` } as CSSProperties}
              />
            ))}
            <span
              style={{ position: 'absolute', left: 4, right: 44, bottom: 22, height: 34, display: 'flex', alignItems: 'flex-end', gap: 6 }}
            >
              {CANDLES.map((h, i) => (
                <span key={i} className="skel" style={{ flex: 1, height: `${20 + ((h * 7) % 60)}%`, borderRadius: 2, opacity: 0.6 }} />
              ))}
            </span>
          </div>
        </div>
      )
    case 'news-list':
      return (
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {[78, 64, 70].map((w, i) => (
            <div key={i} style={{ display: 'flex', gap: 10 }}>
              <span className="skel" style={{ width: 16, height: 16, borderRadius: '50%', flexShrink: 0 }} />
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {bar(`${w}%`)}
                {bar('40%', 6)}
              </span>
            </div>
          ))}
        </div>
      )
    case 'ownership':
      return (
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {bar('100%', 38, { borderRadius: 8 })}
          {bar('30%', 10, { marginLeft: 14 })}
          {bar('100%', 38, { borderRadius: 8 })}
          {bar('100%', 6, { marginTop: 4 })}
        </div>
      )
    case 'bar-list':
      return (
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          {bar('38%', 7)}
          {[100, 58, 30].map((w, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '96px 1fr 36px', gap: 8, alignItems: 'center' }}>
              {bar('80%')}
              {bar(`${w}%`, 6)}
              {bar('100%')}
            </div>
          ))}
        </div>
      )
    case 'columns':
      return (
        <div aria-hidden="true" style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 120 }}>
          {[40, 62, 30, 75, 52, 88, 46, 70, 35, 58].map((h, i) => (
            <span key={i} className="skel" style={{ flex: 1, height: `${h}%`, borderRadius: 3 }} />
          ))}
        </div>
      )
    case 'table':
      return (
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {bar('100%', 7)}
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '26% 1fr 1fr 1fr', gap: 10 }}>
              {bar('70%')}
              {bar('80%')}
              {bar('60%')}
              {bar('75%')}
            </div>
          ))}
        </div>
      )
    case 'composition':
      return (
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {bar('100%', 10, { borderRadius: 5 })}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {bar('70%')}
            {bar('60%')}
            {bar('55%')}
            {bar('65%')}
          </div>
        </div>
      )
    case 'overlay':
      return (
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {bar('100%', 180, { borderRadius: 8 })}
          {bar('86%')}
          {bar('78%')}
          {bar('82%')}
        </div>
      )
    case 'findings':
    case 'text':
      return (
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {bar('92%')}
          {bar('84%')}
          {bar('60%')}
        </div>
      )
    default:
      return (
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {bar('80%')}
          {bar('50%')}
        </div>
      )
  }
}

/** The agent's current step and progress, in its colour. Determinate when the agent reports done/total. */
export function Progress({ agent }: { agent: Agent }) {
  const look = agentLook(agent)
  const p = agent.progress
  const frac = p ? Math.max(0.04, p.done / p.total) : undefined
  return (
    <output aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--ink-2)', minWidth: 0 }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: look.color, flexShrink: 0 }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{agent.step}</span>
        {p && (
          <span className="num muted" style={{ marginLeft: 'auto', flexShrink: 0 }}>
            {p.done}/{p.total}
          </span>
        )}
      </div>
      <div style={{ height: 3, borderRadius: 2, background: 'rgba(0,0,0,0.06)', overflow: 'hidden' }}>
        {frac !== undefined ? (
          <div className="rm-progress" style={{ height: 3, background: look.color, transform: `scaleX(${frac})` }} />
        ) : (
          <div className="rm-progress-indeterminate" style={{ height: 3, width: '35%', background: look.color }} />
        )}
      </div>
    </output>
  )
}
