import { describe, expect, it } from 'vitest'
import {
  activePath,
  BLANK,
  closePane,
  closeTab,
  closeUnder,
  cycle,
  EMPTY_LAYOUT,
  MAX_PANES,
  movePane,
  moveTab,
  moveWithinSplit,
  nudgePane,
  openBesideLayout,
  openTab,
  renamePath,
  replaceActive,
  restoreLayout,
  selectTab,
  showInPane,
  splitAt,
  splitBlank,
  splitWith,
  stripGroups,
  takeOutOfSplit,
  ungroupPanes,
  moveGroup,
  equalisePanes,
  MIN_PANE_PX,
  paneSizes,
  resizePanes,
  addTab,
  addBackgroundTab,
  showTab,
  newBlankTab,
  type TabLayout,
  chartBesideNote
} from './model'

/** Build a layout the way the app would: open each note in turn. */
const opened = (...paths: string[]): TabLayout => paths.reduce(openTab, EMPTY_LAYOUT)

/** Both invariants the UI depends on, asserted on every result below. */
const invariants = (l: TabLayout): void => {
  for (const p of l.panes) expect(l.tabs).toContain(p)
  expect(new Set(l.panes).size).toBe(l.panes.length)
  if (l.tabs.length) expect(l.panes.length).toBeGreaterThan(0)
  expect(l.panes.length).toBeLessThanOrEqual(MAX_PANES)
  if (l.panes.length) expect(l.focus).toBeLessThan(l.panes.length)
  // 3: a blank tab only exists while a pane is showing it
  if (l.tabs.includes(BLANK)) expect(l.panes).toContain(BLANK)
  // 4: sizes, when present, describe exactly these panes. Asserted HERE rather
  // than only in the resizing block so every operation in this file — including
  // the ones written long before widths existed — proves it maintains them. An
  // operation that changes the pane count and forgets `sizes` fails whichever
  // test exercises it, instead of waiting for someone to write a width test for
  // that specific path.
  if (l.sizes !== undefined) expect(l.sizes).toHaveLength(l.panes.length)
  // and what the UI actually renders is always one usable fraction per pane
  const rendered = paneSizes(l)
  expect(rendered).toHaveLength(l.panes.length)
  if (rendered.length) expect(rendered.reduce((a, b) => a + b, 0)).toBeCloseTo(1)
  // 5: parked splits are real splits of open, off-screen notes, none shared
  const seen = new Set(l.panes)
  for (const g of l.parked ?? []) {
    expect(g.panes.length).toBeGreaterThanOrEqual(2)
    expect(g.panes).not.toContain(BLANK)
    for (const p of g.panes) {
      expect(l.tabs).toContain(p)
      expect(seen.has(p)).toBe(false)
      seen.add(p)
    }
    expect(g.focus).toBeLessThan(g.panes.length)
    if (g.sizes !== undefined) expect(g.sizes).toHaveLength(g.panes.length)
  }
  if (l.parked) expect(l.parked.length).toBeGreaterThan(0)
}

/** Two columns, a.md | b.md. `opened` leaves only the LAST note in a pane, so
 *  the second column comes from splitting in a tab that is open but off screen —
 *  splitting in one already visible MOVES its column instead of adding one. */
const twoCols = (): TabLayout => splitAt(opened('a.md', 'b.md'), 'a.md', 0)

/** Three columns, a.md | b.md | c.md, by the same route. */
const threeCols = (): TabLayout =>
  splitAt(splitAt(opened('a.md', 'b.md', 'c.md'), 'b.md', 0), 'a.md', 0)

/** A two-column layout dragged to `left`:`right`, as the divider would. */
const dragged = (left: number, right: number): TabLayout => resizePanes(twoCols(), 1, left, right)

describe('opening', () => {
  it('adds a tab and shows it in the focused pane', () => {
    const l = opened('a.md', 'b.md')
    expect(l.tabs).toEqual(['a.md', 'b.md'])
    expect(l.panes).toEqual(['b.md']) // one pane: the second note replaced the first
    expect(activePath(l)).toBe('b.md')
    invariants(l)
  })

  it('focuses the pane a note is already in rather than moving it', () => {
    // Not a no-op test: the *layout* is deliberately unchanged, because pulling
    // an already-visible note into the focused pane would empty the pane it came
    // from — clicking a note you can already see should move your attention, not
    // rearrange the screen.
    const split = splitAt(opened('a.md', 'b.md'), 'a.md', 0)
    expect(split.panes).toEqual(['a.md', 'b.md'])
    const l = openTab({ ...split, focus: 0 }, 'b.md')
    expect(l.panes).toEqual(['a.md', 'b.md'])
    expect(l.focus).toBe(1)
    invariants(l)
  })

  it('replaces the focused note on a plain click instead of stacking tabs', () => {
    const l = replaceActive(opened('a.md'), 'b.md')
    expect(l.tabs).toEqual(['b.md']) // a.md closed as b.md opened — pre-tabs behaviour
    expect(l.panes).toEqual(['b.md'])
    invariants(l)
  })

  it('keeps the strip position of the note it replaces', () => {
    const three = opened('a.md', 'b.md', 'c.md') // focused pane shows c.md
    const l = replaceActive({ ...three, tabs: ['a.md', 'b.md', 'c.md'] }, 'd.md')
    expect(l.tabs).toEqual(['a.md', 'b.md', 'd.md'])
  })

  it('in a split, a sidebar click on a note outside it parks the split and shows that note alone', () => {
    // Reuben, 2026-09-25: a note from outside the split must not take over one
    // of its columns. Nothing closes, and the split waits as one joined tab.
    const split = splitAt(opened('a.md', 'b.md', 'c.md'), 'a.md', 0) // panes: a | c, b open
    const l = replaceActive({ ...split, focus: 1 }, 'b.md')
    expect(l.panes).toEqual(['b.md'])
    expect(l.tabs).toEqual(expect.arrayContaining(['a.md', 'b.md', 'c.md']))
    expect(l.parked).toEqual([{ panes: ['a.md', 'c.md'], focus: 1, sizes: undefined }])
    invariants(l)
  })

  it('moves focus rather than the note when it is already on screen', () => {
    // The layout is deliberately untouched: clicking a note you can already see
    // must not empty the pane it is sitting in.
    const split = splitAt(opened('a.md', 'b.md'), 'a.md', 0)
    const l = replaceActive({ ...split, focus: 1 }, 'a.md')
    expect(l.panes).toEqual(['a.md', 'b.md'])
    expect(l.focus).toBe(0)
  })

  it('jumps to the nth tab, and ignores an index that has no tab', () => {
    const l = opened('a.md', 'b.md', 'c.md')
    expect(activePath(selectTab(l, 0))).toBe('a.md')
    // Cmd+7 with three tabs open means "the seventh"; clamping to the last one
    // would silently do something the user didn't ask for.
    expect(selectTab(l, 6)).toBe(l)
  })
})

