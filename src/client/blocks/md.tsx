import type { ReactNode } from 'react'

// Agents write a little markdown in their prose. This renders the inline part of it (bold,
// italic, code) and keeps line breaks; anything else stays as plain text. It never builds HTML
// from strings, so the text cannot inject markup.

// **bold** or __bold__, *italic* (not _italic_: data refs like dr_3 use underscores), `code`
const INLINE = /\*\*(.+?)\*\*|__(.+?)__|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])|`([^`]+)`/g

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let n = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    const k = `${key}-${n++}`
    if (m[1] !== undefined || m[2] !== undefined) out.push(<strong key={k}>{inline(m[1] ?? m[2], k)}</strong>)
    else if (m[3] !== undefined) out.push(<em key={k}>{inline(m[3], k)}</em>)
    else out.push(
      <code key={k} className="md-code">
        {m[4]}
      </code>,
    )
    last = at + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Inline markdown with line breaks kept, for an agent's prose. */
export function Md({ text }: { text: string }) {
  const lines = text.split('\n')
  return (
    <>
      {lines.map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- lines of one fixed text, in order
        <span key={i}>
          {i > 0 && <br />}
          {inline(line, String(i))}
        </span>
      ))}
    </>
  )
}
