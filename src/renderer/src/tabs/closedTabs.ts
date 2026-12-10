// Reopen closed note (File menu, Cmd/Ctrl+Shift+T — the browser's key for
// "reopen closed tab"). Pure, tested in closedTabs.test.ts; App.tsx records into
// it from `closeNote`, the one place a person closes a tab.
//
// Only a tab YOU closed is remembered: a note that left because it was binned,
// deleted or renamed outside the app is not "closed", and bringing it back would
// open something that is not there. Each one remembers the tab it sat in front
// of, so it comes back where it was in the strip rather than at the end. Its
// space is read from its path when it comes back (a space IS its top folder), so
// a space renamed in between is followed for free.

import { BLANK, type TabLayout } from './model'

export interface ClosedTab {
  path: string
  /** the tab that came after it in the strip when it closed; null at the end */
  before: string | null
}

/** How many closed tabs are remembered. */
export const CLOSED_LIMIT = 20

/** `path` is about to close in `layout`. A blank tab is nothing to reopen. A note
 *  closed twice keeps only its latest place. */
export function rememberClosed(list: ClosedTab[], layout: TabLayout, path: string): ClosedTab[] {
  if (path === BLANK) return list
  const at = layout.tabs.indexOf(path)
  if (at === -1) return list
  const before = layout.tabs.slice(at + 1).find((t) => t !== BLANK) ?? null
  const next = [...list.filter((c) => c.path !== path), { path, before }]
  return next.length > CLOSED_LIMIT ? next.slice(next.length - CLOSED_LIMIT) : next
}

/** The newest closed note that still exists and isn't open again already — and
 *  the list without it (and without any gone ones passed on the way). */
export function takeClosed(
  list: ClosedTab[],
  isOpen: (p: string) => boolean,
  exists: (p: string) => boolean
): { list: ClosedTab[]; tab: ClosedTab } | null {
  let rest = list
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i]
    rest = rest.filter((x) => x !== c)
    if (exists(c.path) && !isOpen(c.path)) return { list: rest, tab: c }
  }
  return null
}

/** A note or folder was renamed or moved — closed tabs under it follow. */
export function renameInClosed(list: ClosedTab[], from: string, to: string): ClosedTab[] {
  const map = (p: string): string => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p)
  return list.map((c) => ({ ...c, path: map(c.path), before: c.before === null ? null : map(c.before) }))
}