describe('closing', () => {
  it('hands the pane the tab to the right, else the one to the left', () => {
    const l = closeTab(opened('a.md', 'b.md', 'c.md'), 'c.md')
    expect(l.tabs).toEqual(['a.md', 'b.md'])
    expect(activePath(l)).toBe('b.md') // nothing to the right, so the left neighbour
    const first = closeTab(openTab(l, 'a.md'), 'a.md')
    expect(activePath(first)).toBe('b.md')
    invariants(first)
  })

  it('collapses the pane when no tab is left for it', () => {
    const split = splitAt(opened('a.md', 'b.md'), 'a.md', 0)
    const l = closeTab(split, 'a.md')
    expect(l.panes).toEqual(['b.md']) // the split closes, b.md is untouched
    expect(l.focus).toBe(0)
    invariants(l)
  })

  it('leaves the panes alone when the closed tab was off screen', () => {
    const l = closeTab(opened('a.md', 'b.md', 'c.md'), 'a.md')
    expect(l.tabs).toEqual(['b.md', 'c.md'])
    expect(l.panes).toEqual(['c.md'])
    invariants(l)
  })

  it('closes a pane without closing its tab', () => {
    const split = splitAt(opened('a.md', 'b.md'), 'a.md', 0)
    const l = closePane(split, 0)
    expect(l.panes).toEqual(['b.md'])
    expect(l.tabs).toEqual(['a.md', 'b.md']) // still open, just not on screen
    invariants(l)
  })

  it('refuses to close the only pane', () => {
    // Zero panes with tabs still open would leave the strip pointing at an empty
    // screen: with one pane the tab's own × is what closes things.
    const l = opened('a.md')
    expect(closePane(l, 0)).toBe(l)
  })
})

describe('cycling', () => {
  it('walks the strip and wraps round', () => {
    const l = opened('a.md', 'b.md', 'c.md')
    expect(activePath(cycle(l, 1))).toBe('a.md') // c → wraps to a
    expect(activePath(cycle(l, -1))).toBe('b.md')
  })

  it('skips notes another pane is already showing', () => {
    const l = splitAt(opened('a.md', 'b.md', 'c.md'), 'a.md', 0) // panes: a | c
    const next = cycle({ ...l, focus: 1 }, 1)
    // a is on screen, so c → b — and b is outside the split, so going to it
    // parks the split rather than putting b in c's column.
    expect(next.panes).toEqual(['b.md'])
    expect(next.parked?.[0].panes).toEqual(['a.md', 'c.md'])
    invariants(next)
  })

  it('does nothing when every other tab is already on screen', () => {
    // Not "the code happens to return early": showing one note in two panes
    // would give one file two editors and two autosave buffers.
    const l = splitAt(opened('a.md', 'b.md'), 'a.md', 0)
    expect(cycle(l, 1)).toBe(l)
  })
})

describe('splitting', () => {
  it('puts a dropped tab in a new pane on the chosen side', () => {
    const l = splitAt(opened('a.md', 'b.md'), 'a.md', 0)
    expect(l.panes).toEqual(['a.md', 'b.md'])
    expect(l.focus).toBe(0)
    const right = splitAt(l, 'c.md', 2)
    expect(right.panes).toEqual(['a.md', 'b.md', 'c.md'])
    expect(right.tabs).toContain('c.md') // dropping a note that wasn't open opens it
    invariants(right)
  })

  it('splits when the ONE visible tab is dropped on its own edge', () => {
    // The gesture people reach for first, and the one case where dropping an
    // already-visible tab can't mean "reorder the columns" — there is only one.
    const l = splitAt(opened('a.md', 'b.md'), 'b.md', 1) // b is what the pane shows
    expect(l.panes).toEqual(['a.md', 'b.md']) // a backfills the pane b left
    expect(l.focus).toBe(1)
    invariants(l)
    const leftward = splitAt(opened('a.md', 'b.md'), 'b.md', 0)
    expect(leftward.panes).toEqual(['b.md', 'a.md'])
    // With nothing else open there is no note to backfill with, so the drop is
    // refused rather than showing one note in both halves.
    const lone = opened('a.md')
    expect(splitAt(lone, 'a.md', 1)).toBe(lone)
  })

  it('stops at three panes, but still reorders the ones already open', () => {
    const three = splitAt(splitAt(opened('a.md', 'b.md'), 'a.md', 0), 'c.md', 2)
    expect(splitAt(three, 'd.md', 1)).toBe(three) // a fourth column is refused
    const moved = splitAt(three, 'c.md', 0)
    expect(moved.panes).toEqual(['c.md', 'a.md', 'b.md']) // reorder: still three
    invariants(moved)
  })

  it('moves a note between panes rather than duplicating it', () => {
    const l = splitAt(opened('a.md', 'b.md'), 'a.md', 0) // a | b
    const onto = showInPane(l, 'a.md', 1)
    expect(onto.panes).toEqual(['a.md']) // the pane it left had nothing else to show
    expect(onto.tabs).toEqual(['a.md', 'b.md']) // b stays open, just off screen
    invariants(onto)
  })

  it('opens an empty column beside the focused one, and asks nothing of the tabs', () => {
    // Works with a single note open, which the old "move this note across and
    // backfill" version could not: there is nothing to backfill with, and the
    // new column is empty by design — it is a question, not a guess.
    const l = splitBlank(opened('a.md'))
    expect(l.panes).toEqual(['a.md', BLANK])
    expect(l.focus).toBe(1)
    invariants(l)
    // The next note picked fills it, and the placeholder leaves the strip.
    const filled = replaceActive(l, 'b.md')
    expect(filled.panes).toEqual(['a.md', 'b.md'])
    expect(filled.tabs).toEqual(['a.md', 'b.md'])
    invariants(filled)
  })

  it('focuses the empty column already waiting instead of opening a second', () => {
    const once = splitBlank(opened('a.md'))
    const twice = splitBlank(once)
    expect(twice.panes).toEqual(['a.md', BLANK])
    expect(twice.focus).toBe(1)
  })

  it('refuses a fourth column', () => {
    const three = splitAt(splitAt(opened('a.md', 'b.md'), 'a.md', 0), 'c.md', 2)
    expect(splitBlank(three)).toBe(three)
  })

  it('retires a blank that loses its pane', () => {
    // Invariant 3. Cycling, jumping to a tab or dropping another note into the
    // blank's pane all take its pane away; a placeholder tab you cannot see has
    // nothing in it and nothing to return to, so it goes.
    const l = splitBlank(opened('a.md', 'b.md')) // panes: b | blank
    const cycled = cycle(l, 1)
    expect(cycled.tabs).not.toContain(BLANK)
    expect(cycled.panes).toEqual(['b.md', 'a.md'])
    invariants(cycled)
    const jumped = selectTab(l, 0)
    expect(jumped.tabs).not.toContain(BLANK)
    invariants(jumped)
  })
})

describe('rearranging the columns', () => {
  const three = (): TabLayout =>
    splitAt(splitAt(opened('a.md', 'b.md'), 'a.md', 0), 'c.md', 2) // a | b | c

  it('moves a column to another position, opening and closing nothing', () => {
    const l = movePane(three(), 0, 3)
    expect(l.panes).toEqual(['b.md', 'c.md', 'a.md'])
    expect(l.tabs).toEqual(['a.md', 'b.md', 'c.md']) // the strip is a separate order
    expect(l.focus).toBe(2) // focus follows the column you dragged
    invariants(l)
  })

  it('does nothing when a column is dropped back where it started', () => {
    // Both forms of "where it started": onto itself, and into the gap it would
    // leave behind — which is the same position once the column is lifted out.
    const l = three()
    expect(movePane(l, 1, 1)).toBe(l)
    expect(movePane(l, 1, 2)).toBe(l)
  })
})

