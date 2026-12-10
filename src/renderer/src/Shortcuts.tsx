import { Fragment, useMemo, useState } from 'react'
import { QuickPop } from './QuickPop'
import { findShortcuts, GROUPS, keysFor } from './shortcutList'

// Keyboard shortcuts (Help menu, Cmd/Ctrl+Shift+/): every key the app answers,
// grouped, drawn for the keyboard you have, with a box to search them. Nothing
// to pick — it is a list to read. The list itself is shortcutList.ts.

const IS_MAC = typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent)

interface Props {
  onClose: () => void
  closing: boolean
  onClosed: () => void
}

export function Shortcuts({ onClose, closing, onClosed }: Props): React.JSX.Element {
  const [query, setQuery] = useState('')
  const hits = useMemo(() => findShortcuts(query, IS_MAC), [query])

  return (
    <QuickPop
      label="Keyboard shortcuts"
      placeholder="Search keyboard shortcuts"
      query={query}
      onQuery={setQuery}
      onClose={onClose}
      closing={closing}
      onClosed={onClosed}
      wide
    >
      {hits.length === 0 ? (
        <p className="px-2 pb-2 pt-1 text-sm text-ink-400">No shortcut matches that.</p>
      ) : (
        GROUPS.map((g) => {
          const inGroup = hits.filter((s) => s.group === g)
          if (!inGroup.length) return null
          return (
            <section key={g} aria-label={g} className="pb-1">
              <h3 className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">{g}</h3>
              {inGroup.map((s) => (
                <div key={s.does} className="flex items-center gap-3 rounded-control px-3 py-[5px] hover:bg-surface/70">
                  <span className="min-w-0 flex-1 text-[13.5px] text-ink-800">{s.does}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {keysFor(s, IS_MAC).map((combo, i) => (
                      <Fragment key={i}>
                        {i > 0 && <span className="text-[11px] text-ink-300">or</span>}
                        <span className="flex items-center gap-[3px]">
                          {combo.map((k, j) => (
                            <kbd key={j} className="key-cap">
                              {k}
                            </kbd>
                          ))}
                        </span>
                      </Fragment>
                    ))}
                  </span>
                </div>
              ))}
            </section>
          )
        })
      )}
    </QuickPop>
  )
}
