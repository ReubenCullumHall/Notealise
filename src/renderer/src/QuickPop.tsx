import { useEffect, useLayoutEffect, useRef } from 'react'
import { Icon } from './icons'

// The glass search window Go to a note opened (JumpToNote.tsx, `.jump` in
// app.css), as a frame other lists can sit in: Go to a heading (HeadingJump.tsx)
// and Keyboard shortcuts (Shortcuts.tsx). Same arrival, same way out, same
// growing list, same "it is aria-modal, so the app's own shortcuts stand down
// behind it" (App.tsx tests for that marker). Go to a note keeps its own copy;
// this was written beside it rather than by changing it.

interface Props {
  label: string
  placeholder: string
  query: string
  onQuery: (q: string) => void
  /** ↑ / ↓ / Enter, for a list you pick from; anything else is the box's own */
  onKey?: (e: React.KeyboardEvent) => void
  /** the id of the row the arrows are on, for screen readers */
  activeId?: string
  /** asks for it to close; it then plays its way out (`closing`) */
  onClose: () => void
  closing: boolean
  onClosed: () => void
  /** a little wider for a list with two columns */
  wide?: boolean
  children: React.ReactNode
}

export function QuickPop({
  label,
  placeholder,
  query,
  onQuery,
  onKey,
  activeId,
  onClose,
  closing,
  onClosed,
  wide,
  children
}: Props): React.JSX.Element {
  // Focus goes back where it was when you change your mind.
  const before = useRef<Element | null>(document.activeElement)
  const cancel = (): void => {
    const el = before.current
    onClose()
    if (el instanceof HTMLElement && el.isConnected) requestAnimationFrame(() => el.focus())
  }

  const list = useRef<HTMLDivElement>(null)
  const grow = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = list.current
    const box = grow.current
    if (!el || !box) return
    const fit = (): void => box.style.setProperty('--jump-h', `${el.offsetHeight}px`)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The safety net if the way-out animation never fires its end.
  useEffect(() => {
    if (!closing) return
    const t = window.setTimeout(onClosed, 320)
    return () => window.clearTimeout(t)
  }, [closing, onClosed])

  return (
    <div className={'confirm-backdrop jump-backdrop' + (closing ? ' closing' : '')} onClick={closing ? undefined : cancel}>
      <div
        className={'jump' + (wide ? ' jump-wide' : '') + (closing ? ' closing' : '')}
        role="dialog"
        aria-modal={closing ? undefined : 'true'}
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onAnimationEnd={(e) => {
          if (closing && e.target === e.currentTarget) onClosed()
        }}
        onKeyDown={(e) => {
          if (closing) {
            e.preventDefault()
            return
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            cancel()
          } else if (e.key === 'Tab') {
            e.preventDefault() // the box is the only thing here to focus
          } else onKey?.(e)
        }}
      >
        <div className="flex items-center gap-2.5 py-3 pl-5 pr-4">
          <span className="shrink-0 text-ink-300" aria-hidden="true">
            <Icon name="search" className="h-5 w-5" />
          </span>
          <input
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-lg text-ink-900 outline-none placeholder:text-ink-300"
            value={query}
            placeholder={placeholder}
            aria-label={label}
            role="combobox"
            aria-expanded
            aria-controls="quick-results"
            aria-activedescendant={activeId}
            onChange={(e) => onQuery(e.target.value)}
            spellCheck={false}
          />
        </div>
        <div ref={grow} className="jump-grow">
          <div ref={list} id="quick-results" className="jump-list jump-list-on">
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}