describe('moving a column one place along its split (Reuben, 2026-11-01)', () => {
  const three = (): TabLayout =>
    splitAt(splitAt(opened('a.md', 'b.md'), 'a.md', 0), 'c.md', 2) // a | b | c
  /** a | b | c parked behind z */
  const parkedThree = (): TabLayout => showTab(addTab(three(), 'z.md'), 'z.md')

  it('trades places with the neighbour, in either direction, and the strip order is untouched', () => {
    const right = nudgePane(three(), 'a.md', 1)
    expect(right.panes).toEqual(['b.md', 'a.md', 'c.md'])
    expect(right.tabs).toEqual(three().tabs)
    invariants(right)
    expect(nudgePane(three(), 'c.md', -1).panes).toEqual(['a.md', 'c.md', 'b.md'])
  })

  it('keeps focus on the same NOTE, wherever it lands', () => {
    const l = { ...three(), focus: 1 } // b is the lit column
    expect(nudgePane(l, 'b.md', 1).focus).toBe(2) // b moved right, still lit
    expect(nudgePane(l, 'a.md', 1).focus).toBe(0) // a swapped with the lit b: b moved to 0
    expect(nudgePane(l, 'c.md', -1).focus).toBe(2) // b was swapped to the right
    invariants(nudgePane(l, 'b.md', 1))
  })

  it('does nothing past either end, or for a note that is not in a split', () => {
    const l = three()
    expect(nudgePane(l, 'a.md', -1)).toBe(l)
    expect(nudgePane(l, 'c.md', 1)).toBe(l)
    expect(nudgePane(l, 'nope.md', 1)).toBe(l)
    const one = opened('a.md')
    expect(nudgePane(one, 'a.md', 1)).toBe(one)
  })

  it('the widths stay with the places, as the old swap button left them', () => {
    const l = dragged(3, 1) // 75% | 25%
    const moved = nudgePane(l, 'a.md', 1)
    expect(moved.panes).toEqual(['b.md', 'a.md'])
    expect(moved.sizes).toEqual(l.sizes)
    invariants(moved)
  })

  it('works on a split you have stepped out of, leaving the screen alone', () => {
    const away = parkedThree()
    expect(away.panes).toEqual(['z.md'])
    const l = nudgePane(away, 'b.md', 1)
    expect(l.parked?.[0].panes).toEqual(['a.md', 'c.md', 'b.md'])
    expect(l.panes).toEqual(['z.md'])
    invariants(l)
    expect(nudgePane(away, 'a.md', -1)).toBe(away) // already first in its split
  })
})

describe('dropping a piece of the joined tab on another piece', () => {
  const three = (): TabLayout =>
    splitAt(splitAt(opened('a.md', 'b.md'), 'a.md', 0), 'c.md', 2) // a | b | c

  it('next door it is a swap, wherever on the neighbour it lands', () => {
    const l = moveWithinSplit(three(), 'a.md', 'b.md')
    expect(l.panes).toEqual(['b.md', 'a.md', 'c.md'])
    expect(l.focus).toBe(1) // the note you dragged
    invariants(l)
  })

  it('further away the note takes that place and the ones between shuffle along', () => {
    expect(moveWithinSplit(three(), 'a.md', 'c.md').panes).toEqual(['b.md', 'c.md', 'a.md'])
    expect(moveWithinSplit(three(), 'c.md', 'a.md').panes).toEqual(['c.md', 'a.md', 'b.md'])
  })

  it('the column travels, so its width travels with it', () => {
    const l = moveWithinSplit(dragged(3, 1), 'a.md', 'b.md') // a was 75%
    expect(l.panes).toEqual(['b.md', 'a.md'])
    expect(l.sizes).toEqual([0.25, 0.75])
    invariants(l)
  })

  it('opens and closes nothing: the strip keeps its order and no tab is added or lost', () => {
    const l = moveWithinSplit(addTab(three(), 'z.md'), 'a.md', 'c.md')
    expect(l.tabs).toEqual(['a.md', 'b.md', 'c.md', 'z.md'])
    invariants(l)
  })

  it('onto itself, or a note that is not in the same split, is no gesture at all', () => {
    const l = three()
    expect(moveWithinSplit(l, 'a.md', 'a.md')).toBe(l)
    expect(moveWithinSplit(l, 'a.md', 'z.md')).toBe(l)
    const one = addTab(addTab(twoCols(), 'c.md'), 'd.md')
    const two = splitAt(showTab(one, 'c.md'), 'd.md', 1) // c | d on screen, a | b parked
    expect(moveWithinSplit(two, 'c.md', 'a.md')).toBe(two)
    expect(moveWithinSplit(two, 'a.md', 'c.md')).toBe(two)
  })

  it('works inside a split you have stepped out of', () => {
    const away = showTab(addTab(three(), 'z.md'), 'z.md')
    const l = moveWithinSplit(away, 'c.md', 'a.md')
    expect(l.parked?.[0].panes).toEqual(['c.md', 'a.md', 'b.md'])
    expect(l.parked?.[0].focus).toBe(0)
    expect(l.panes).toEqual(['z.md'])
    invariants(l)
  })
})

describe('the blank tab', () => {
  it('opens as a tab of its own and is replaced in place by the next note', () => {
    const blank = openTab(opened('a.md'), BLANK)
    expect(blank.tabs).toEqual(['a.md', BLANK])
    expect(activePath(blank)).toBe(BLANK)
    const filled = replaceActive(blank, 'b.md')
    expect(filled.tabs).toEqual(['a.md', 'b.md']) // took the blank's place in the strip
    expect(filled.panes).toEqual(['b.md'])
    invariants(filled)
  })

  it('cannot be opened twice — the second + focuses the one already there', () => {
    const once = openTab(opened('a.md'), BLANK)
    const twice = openTab(once, BLANK)
    expect(twice.tabs.filter((t) => t === BLANK)).toHaveLength(1)
    expect(twice.panes).toEqual(once.panes)
  })

  it('gets out of the way when the note you pick is already on screen', () => {
    const split = splitAt(opened('a.md', 'b.md'), 'a.md', 0) // a | b
    const blank = openTab({ ...split, focus: 1 }, BLANK) // a | (blank), b off screen
    expect(blank.panes).toEqual(['a.md', BLANK])
    const l = replaceActive(blank, 'a.md') // click a.md, which is already shown
    expect(l.tabs).toEqual(['a.md', 'b.md']) // the blank closed itself
    expect(activePath(l)).toBe('a.md')
    invariants(l)
  })

  it('takes its column with it instead of backfilling', () => {
    // The bug this pins: closeTab's normal rule hands a vacated pane the next
    // open tab. For a blank that means opening the split, clicking a note that
    // was already on screen, and finding some unrelated note in the column you
    // opened empty.
    const split = splitAt(opened('a.md', 'b.md', 'c.md'), 'a.md', 0) // a | c, b off screen
    const blank = splitBlank({ ...split, focus: 1 }) // a | c | blank
    expect(blank.panes).toEqual(['a.md', 'c.md', BLANK])
    const l = replaceActive(blank, 'a.md') // pick a note that is already shown
    expect(l.panes).toEqual(['a.md', 'c.md']) // the empty column closed, b did NOT appear
    expect(l.tabs).toEqual(['a.md', 'b.md', 'c.md'])
    expect(activePath(l)).toBe('a.md')
    invariants(l)
  })

  it('still hands over when it is the only column', () => {
    // The exception: collapsing to zero panes with tabs still open would leave
    // the strip pointing at an empty screen.
    const l = closeTab(openTab(opened('a.md'), BLANK), BLANK) // panes: [blank], a off screen
    expect(l.panes).toEqual(['a.md'])
    invariants(l)
  })

  it('closes like any other tab', () => {
    const l = closeTab(openTab(opened('a.md'), BLANK), BLANK)
    expect(l.tabs).toEqual(['a.md'])
    expect(l.panes).toEqual(['a.md'])
    invariants(l)
  })
})

