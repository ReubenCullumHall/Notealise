import { useEffect, useMemo, useRef, useState } from 'react'
import { Marked } from './ArchiveSearch'
import { filterHeadings, type HeadingRow } from './headingMatch'
import { QuickPop } from './QuickPop'

// Go to a heading (Go menu, Cmd/Ctrl+Shift+O): the note you're in, as a list of
// its headings. Type to narrow it, ↑ ↓ to move, Enter to go — the note scrolls
// there and the heading lights up, exactly as following a `[[Note#Heading]]` link
// does (App.tsx `requestHeading`). The matching is headingMatch.ts.

interface Props {
  title: string
  rows: HeadingRow[]
  onGo: (row: HeadingRow) => void
  onClose: () => void
  closing: boolean
  onClosed: () => void
}

export function HeadingJump({ title, rows, onGo, onClose, closing, onClosed }: Props): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const hits = useMemo(() => filterHeadings(rows, query), [rows, query])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(`[data-head-i="${cursor}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  return (
    <QuickPop
      label="Go to a heading"
      placeholder={`Headings in ${title}`}
      query={query}
      onQuery={(q) => {
        setQuery(q)
        setCursor(0)
      }}
      activeId={hits[cursor] ? `head-${cursor}` : undefined}
      onKey={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const last = Math.max(0, hits.length - 1)
          setCursor((c) => Math.min(last, Math.max(0, c + (e.key === 'ArrowDown' ? 1 : -1))))
        } else if (e.key === 'Enter') {
          if (e.nativeEvent.isComposing) return
          e.preventDefault()
          const hit = hits[cursor]
          if (hit) onGo(hit.row)
        }
      }}
      onClose={onClose}
      closing={closing}
      onClosed={onClosed}
    >
      <div ref={box} role="listbox" aria-label="Headings">
        {rows.length === 0 ? (
          <p className="px-2 pb-2 pt-1 text-sm text-ink-400">
            This note has no headings yet. Start a line with # to make one.
          </p>
        ) : hits.length === 0 ? (
          <p className="px-2 pb-2 pt-1 text-sm text-ink-400">No heading has those words.</p>
        ) : (
          <>
            <p className="px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">
              {hits.length} heading{hits.length === 1 ? '' : 's'}
              <span className="normal-case tracking-normal"> · ↑↓ Enter</span>
            </p>
            {hits.map((h, i) => {
              const on = i === cursor
              return (
                <div
                  key={h.row.line}
                  id={`head-${i}`}
                  data-head-i={i}
                  role="option"
                  aria-selected={on}
                  className={'tree-row arch-row flex cursor-pointer items-center gap-2 pr-2 ' + (on ? 'arch-row-on' : 'hover:bg-surface/70')}
                  style={{ paddingLeft: `calc(var(--row-pad0) + ${h.row.depth * 16}px)` }}
                  onMouseMove={() => {
                    if (!on) setCursor(i)
                  }}
                  onClick={() => onGo(h.row)}
                >
                  <span className="w-6 shrink-0 text-[11px] font-medium tabular-nums text-ink-300" aria-hidden="true">
                    {'H' + h.row.level}
                  </span>
                  <span
                    className={
                      'tree-title min-w-0 flex-1 truncate text-ink-900 ' + (h.row.depth === 0 ? 'font-semibold' : 'font-medium')
                    }
                  >
                    <Marked text={h.row.text} marks={h.marks} />
                  </span>
                  {/* Which one is which, when the words alone don't say: two "Food"
                      headings, or a list narrowed past the headings above them. */}
                  {h.row.under && (h.row.repeated || query.trim() !== '') && (
                    <span className="tree-sub max-w-[45%] shrink-0 truncate text-ink-400">in {h.row.under}</span>
                  )}
                </div>
              )
            })}
          </>
        )}
      </div>
    </QuickPop>
  )
}
