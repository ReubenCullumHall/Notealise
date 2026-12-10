// Back and Forward between notes (Go menu; Alt+← / Alt+→, on a Mac Ctrl+Cmd+← / →;
// the mouse's own back and forward buttons). Pure, so it is tested on its own
// (navHistory.test.ts); App.tsx records into it from `applyLayout`, the one way
// the layout changes.
//
// It is a browser's history for the note you are looking at: every time the note
// on screen changes, the one you left goes on the Back list and the Forward list
// is cleared. One list for the whole window, across spaces — the way VS Code's
// Go Back works — because "the note I was just reading" is what people reach for,
// whichever tab or space it was in.
//
// `swap` remembers HOW you left a note. A plain sidebar click or link click
// replaces the note in its tab (tabs/model.ts `replaceActive`), so the note you
// left is no longer open; going back to it then swaps it back into that same tab,
// and the strip ends up exactly as it was. A note you left any other way (another
// tab clicked, Ctrl+Tab) is still open, and going back simply shows its tab.

/** One note in the history, and whether leaving it closed it (see above). */
export interface Visit {
  path: string
  swap: boolean
}

export interface NavHistory {
  /** newest last */
  back: Visit[]
  /** newest last — the next Forward is the last one */
  forward: Visit[]
}

export const EMPTY_NAV: NavHistory = { back: [], forward: [] }

/** How far back it remembers. Older visits fall off the far end. */
export const NAV_LIMIT = 50

const capped = (xs: Visit[]): Visit[] => (xs.length > NAV_LIMIT ? xs.slice(xs.length - NAV_LIMIT) : xs)

/** You left `from` for another note: it goes on the Back list, and Forward is
 *  cleared (a new road, as in a browser). Leaving the same note twice in a row
 *  is one entry, not two. */
export function leave(h: NavHistory, from: Visit): NavHistory {
  const top = h.back[h.back.length - 1]
  const back = top && top.path === from.path ? [...h.back.slice(0, -1), from] : [...h.back, from]
  return { back: capped(back), forward: [] }
}

/** Where Back would go, skipping notes that are gone (binned, deleted, renamed
 *  outside the app) and the note you are on. Null when there is nowhere. */
export function peekBack(h: NavHistory, current: string | null, usable: (p: string) => boolean): Visit | null {
  for (let i = h.back.length - 1; i >= 0; i--) {
    const v = h.back[i]
    if (v.path !== current && usable(v.path)) return v
  }
  return null
}

export function peekForward(h: NavHistory, current: string | null, usable: (p: string) => boolean): Visit | null {
  for (let i = h.forward.length - 1; i >= 0; i--) {
    const v = h.forward[i]
    if (v.path !== current && usable(v.path)) return v
  }
  return null
}

/** Take one step back. `here` is the note you are on, and how the step leaves it
 *  (its `swap` is decided by the caller AFTER the step, from whether the note is
 *  still open). Returns the new history and where to go, or null. Entries
 *  skipped on the way (gone notes) are dropped. */
export function stepBack(
  h: NavHistory,
  here: string | null,
  usable: (p: string) => boolean
): { history: NavHistory; to: Visit } | null {
  const to = peekBack(h, here, usable)
  if (!to) return null
  const at = h.back.lastIndexOf(to)
  return { history: { back: h.back.slice(0, at), forward: h.forward }, to }
}

export function stepForward(
  h: NavHistory,
  here: string | null,
  usable: (p: string) => boolean
): { history: NavHistory; to: Visit } | null {
  const to = peekForward(h, here, usable)
  if (!to) return null
  const at = h.forward.lastIndexOf(to)
  return { history: { back: h.back, forward: h.forward.slice(0, at) }, to }
}

/** After a step, the note you were on joins the other list — Forward after a
 *  Back, Back after a Forward. */
export function pushForward(h: NavHistory, v: Visit): NavHistory {
  return { back: h.back, forward: capped([...h.forward, v]) }
}
export function pushBack(h: NavHistory, v: Visit): NavHistory {
  return { back: capped([...h.back, v]), forward: h.forward }
}

/** A note or folder was renamed or moved: every visit under it follows, so Back
 *  still finds the note at its new name. Case is kept as given (the same rule
 *  `renamePath` in tabs/model.ts follows). */
export function renameInNav(h: NavHistory, from: string, to: string): NavHistory {
  const map = (v: Visit): Visit =>
    v.path === from ? { ...v, path: to } : v.path.startsWith(from + '/') ? { ...v, path: to + v.path.slice(from.length) } : v
  return { back: h.back.map(map), forward: h.forward.map(map) }
}