describe('following the vault', () => {
  it('reorders the strip', () => {
    const l = moveTab(opened('a.md', 'b.md', 'c.md'), 'c.md', 'a.md')
    expect(l.tabs).toEqual(['c.md', 'a.md', 'b.md'])
    expect(l.panes).toEqual(['c.md']) // which pane shows what doesn't change
  })

  it('follows a renamed note, and a renamed folder its notes sit in', () => {
    const l = renamePath(opened('n/a.md', 'n/b.md'), 'n', 'notes')
    expect(l.tabs).toEqual(['notes/a.md', 'notes/b.md'])
    expect(l.panes).toEqual(['notes/b.md'])
  })

  it('closes tabs under a binned folder', () => {
    const l = closeUnder(opened('n/a.md', 'n/b.md', 'keep.md'), ['n'])
    expect(l.tabs).toEqual(['keep.md'])
    expect(l.panes).toEqual(['keep.md'])
    invariants(l)
  })

  it('restores a saved session, dropping notes that are no longer there', () => {
    const alive = new Set(['a.md', 'c.md'])
    const l = restoreLayout(
      { tabs: ['a.md', 'b.md', 'c.md'], panes: ['b.md', 'c.md'], focus: 1 },
      (p) => alive.has(p)
    )
    expect(l.tabs).toEqual(['a.md', 'c.md']) // b.md was renamed or binned since
    expect(l.panes).toEqual(['c.md'])
    expect(l.focus).toBe(0) // the pane it pointed at is gone, so clamp
    invariants(l)
  })

  it('repairs a hand-edited session rather than trusting it', () => {
    const l = restoreLayout(
      // duplicated tabs, a pane showing a note that isn't a tab, four panes, and
      // a focus off the end — all of it legal JSON, none of it a valid layout.
      { tabs: ['a.md', 'a.md', 'b.md', 'c.md', 'd.md'], panes: ['x.md', 'a.md', 'b.md', 'c.md', 'd.md'], focus: 9 },
      () => true
    )
    expect(l.tabs).toEqual(['a.md', 'b.md', 'c.md', 'd.md'])
    expect(l.panes).toEqual(['a.md', 'b.md', 'c.md'])
    invariants(l)
  })

  it('falls back to showing one tab when the session recorded no panes', () => {
    const l = restoreLayout({ tabs: ['a.md', 'b.md'], panes: [], focus: 0 }, () => true)
    expect(l.panes).toEqual(['a.md'])
    invariants(l)
  })

  it('opens nothing when every remembered note has gone', () => {
    // Not a technicality: this is the vault-was-emptied case, and it has to end
    // on the blank screen rather than a tab strip full of dead paths.
    expect(restoreLayout({ tabs: ['a.md'], panes: ['a.md'], focus: 0 }, () => false)).toEqual(EMPTY_LAYOUT)
  })

  it('ends with nothing open when the last tab goes', () => {
    const l = closeTab(opened('a.md'), 'a.md')
    expect(l).toEqual(EMPTY_LAYOUT)
    expect(activePath(l)).toBeNull()
  })
})



describe('column widths', () => {
  it('starts a split even, and says so by carrying no sizes at all', () => {
    const l = twoCols()
    // Not [0.5, 0.5]: "never dragged" and "dragged back to even" render the
    // same, so they must BE the same value — otherwise every plain split writes
    // an array into settings.json for a layout nobody touched.
    expect(l.sizes).toBeUndefined()
    expect(paneSizes(l)).toEqual([0.5, 0.5])
    invariants(l)
  })

  it('divides only the pair a divider sits between, leaving the third alone', () => {
    // The predictability the whole gesture rests on: in a three-way split,
    // dragging one seam must not shuffle the column at the far end.
    const l = threeCols()
    expect(l.panes).toEqual(['a.md', 'b.md', 'c.md'])
    const before = paneSizes(l)
    const after = paneSizes(resizePanes(l, 1, 3, 1))
    expect(after[2]).toBeCloseTo(before[2])
    expect(after[0] + after[1]).toBeCloseTo(before[0] + before[1])
    expect(after[0] / after[1]).toBeCloseTo(3)
    invariants(l)
  })

  it('keeps the survivors in proportion when a column closes', () => {
    // The "absorb the difference" rule: close the narrow one of a 3:1 pair and
    // the other takes the room rather than the split snapping back to even.
    const l = dragged(3, 1)
    expect(paneSizes(l)).toEqual([0.75, 0.25])
    const closed = closePane(l, 1)
    expect(paneSizes(closed)).toEqual([1])
    invariants(closed)
  })

  it('preserves the RATIO of the columns that remain, not just their order', () => {
    const sized = { ...threeCols(), sizes: [0.5, 0.2, 0.3] }
    const closed = closePane(sized, 1) // drop the middle
    const after = paneSizes(closed)
    expect(after[0] / after[1]).toBeCloseTo(0.5 / 0.3) // 5:3, as it was
    invariants(closed)
  })

  it('gives a newly opened column an even share and shrinks the rest to fit', () => {
    const wide = { ...threeCols(), panes: ['a.md', 'b.md'], focus: 0, sizes: [0.75, 0.25] }
    const added = splitAt(wide, 'c.md', 2)
    const after = paneSizes(added)
    expect(after[2]).toBeCloseTo(1 / 3) // the new one
    expect(after[0] / after[1]).toBeCloseTo(3) // the other two, still 3:1
    invariants(added)
  })

  it('moves a width WITH its column, but leaves widths put on a swap', () => {
    const l = { ...threeCols(), sizes: [0.5, 0.2, 0.3] }
    // movePane: the column itself travels, so its 0.5 travels with it.
    const moved = movePane(l, 0, 3)
    expect(moved.panes).toEqual(['b.md', 'c.md', 'a.md'])
    expect(paneSizes(moved)).toEqual([0.2, 0.3, 0.5])
    invariants(moved)
    // nudgePane (the column arrows): two NOTES trade columns and the columns
    // stay where they are, which is what makes "nothing else on screen moves"
    // literally true.
    const nudged = nudgePane(l, 'a.md', 1)
    expect(nudged.panes).toEqual(['b.md', 'a.md', 'c.md'])
    expect(paneSizes(nudged)).toEqual([0.5, 0.2, 0.3])
    invariants(nudged)
  })

  it('resets to even by dropping the array, so a reset layout equals a fresh one', () => {
    const l = dragged(3, 1)
    const reset = equalisePanes(l)
    expect(reset.sizes).toBeUndefined()
    // and it is a no-op on a layout that was already even — nothing to persist,
    // and no pointless re-render from a new object identity.
    expect(equalisePanes(reset)).toBe(reset)
    invariants(reset)
    // dragging a two-way split back to dead centre records as the same reset
    expect(dragged(1, 1).sizes).toBeUndefined()
  })

  it('falls back to even for anything it cannot trust, WHOLE rather than per-entry', () => {
    const l = twoCols()
    // A half-repaired array is a layout nobody chose; even is always defensible.
    expect(paneSizes({ ...l, sizes: [1] })).toEqual([0.5, 0.5]) // wrong length
    expect(paneSizes({ ...l, sizes: [0.5, 0] })).toEqual([0.5, 0.5]) // a zero column
    expect(paneSizes({ ...l, sizes: [NaN, 1] })).toEqual([0.5, 0.5])
    expect(paneSizes({ ...l, sizes: [-1, 2] })).toEqual([0.5, 0.5])
    // unnormalised but usable is normalised, not rejected
    expect(paneSizes({ ...l, sizes: [30, 10] })).toEqual([0.75, 0.25])
  })

  it('refuses a resize it cannot make sense of instead of producing a broken split', () => {
    const l = dragged(3, 1)
    expect(resizePanes(l, 0, 1, 1)).toBe(l) // pane 0 has no divider before it
    expect(resizePanes(l, 2, 1, 1)).toBe(l) // past the last pane
    expect(resizePanes(l, 1, 0, 1)).toBe(l) // a zero-width column
    expect(resizePanes(l, 1, NaN, 1)).toBe(l)
  })

  it('reopens a session even when any of its notes did not come back', () => {
    // Drop one note and every index after it describes a different column than
    // the one that was measured. Rather than guess which width belonged to which
    // survivor, the split reopens even — a losable sidecar losing well.
    const saved = { tabs: ['a.md', 'b.md'], panes: ['a.md', 'b.md'], focus: 0, sizes: [0.8, 0.2] }
    const both = restoreLayout(saved, () => true)
    expect(both.sizes).toEqual([0.8, 0.2])
    invariants(both)

    const one = restoreLayout(saved, (p) => p === 'a.md')
    expect(one.panes).toEqual(['a.md'])
    expect(one.sizes).toBeUndefined()
    invariants(one)
  })

  it('exports a minimum wide enough to still be a text column', () => {
    // The clamp itself lives at the drag (only the caller knows how wide a pixel
    // is), but the NUMBER is the model's — it rests on the same judgement
    // MAX_PANES does, and a divider that let a pane below it would undo that cap.
    expect(MIN_PANE_PX).toBeGreaterThanOrEqual(300)
  })
})

describe('splitting two tabs against each other', () => {
  it('puts the tab you dropped ONTO on the left and the dragged one on its right', () => {
    // The same left-to-right rule as Cmd/Ctrl+\: what you were reading stays
    // put and the arrival comes in beside it.
    const l = splitWith(opened('a.md', 'b.md', 'c.md'), 'a.md', 'b.md')
    expect(l.panes).toEqual(['a.md', 'b.md'])
    expect(activePath(l)).toBe('b.md')
    expect(l.tabs).toEqual(['a.md', 'b.md', 'c.md']) // the strip order is untouched
    invariants(l)
  })

  it('opens a tab that was not on screen, without disturbing the strip order', () => {
    const l = splitWith(opened('a.md', 'b.md', 'c.md'), 'c.md', 'a.md')
    expect(l.panes).toEqual(['c.md', 'a.md'])
    expect(l.tabs).toEqual(['a.md', 'b.md', 'c.md'])
    invariants(l)
  })

  it('reorders the columns when both notes are already on screen', () => {
    // b.md | a.md, dropped so that a.md leads: nothing opens or closes, the two
    // columns simply trade places.
    const two = splitAt(opened('a.md', 'b.md'), 'a.md', 0) // a.md | b.md
    const l = splitWith(two, 'b.md', 'a.md')
    expect(l.panes).toEqual(['b.md', 'a.md'])
    expect(l.tabs).toHaveLength(2)
    invariants(l)
  })

  it('is a no-op on itself — one note cannot fill both halves', () => {
    const l = opened('a.md', 'b.md')
    expect(splitWith(l, 'a.md', 'a.md')).toBe(l)
  })

  it('refuses as a whole at the pane cap rather than moving the target alone', () => {
    // Three columns already, and d.md has no column to arrive in. The earlier
    // shape of this would have left c.md pulled into the focused pane with
    // nothing beside it — a rearrangement nobody asked for.
    const three = threeCols()
    const l = { ...three, tabs: [...three.tabs, 'd.md'] }
    expect(splitWith(l, 'a.md', 'd.md')).toBe(l)
  })

  it('still splits at the cap when the dragged note is already a column', () => {
    // Nothing new has to fit: c.md just moves to sit beside a.md.
    const l = splitWith(threeCols(), 'a.md', 'c.md')
    expect(l.panes).toEqual(['a.md', 'c.md', 'b.md'])
    invariants(l)
  })

  it('splits a single pane in two', () => {
    const l = splitWith(opened('a.md', 'b.md'), 'b.md', 'a.md')
    expect(l.panes).toEqual(['b.md', 'a.md'])
    expect(paneSizes(l)).toEqual([0.5, 0.5])
    invariants(l)
  })
})

describe('the strip when notes are sharing the screen', () => {
  it('collapses the panes into one item, at the leftmost member position', () => {
    // a.md | b.md on screen, c.md open behind them. `opened` leaves the strip
    // as a,b,c and splitAt puts a.md back on screen beside b.md.
    const l = splitAt(opened('a.md', 'b.md', 'c.md'), 'a.md', 0)
    expect(l.panes).toEqual(['a.md', 'c.md'])
    expect(stripGroups(l)).toEqual([['a.md', 'c.md'], ['b.md']])
  })

  it('reads the group in PANE order, not strip order', () => {
    // The point of the group is to show the arrangement on screen, so a split
    // whose columns were swapped reads swapped in the strip too.
    const l = nudgePane(splitAt(opened('a.md', 'b.md', 'c.md'), 'a.md', 0), 'a.md', 1)
    expect(l.panes).toEqual(['c.md', 'a.md'])
    expect(stripGroups(l)[0]).toEqual(['c.md', 'a.md'])
  })

  it('groups nothing when one note is on screen', () => {
    const l = opened('a.md', 'b.md')
    expect(stripGroups(l)).toEqual([['a.md'], ['b.md']])
  })

  it('includes the blank tab as a segment — it is a column like any other', () => {
    const l = splitBlank(opened('a.md'))
    expect(stripGroups(l)).toEqual([['a.md', BLANK]])
  })

  it('takes one note out of the split without closing it', () => {
    const l = takeOutOfSplit(threeCols(), 'b.md')
    expect(l.panes).toEqual(['a.md', 'c.md'])
    expect(l.tabs).toContain('b.md') // still open, just not on screen
    invariants(l)
  })

  it('taking the blank "Select a note" column out leaves no blank tab behind', () => {
    // bug scan 2026-12-07, item 23: closePane never tidied, so a ghost "Select a note" tab stayed
    const l = takeOutOfSplit(splitBlank(opened('a.md')), BLANK)
    expect(l.panes).toEqual(['a.md'])
    expect(l.tabs).not.toContain(BLANK)
    invariants(l)
  })

  it('refuses to take the last note out — there would be nothing on screen', () => {
    const l = opened('a.md', 'b.md')
    expect(takeOutOfSplit(l, 'b.md')).toBe(l)
    expect(takeOutOfSplit(threeCols(), 'nope.md')).toEqual(threeCols())
  })

  it('splits them all apart down to the FOCUSED column', () => {
    const three = { ...threeCols(), focus: 1 }
    const l = ungroupPanes(three)
    expect(l.panes).toEqual(['b.md'])
    expect(l.tabs).toHaveLength(3) // nothing closed
    expect(l.sizes).toBeUndefined()
    invariants(l)
  })

  it('retires the blank when splitting apart leaves it with no column', () => {
    const l = ungroupPanes(splitBlank(opened('a.md')))
    expect(l.panes).toEqual(['a.md'])
    expect(l.tabs).not.toContain(BLANK)
    invariants(l)
  })

  it('drags the whole group along the strip as one block, in pane order', () => {
    // strip a,b,c with a.md | c.md on screen; drop the group before b.md.
    const l = splitAt(opened('a.md', 'b.md', 'c.md'), 'a.md', 0)
    const moved = moveGroup(l, 'b.md')
    expect(moved.tabs).toEqual(['a.md', 'c.md', 'b.md'])
    expect(moveGroup(l, null).tabs).toEqual(['b.md', 'a.md', 'c.md'])
    invariants(moved)
  })

  it('is a no-op dropped inside itself, or with one column', () => {
    const l = splitAt(opened('a.md', 'b.md', 'c.md'), 'a.md', 0)
    expect(moveGroup(l, 'c.md')).toBe(l) // c.md is in the group
    const one = opened('a.md', 'b.md')
    expect(moveGroup(one, 'a.md')).toBe(one)
  })
})

describe('a split is the user\'s arrangement (parked splits)', () => {
  it('Cmd/Ctrl+click in a split opens a tab behind it and leaves every column alone', () => {
    const l = addTab(twoCols(), 'c.md')
    expect(l.panes).toEqual(['a.md', 'b.md'])
    expect(l.tabs).toEqual(['a.md', 'b.md', 'c.md'])
    invariants(l)
  })

  it('Cmd/Ctrl+click with one note on screen shows the new note, the old one staying open', () => {
    const l = addTab(opened('a.md'), 'b.md')
    expect(l.panes).toEqual(['b.md'])
    expect(l.tabs).toEqual(['a.md', 'b.md'])
    invariants(l)
  })

  it('a link opened behind (Cmd/Ctrl+click) leaves the screen exactly as it was', () => {
    const one = addBackgroundTab(opened('a.md'), 'b.md')
    expect(one.panes).toEqual(['a.md'])
    expect(one.tabs).toEqual(['a.md', 'b.md'])
    invariants(one)
    const split = addBackgroundTab(twoCols(), 'c.md')
    expect(split.panes).toEqual(['a.md', 'b.md'])
    expect(split.tabs).toEqual(['a.md', 'b.md', 'c.md'])
    invariants(split)
  })

  it('a link opened behind does nothing when the note is already open', () => {
    const l = twoCols()
    expect(addBackgroundTab(l, 'a.md')).toBe(l)
    const behind = addBackgroundTab(l, 'c.md')
    expect(addBackgroundTab(behind, 'c.md')).toBe(behind)
  })

  it('clicking a tab never closes the one you were on', () => {
    // It used to go through the sidebar's replace rule and close it.
    const l = showTab(opened('a.md', 'b.md'), 'a.md')
    expect(l.panes).toEqual(['a.md'])
    expect(l.tabs).toEqual(['a.md', 'b.md'])
    invariants(l)
  })

  it('a note opened from a split lands in the tab right after the split', () => {
    const base = addTab(twoCols(), 'z.md') // a | b on screen, z behind
    const l = replaceActive(base, 'c.md')
    expect(l.tabs).toEqual(['a.md', 'b.md', 'c.md', 'z.md'])
    expect(l.panes).toEqual(['c.md'])
    invariants(l)
  })

  it('clicking a parked split brings it back as it was — columns, widths and focus', () => {
    const split = { ...resizePanes(twoCols(), 1, 3, 1), focus: 1 }
    const away = showTab(addTab(split, 'c.md'), 'c.md')
    expect(away.panes).toEqual(['c.md'])
    const back = showTab(away, 'a.md')
    expect(back.panes).toEqual(['a.md', 'b.md'])
    expect(back.sizes).toEqual(split.sizes)
    expect(back.focus).toBe(0) // the column you clicked
    expect(back.tabs).toContain('c.md') // the note you were on stays open
    expect(back.parked).toBeUndefined()
    invariants(back)
  })

  it('going from one split to another parks the first', () => {
    const one = addTab(addTab(twoCols(), 'c.md'), 'd.md') // a | b, c and d behind
    const away = showTab(one, 'c.md')
    const two = splitAt(away, 'd.md', 1) // c | d on screen, a | b parked
    const back = showTab(two, 'b.md')
    expect(back.panes).toEqual(['a.md', 'b.md'])
    expect(back.parked).toEqual([{ panes: ['c.md', 'd.md'], focus: 1, sizes: undefined }])
    invariants(back)
  })

  it('closing a column\'s tab closes the column — nothing is pulled in to fill it', () => {
    const l = closeTab(addTab(threeCols(), 'd.md'), 'b.md')
    expect(l.panes).toEqual(['a.md', 'c.md'])
    expect(l.tabs).toContain('d.md')
    invariants(l)
  })

  it('closing the split\'s first note leaves the rest where the joined tab was', () => {
    // a | b on screen, x open between them in the strip. The joined tab is drawn
    // at a's place, so b must take that place rather than jump past x.
    const l = moveTab(addTab(twoCols(), 'x.md'), 'x.md', 'b.md')
    expect(stripGroups(l)).toEqual([['a.md', 'b.md'], ['x.md']])
    const one = closeTab(l, 'a.md')
    expect(one.tabs).toEqual(['b.md', 'x.md'])
    expect(one.panes).toEqual(['b.md'])
    invariants(one)
    const three = moveTab(addTab(threeCols(), 'x.md'), 'x.md', 'b.md') // a | b | c, x after a
    const two = closeTab(three, 'a.md')
    expect(stripGroups(two)).toEqual([['b.md', 'c.md'], ['x.md']])
    invariants(two)
    // Any other member closing leaves the strip's order alone.
    expect(closeTab(l, 'b.md').tabs).toEqual(['a.md', 'x.md'])
  })

  it('closing a column keeps what is left of the split in its place too', () => {
    // The column's own x: the note stays open as a tab of its own, and the
    // rest of the split sits straight after it rather than past x.
    const l = moveTab(addTab(twoCols(), 'x.md'), 'x.md', 'b.md') // a | b, x between
    const left = closePane(l, 0)
    expect(left.tabs).toEqual(['a.md', 'b.md', 'x.md'])
    expect(left.panes).toEqual(['b.md'])
    invariants(left)
    // Closing any other column leaves the strip's order alone.
    expect(closePane(l, 1).tabs).toEqual(['a.md', 'x.md', 'b.md'])
  })

  it('the same for a parked split', () => {
    const l = moveTab(addTab(twoCols(), 'x.md'), 'x.md', 'b.md')
    const away = showTab(addTab(l, 'z.md'), 'z.md') // a | b parked
    expect(stripGroups(away)).toEqual([['a.md', 'b.md'], ['x.md'], ['z.md']])
    const one = closeTab(away, 'a.md')
    expect(one.tabs).toEqual(['b.md', 'x.md', 'z.md'])
    expect(one.parked).toBeUndefined()
    invariants(one)
  })

  it('closing the last loose note brings a parked split back rather than splitting it up', () => {
    const away = showTab(addTab(twoCols(), 'c.md'), 'c.md') // c alone, a | b parked
    const l = closeTab(away, 'c.md')
    expect(l.panes).toEqual(['a.md', 'b.md'])
    expect(l.parked).toBeUndefined()
    invariants(l)
  })

  it('closing a note in a parked split shrinks it, and a split of one comes apart', () => {
    const away = showTab(addTab(threeCols(), 'd.md'), 'd.md') // a | b | c parked
    const two = closeTab(away, 'b.md')
    expect(two.parked?.[0].panes).toEqual(['a.md', 'c.md'])
    invariants(two)
    const none = closeTab(two, 'a.md')
    expect(none.parked).toBeUndefined()
    expect(none.tabs).toEqual(['c.md', 'd.md'])
    invariants(none)
  })

  it('the + in a split opens a blank on its own; the blank is never parked', () => {
    const l = newBlankTab(addTab(twoCols(), 'c.md'))
    expect(l.panes).toEqual([BLANK])
    expect(l.tabs).toEqual(['a.md', 'b.md', 'c.md', BLANK]) // at the end, by the +
    expect(l.parked?.[0].panes).toEqual(['a.md', 'b.md'])
    invariants(l)
    // a split with a blank column parks without it
    const withBlank = splitBlank(twoCols()) // a | blank | b (beside the focused a)
    const off = showTab(addTab(withBlank, 'c.md'), 'c.md')
    // (the blank was focused, so the tab filled it instead — see the blank rule)
    expect(off.panes).toEqual(['a.md', 'c.md', 'b.md'])
    const away = replaceActive(addTab({ ...off, focus: 0 }, 'd.md'), 'd.md')
    expect(away.parked?.[0].panes).toEqual(['a.md', 'c.md', 'b.md'])
    invariants(away)
  })

  it('draws each parked split as one joined tab at its leftmost member', () => {
    const away = showTab(addTab(twoCols(), 'c.md'), 'c.md')
    expect(stripGroups(away)).toEqual([['a.md', 'b.md'], ['c.md']])
  })

  it('taking a note out of, or ungrouping, a parked split leaves ordinary tabs', () => {
    const away = showTab(addTab(threeCols(), 'd.md'), 'd.md')
    expect(takeOutOfSplit(away, 'c.md').parked?.[0].panes).toEqual(['a.md', 'b.md'])
    const apart = ungroupPanes(away, 'a.md')
    expect(apart.parked).toBeUndefined()
    expect(apart.panes).toEqual(['d.md'])
    invariants(apart)
  })

  it('follows a rename into a parked split', () => {
    const away = showTab(addTab(twoCols(), 'c.md'), 'c.md')
    expect(renamePath(away, 'a.md', 'x.md').parked?.[0].panes).toEqual(['x.md', 'b.md'])
  })

  it('restores parked splits from a saved session, dropping any that no longer hold', () => {
    const exists = (p: string): boolean => p !== 'gone.md'
    const l = restoreLayout(
      {
        tabs: ['a.md', 'b.md', 'c.md', 'd.md', 'gone.md'],
        panes: ['c.md'],
        focus: 0,
        parked: [
          { panes: ['a.md', 'b.md'], focus: 1, sizes: [0.7, 0.3] },
          { panes: ['d.md', 'gone.md'], focus: 0 }, // one member left: not a split
          { panes: ['c.md', 'a.md'], focus: 0 } // both already claimed
        ]
      },
      exists
    )
    expect(l.parked).toEqual([{ panes: ['a.md', 'b.md'], focus: 1, sizes: [0.7, 0.3] }])
    invariants(l)
  })

  it('dragging a parked split along the strip moves it as one block', () => {
    const away = showTab(addTab(addTab(twoCols(), 'c.md'), 'd.md'), 'c.md') // tabs a b c d
    const moved = moveGroup(away, null, ['a.md', 'b.md'])
    expect(moved.tabs).toEqual(['c.md', 'd.md', 'a.md', 'b.md'])
    invariants(moved)
  })
})

describe('a split you stepped out of stays one joined tab (bug scan 2026-10-27)', () => {
  // a | c shown, b open; clicking b's tab parks the split as one joined tab.
  const parkedSplit = (): TabLayout => showTab(splitAt(opened('a.md', 'b.md', 'c.md'), 'a.md', 0), 'b.md')

  it('is set up parked', () => {
    expect(parkedSplit().parked?.[0].panes).toEqual(['a.md', 'c.md'])
  })
  const moves: [string, (l: TabLayout) => TabLayout][] = [
    ['a sidebar click on another note', (l) => replaceActive(l, 'd.md')],
    ['opening a note', (l) => openTab(l, 'd.md')],
    ['Cmd/Ctrl+click (new tab)', (l) => addTab(l, 'd.md')],
    ['Cmd+number to a lone tab', (l) => selectTab(openTab(l, 'd.md'), 0)],
    ['Ctrl+Tab', (l) => cycle(openTab(l, 'd.md'), 1)],
    ['a tab dropped on a column', (l) => showInPane(openTab(l, 'd.md'), 'e.md', 0)],
    ['the + button', (l) => newBlankTab(l)]
  ]
  for (const [what, move] of moves) {
    it(`survives ${what}`, () => {
      const l = move(parkedSplit())
      const all = [l.panes, ...(l.parked ?? []).map((g) => g.panes)]
      expect(all).toContainEqual(['a.md', 'c.md'])
      invariants(l)
    })
  }
})

// Bug scan 2026-11-19, item 11: Alt+click on a link to a note already on screen
// split it in again — moving it over yours, or closing a column.
describe('openBesideLayout — Alt+click on a link', () => {
  it('a note in another column just gets the focus', () => {
    const l: TabLayout = { tabs: ['A', 'B', 'C'], panes: ['A', 'B', 'C'], focus: 0 }
    const r = openBesideLayout(l, 'C')
    expect(r.panes).toEqual(['A', 'B', 'C'])
    expect(r.focus).toBe(2)
  })
  it('a link to the note you are in changes nothing (a heading link)', () => {
    const l: TabLayout = { tabs: ['A', 'B'], panes: ['A'], focus: 0 }
    expect(openBesideLayout(l, 'A').panes).toEqual(['A'])
  })
  it('two columns, link to the other one: no swap', () => {
    const l: TabLayout = { tabs: ['A', 'B'], panes: ['A', 'B'], focus: 1 }
    const r = openBesideLayout(l, 'A')
    expect(r.panes).toEqual(['A', 'B'])
    expect(r.focus).toBe(0)
  })
  it('a note not on screen still opens beside', () => {
    const l: TabLayout = { tabs: ['A'], panes: ['A'], focus: 0 }
    expect(openBesideLayout(l, 'Z').panes).toEqual(['A', 'Z'])
  })
})

// Bug scan 2026-11-19, item 12: dragging one note of a split onto another tab's
// middle put the target in the FOCUSED column, throwing a different note out.
describe('splitWith — dragging a piece of the split on screen', () => {
  it('the same result whichever column has the focus, and nobody is thrown out', () => {
    const a: TabLayout = { tabs: ['X', 'D', 'T'], panes: ['X', 'D'], focus: 0 }
    const b: TabLayout = { ...a, focus: 1 }
    expect(splitWith(a, 'T', 'D').panes).toEqual(['X', 'T', 'D'])
    expect(splitWith(b, 'T', 'D').panes).toEqual(['X', 'T', 'D'])
    expect(splitWith(a, 'T', 'D').focus).toBe(2)
  })
  it('three columns already: refused rather than throwing one out', () => {
    const l: TabLayout = { tabs: ['X', 'D', 'Y', 'T'], panes: ['X', 'D', 'Y'], focus: 0 }
    expect(splitWith(l, 'T', 'D')).toBe(l)
  })
  it('two notes both on screen still just rearrange (unchanged)', () => {
    const l: TabLayout = { tabs: ['X', 'D'], panes: ['X', 'D'], focus: 0 }
    expect(splitWith(l, 'X', 'D').panes).toEqual(['X', 'D'])
  })
})

// Bug scan 2026-11-19, item 19: a lone note dragged onto its own column's edge
// pulled a member of a PARKED split on screen — it then sat in two joined tabs.
describe('splitAt — a lone note onto its own edge, with a parked split', () => {
  const parked: TabLayout = { tabs: ['A', 'B', 'C'], panes: ['C'], focus: 0, parked: [{ panes: ['A', 'B'], focus: 0 }] }
  it('does not pull a member of the parked split out', () => {
    expect(splitAt(parked, 'C', 1)).toBe(parked)
  })
  it('takes a free tab when there is one', () => {
    const l: TabLayout = { ...parked, tabs: ['A', 'B', 'C', 'D'] }
    expect(splitAt(l, 'C', 1).panes).toEqual(['D', 'C'])
  })
})

// Bug scan 2026-11-19, item 22: the note on screen gone at relaunch, the joined
// tab came back as separate tabs.
describe('restoreLayout — the on-screen note gone, a joined tab parked', () => {
  it('the parked split comes back on screen whole', () => {
    const saved = { tabs: ['A', 'B', 'C'], panes: ['C'], focus: 0, parked: [{ panes: ['A', 'B'], focus: 0 }] }
    const l = restoreLayout(saved, (p) => p !== 'C')
    expect(l.panes).toEqual(['A', 'B'])
  })
  it('a free tab is shown instead, and the parked split is kept', () => {
    const saved = { tabs: ['A', 'B', 'C', 'D'], panes: ['C'], focus: 0, parked: [{ panes: ['A', 'B'], focus: 0 }] }
    const l = restoreLayout(saved, (p) => p !== 'C')
    expect(l.panes).toEqual(['D'])
    expect(l.parked?.[0].panes).toEqual(['A', 'B'])
  })
})

// 2026-11-20 (seen fixing item 12): a tab NOT on screen dropped on another tab
// that isn't either, while a split shows, replaced the focused column.
describe('splitWith — two tabs off screen, a split on screen', () => {
  it('parks the split whole and shows the two together', () => {
    const l: TabLayout = { tabs: ['X', 'Y', 'T', 'D'], panes: ['X', 'Y'], focus: 0 }
    const r = splitWith(l, 'T', 'D')
    expect(r.panes).toEqual(['T', 'D'])
    expect(r.parked?.map((g) => g.panes)).toEqual([['X', 'Y']])
  })
  it('with one note on screen it is unchanged: the target takes the screen, the dragged beside it', () => {
    const l: TabLayout = { tabs: ['A', 'T', 'D'], panes: ['A'], focus: 0 }
    expect(splitWith(l, 'T', 'D').panes).toEqual(['T', 'D'])
  })
})

// Bug scan 2026-12-07, item 14: a chart opened from a note in a split sets the split aside; its
// Split button then pulled the note out of it and left the other note loose. Reuben: it brings
// the split back with the chart beside it.
describe('a split you stepped out of comes back whole', () => {
  const N = 'Biology/Cells.md'
  const X = 'Biology/Notes.md'
  const C = `${N}::chart/0`
  it('a chart tab’s Split brings the split back with the chart on its right', () => {
    let l: TabLayout = { tabs: [N, X], panes: [N, X], focus: 0 }
    l = showTab(l, C) // opening the chart from Cells sets Cells | Notes aside
    expect(l.parked?.[0].panes).toEqual([N, X])
    const next = chartBesideNote(l, N, C)
    expect(next.panes).toEqual([N, X, C])
    expect(next.focus).toBe(2)
    expect(next.parked ?? []).toEqual([])
    expect(next.tabs).toEqual(expect.arrayContaining([N, X, C]))
  })
  it('the split’s own order and widths are kept; Notes | Cells gets the chart on the right too', () => {
    let l: TabLayout = { tabs: [X, N], panes: [X, N], focus: 1, sizes: [0.3, 0.7] }
    l = showTab(l, C)
    const next = chartBesideNote(l, N, C)
    expect(next.panes).toEqual([X, N, C])
    expect(next.sizes?.length ?? 3).toBe(3)
  })
  it('a set-aside split of three has no room: refused, nothing moves', () => {
    const l: TabLayout = { tabs: [N, X, 'C.md', C], panes: [C], focus: 0, parked: [{ panes: [N, X, 'C.md'], focus: 0 }] }
    expect(chartBesideNote(l, N, C)).toBe(l)
  })
  it('a chart whose note is on screen still goes beside it, as before', () => {
    const l: TabLayout = { tabs: [N, C], panes: [C], focus: 0 }
    expect(chartBesideNote(l, N, C).panes).toEqual([N, C])
  })
  it('Alt+click a link to a note in a set-aside split brings that split back', () => {
    const l: TabLayout = { tabs: ['A.md', N, X], panes: ['A.md'], focus: 0, parked: [{ panes: [N, X], focus: 1 }] }
    const next = openBesideLayout(l, N)
    expect(next.panes).toEqual([N, X])
    expect(next.panes[next.focus]).toBe(N)
  })
})
