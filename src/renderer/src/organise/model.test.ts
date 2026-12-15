import { describe, expect, it } from 'vitest'
import type { TreeNode } from '../../../shared/types'
import type { Workspace } from '../../../shared/workspace'
import { AWKWARD_NAMES } from '../../../shared/awkwardNames'
import {
  asksToArchive,
  importedSince,
  monthLabel,
  monthsBefore,
  archivedRoots,
  autoColorPlan,
  colorOf,
  isArchived,
  pinnedAfterDrop,
  pinnedRoots,
  sortPinned,
  siblingColors,
  sortArchived,
  sortSiblings,
  splitMoved,
  withNoteSaved,
  withoutArchived
} from './model'

// The rules these cover are the ones a user notices immediately when they break:
// an archived folder's children reappearing, a pinned note showing up twice, or
// the sidebar order changing on its own.

const file = (path: string): TreeNode => ({ name: path.split('/').pop()!, path, type: 'file' })
const dir = (path: string, children: TreeNode[] = []): TreeNode => ({
  name: path.split('/').pop()!,
  path,
  type: 'dir',
  children
})
const ws = (entries: Workspace['entries']): Workspace => ({ entries, trash: [], recovery: [] })

describe('isArchived', () => {
  it('inherits down the tree, so a folder carries its subtree', () => {
    const w = ws({ work: { archived: true } })
    expect(isArchived(w, 'work')).toBe(true)
    expect(isArchived(w, 'work/deep/note.md')).toBe(true)
    expect(isArchived(w, 'personal/note.md')).toBe(false)
  })

  it('does not leak across similarly-named siblings', () => {
    const w = ws({ work: { archived: true } })
    expect(isArchived(w, 'workshop/note.md')).toBe(false)
  })

  it('treats archived:false as not archived', () => {
    expect(isArchived(ws({ work: { archived: false } }), 'work')).toBe(false)
  })
})

describe('archivedRoots', () => {
  it('lists only the top of each archived branch', () => {
    // both flagged, but the child came along for the ride — listing it too would
    // show the same thing twice in the archive view
    const w = ws({ work: { archived: true }, 'work/sub': { archived: true } })
    expect(archivedRoots(w)).toEqual(['work'])
  })

  it('keeps independent branches', () => {
    const w = ws({ work: { archived: true }, personal: { archived: true } })
    expect(archivedRoots(w).sort()).toEqual(['personal', 'work'])
  })
})

describe('withoutArchived', () => {
  it('removes archived entries at every depth', () => {
    const tree = [dir('work', [file('work/a.md')]), file('b.md'), file('c.md')]
    const out = withoutArchived(tree, ws({ work: { archived: true }, 'c.md': { archived: true } }))
    expect(out.map((n) => n.path)).toEqual(['b.md'])
  })

  it('keeps a folder but drops its archived child', () => {
    const tree = [dir('work', [file('work/a.md'), file('work/b.md')])]
    const out = withoutArchived(tree, ws({ 'work/a.md': { archived: true } }))
    expect(out[0].children!.map((n) => n.path)).toEqual(['work/b.md'])
  })
})

describe('sortSiblings', () => {
  const nodes = [file('b.md'), dir('zed'), file('a.md'), dir('alpha')]

  it('puts folders first, then alphabetical, when free-arrange is off', () => {
    expect(sortSiblings(nodes, ws({}), false).map((n) => n.path)).toEqual([
      'alpha',
      'zed',
      'a.md',
      'b.md'
    ])
  })

  it('lets notes and folders interleave when free-arrange is on', () => {
    const w = ws({ 'b.md': { order: 0 }, zed: { order: 1 }, 'a.md': { order: 2 } })
    expect(sortSiblings(nodes, w, true).map((n) => n.path)).toEqual([
      'b.md',
      'zed',
      'a.md',
      'alpha' // no order -> sorts last
    ])
  })

  it('respects explicit order within a type when free-arrange is off', () => {
    const w = ws({ 'b.md': { order: 0 }, 'a.md': { order: 1 } })
    expect(sortSiblings([file('a.md'), file('b.md')], w, false).map((n) => n.path)).toEqual([
      'b.md',
      'a.md'
    ])
  })

  it('does not mutate the input array', () => {
    const input = [file('b.md'), file('a.md')]
    const before = input.map((n) => n.path)
    sortSiblings(input, ws({}), false)
    expect(input.map((n) => n.path)).toEqual(before)
  })
})

describe('splitMoved', () => {
  const nodes = [file('b.md'), dir('zed'), file('a.md'), dir('alpha')]

  it('leaves an untouched level entirely in rest, ordinarily sorted', () => {
    const { moved, rest } = splitMoved(nodes, ws({}), false)
    expect(moved).toEqual([])
    expect(rest.map((n) => n.path)).toEqual(['alpha', 'zed', 'a.md', 'b.md'])
  })

  it('pulls moved entries out of rest and into their own group', () => {
    const w = ws({ 'a.md': { movedAt: 1 } })
    const { moved, rest } = splitMoved(nodes, w, false)
    expect(moved.map((n) => n.path)).toEqual(['a.md'])
    expect(rest.map((n) => n.path)).toEqual(['alpha', 'zed', 'b.md'])
  })

  it('orders the moved group most-recent first, regardless of type', () => {
    const w = ws({ 'b.md': { movedAt: 100 }, alpha: { movedAt: 200 }, zed: { movedAt: 150 } })
    const { moved } = splitMoved(nodes, w, false)
    expect(moved.map((n) => n.path)).toEqual(['alpha', 'zed', 'b.md'])
  })

  it('rest still respects free-arrange for whatever is left', () => {
    const w = ws({
      'a.md': { movedAt: 1 },
      'b.md': { order: 0 },
      zed: { order: 1 }
    })
    const { rest } = splitMoved(nodes, w, true)
    expect(rest.map((n) => n.path)).toEqual(['b.md', 'zed', 'alpha'])
  })
})

describe('pinnedRoots', () => {
  it('does not descend into a pinned folder', () => {
    // the child is already visible under its pinned parent; hoisting it too
    // would show it twice
    const tree = [dir('work', [file('work/a.md')])]
    const w = ws({ work: { pinned: true }, 'work/a.md': { pinned: true } })
    expect(pinnedRoots(tree, w).map((n) => n.path)).toEqual(['work'])
  })

  it('finds pinned entries nested inside unpinned folders', () => {
    const tree = [dir('work', [dir('work/sub', [file('work/sub/a.md')])])]
    const w = ws({ 'work/sub/a.md': { pinned: true } })
    expect(pinnedRoots(tree, w).map((n) => n.path)).toEqual(['work/sub/a.md'])
  })
})

// Reuben, 2026-12-15: "can't rearrange pinned notes". The pins come from different
// folders, so their place in Pinned is its own number, not their place in their folder.
describe('sortPinned', () => {
  const names = (n: TreeNode[]): string[] => n.map((x) => x.path)
  it('keeps the old order until a pin has been dragged', () => {
    const pins = [file('b/Zed.md'), file('a/Apple.md')]
    const w = ws({ 'b/Zed.md': { pinned: true, order: 0 }, 'a/Apple.md': { pinned: true, order: 5 } })
    expect(names(sortPinned(pins, w, true))).toEqual(names(sortSiblings(pins, w, true)))
  })
  it('follows the dragged order, whatever each pin\'s place in its own folder', () => {
    const pins = [file('b/Zed.md'), file('a/Apple.md'), file('c/Mid.md')]
    const w = ws({
      'b/Zed.md': { pinned: true, order: 0, pinOrder: 2 },
      'a/Apple.md': { pinned: true, order: 9, pinOrder: 0 },
      'c/Mid.md': { pinned: true, order: 1, pinOrder: 1 }
    })
    expect(names(sortPinned(pins, w, true))).toEqual(['a/Apple.md', 'c/Mid.md', 'b/Zed.md'])
  })
  it('puts a pin with no place yet at the bottom', () => {
    const pins = [file('New.md'), file('Old.md')]
    const w = ws({ 'New.md': { pinned: true, order: 0 }, 'Old.md': { pinned: true, order: 1, pinOrder: 0 } })
    expect(names(sortPinned(pins, w, true))).toEqual(['Old.md', 'New.md'])
  })
  it('keeps folders first when "Mix notes and folders freely" is off', () => {
    const pins = [file('Note.md'), dir('Work')]
    const w = ws({ 'Note.md': { pinned: true, pinOrder: 0 }, Work: { pinned: true, pinOrder: 1 } })
    expect(names(sortPinned(pins, w, false))).toEqual(['Work', 'Note.md'])
    expect(names(sortPinned(pins, w, true))).toEqual(['Note.md', 'Work'])
  })
})

describe('pinnedAfterDrop', () => {
  it('moves a pin above another', () => {
    expect(pinnedAfterDrop(['A', 'B', 'C'], ['C'], 'A', false)).toEqual(['C', 'A', 'B'])
  })
  it('moves a pin below another', () => {
    expect(pinnedAfterDrop(['A', 'B', 'C'], ['A'], 'B', true)).toEqual(['B', 'A', 'C'])
  })
  it('a note from the notes list joins at the line', () => {
    expect(pinnedAfterDrop(['A', 'B'], ['X'], 'B', false)).toEqual(['A', 'X', 'B'])
  })
  it('let go on its own line, it stays put', () => {
    expect(pinnedAfterDrop(['A', 'B', 'C'], ['B'], 'B', true)).toEqual(['A', 'B', 'C'])
  })
  it('several carried keep their own order', () => {
    expect(pinnedAfterDrop(['A', 'B', 'C', 'D'], ['D', 'B'], 'A', false)).toEqual(['B', 'D', 'A', 'C'])
  })
})

describe('colorOf', () => {
  it('prefers the row’s own colour over anything above it', () => {
    const w = ws({ work: { color: '#111111' }, 'work/a.md': { color: '#222222' } })
    expect(colorOf(w, 'work/a.md')).toEqual({ hex: '#222222', own: true, from: 'work/a.md' })
  })

  it('takes the NEAREST coloured ancestor, not just any', () => {
    // This is the one place it deliberately differs from isArchived, where any
    // flagged ancestor is enough. Archive is a flag that can only be turned on,
    // so "any" and "nearest" agree; two colours in one branch are a real
    // disagreement, and colouring a subfolder has to beat its parent or
    // recolouring one subject inside a space would silently do nothing.
    const w = ws({ work: { color: '#111111' }, 'work/sub': { color: '#333333' } })
    expect(colorOf(w, 'work/sub/deep/a.md')).toEqual({
      hex: '#333333',
      own: false,
      from: 'work/sub'
    })
  })

  it('reports where an inherited colour came from', () => {
    // The picker names it ("inheriting from work"), so a user can tell whether
    // clearing this row will leave it grey or fall back to its folder.
    const w = ws({ work: { color: '#111111' } })
    expect(colorOf(w, 'work/a.md')).toEqual({ hex: '#111111', own: false, from: 'work' })
  })

  it('returns nothing when inheritance is off and the row has no colour', () => {
    const w = ws({ work: { color: '#111111' } })
    expect(colorOf(w, 'work/a.md', false)).toBeNull()
    // …but the folder that HAS the colour still shows it. "Off" turns off
    // inheritance, not colour.
    expect(colorOf(w, 'work', false)).toEqual({ hex: '#111111', own: true, from: 'work' })
  })

  it('does not leak across similarly-named siblings', () => {
    // Same trap isSelfOrDescendant exists to avoid: "workshop" is not inside
    // "work", and a prefix comparison would say it was.
    expect(colorOf(ws({ work: { color: '#111111' } }), 'workshop/a.md')).toBeNull()
  })

  it('returns nothing for an uncoloured vault', () => {
    expect(colorOf(ws({ work: { pinned: true } }), 'work/a.md')).toBeNull()
  })
})

describe('siblingColors', () => {
  const w = ws({
    physics: { color: '#111111' },
    maths: { color: '#222222' },
    'physics/waves': { color: '#333333' },
    english: { pinned: true }
  })

  it('lists only the immediate children of the folder', () => {
    // Grandchildren must not count: auto-colour is trying to keep a new folder
    // distinct from the rows it will sit NEXT TO, not from everything under it.
    expect(siblingColors(w, '').sort()).toEqual(['#111111', '#222222'])
    expect(siblingColors(w, 'physics')).toEqual(['#333333'])
  })

  it('skips entries that have no colour', () => {
    expect(siblingColors(w, '')).not.toContain(undefined)
  })

  it('is empty for a folder whose children are uncoloured', () => {
    expect(siblingColors(w, 'maths')).toEqual([])
  })
})

describe('autoColorPlan', () => {
  const palette = ['#aa0000', '#00bb00', '#0000cc']

  it('gives every uncoloured folder a colour and leaves notes alone', () => {
    // Notes inherit their folder's colour. Colouring them individually is what
    // turns a legible sidebar into a loud one, so the plan must never name one.
    const tree = [dir('a', [file('a/x.md')]), dir('b'), file('loose.md')]
    const plan = autoColorPlan(tree, ws({}), palette)
    expect(Object.keys(plan).sort()).toEqual(['a', 'b'])
  })

  it('never overwrites a colour that was chosen by hand', () => {
    // The whole risk of a backfill: a switch flipped on one page silently
    // repainting decisions made on another.
    const tree = [dir('a'), dir('b')]
    const plan = autoColorPlan(tree, ws({ a: { color: '#123456' } }), palette)
    expect(plan.a).toBeUndefined()
    expect(plan.b).toBeDefined()
  })

  it('gives siblings different colours', () => {
    // The bug this guards: reading the used-set once per level shows every
    // sibling the same answer, and the whole level comes out one colour —
    // exactly what auto-colour exists to prevent. Fixed rand() so a pass only
    // succeeds if the used-set really grows as it goes.
    const tree = [dir('a'), dir('b'), dir('c')]
    const plan = autoColorPlan(tree, ws({}), palette, '', () => 0)
    expect(new Set(Object.values(plan)).size).toBe(3)
  })

  it('counts a hand-coloured sibling as taken', () => {
    const tree = [dir('a'), dir('b')]
    const plan = autoColorPlan(tree, ws({ a: { color: '#aa0000' } }), palette, '', () => 0)
    expect(plan.b).not.toBe('#aa0000')
  })

  it('descends into subfolders, scoping siblings to each level', () => {
    // A child may reuse a colour its uncle has — they are never seen side by
    // side. Only true siblings have to differ.
    const tree = [dir('a', [dir('a/one'), dir('a/two')])]
    const plan = autoColorPlan(tree, ws({}), palette, '', () => 0)
    expect(Object.keys(plan).sort()).toEqual(['a', 'a/one', 'a/two'])
    expect(plan['a/one']).not.toBe(plan['a/two'])
  })

  it('scopes the top level to rootDir, so one space does not see another', () => {
    // Called with a space's children and that space's folder. Passing '' would
    // make a space's folders avoid colours used by every OTHER space's folders.
    const tree = [dir('sp/one'), dir('sp/two')]
    const plan = autoColorPlan(tree, ws({ other: { color: '#aa0000' } }), palette, 'sp', () => 0)
    expect(Object.values(plan)).toContain('#aa0000')
  })

  it('plans nothing when the palette is empty', () => {
    // There is nothing to assign, and inventing a colour would be the app
    // deciding something it was not asked to decide.
    expect(autoColorPlan([dir('a')], ws({}), [])).toEqual({})
  })
})

describe('sortArchived', () => {
  const tree = [file('a.md'), file('b.md'), file('c.md')]
  const w = ws({
    'a.md': { archivedAt: 300 },
    'b.md': { archivedAt: 100 },
    'c.md': { archivedAt: 200 }
  })

  it('sorts newest first for "recent"', () => {
    expect(sortArchived(tree, w, 'recent').map((n) => n.path)).toEqual(['a.md', 'c.md', 'b.md'])
  })

  it('sorts oldest first for "oldest"', () => {
    expect(sortArchived(tree, w, 'oldest').map((n) => n.path)).toEqual(['b.md', 'c.md', 'a.md'])
  })

  it('sorts by title without the .md extension', () => {
    expect(sortArchived(tree, w, 'az').map((n) => n.path)).toEqual(['a.md', 'b.md', 'c.md'])
    expect(sortArchived(tree, w, 'za').map((n) => n.path)).toEqual(['c.md', 'b.md', 'a.md'])
  })

  it("is a view only — it never mutates the caller's list", () => {
    const input = [file('a.md'), file('b.md')]
    sortArchived(input, w, 'za')
    expect(input.map((n) => n.path)).toEqual(['a.md', 'b.md'])
  })
})

// "Want to archive?" (Reuben, 2026-10-26): a note not edited for over three
// months asks from its six-dot handle.
describe('monthLabel', () => {
  it('names the month a row went in, or "Earlier" with no date', () => {
    expect(monthLabel(new Date(2026, 9, 31, 12).getTime())).toMatch(/2026/)
    expect(monthLabel(new Date(2026, 9, 1).getTime())).toBe(monthLabel(new Date(2026, 9, 31).getTime()))
    expect(monthLabel(new Date(2026, 9, 1).getTime())).not.toBe(monthLabel(new Date(2026, 8, 30).getTime()))
    expect(monthLabel(undefined)).toBe('Earlier')
  })
})

describe('asksToArchive', () => {
  const now = new Date(2026, 9, 26, 12).getTime() // 26 Oct 2026, noon
  const note = (updatedAt?: number): TreeNode => ({ ...file('Revision/Waves.md'), updatedAt })
  const day = 86400000

  it('asks once a note has gone more than three months unedited', () => {
    expect(asksToArchive(note(new Date(2026, 6, 25).getTime()), {}, now)).toBe(true)
    expect(asksToArchive(note(new Date(2026, 6, 27).getTime()), {}, now)).toBe(false)
    expect(asksToArchive(note(now - day), {}, now)).toBe(false)
  })

  it('never asks about a folder, a pinned note, one told "never", or one with no edit time', () => {
    const old = new Date(2025, 0, 1).getTime()
    expect(asksToArchive({ ...dir('Revision'), updatedAt: old }, {}, now)).toBe(false)
    expect(asksToArchive(note(old), { pinned: true }, now)).toBe(false)
    expect(asksToArchive(note(old), { keepOutOfArchive: true }, now)).toBe(false)
    expect(asksToArchive(note(undefined), {}, now)).toBe(false)
    expect(asksToArchive({ ...file('Revision/photo.png'), updatedAt: old }, {}, now)).toBe(false)
  })

  it('counts from the day its space was imported when that is later than the last edit', () => {
    const old = new Date(2024, 2, 3).getTime()
    expect(asksToArchive(note(old), {}, now, now - day)).toBe(false) // imported yesterday, edited in 2024
    expect(asksToArchive(note(old), {}, now, new Date(2026, 6, 25).getTime())).toBe(true) // 3+ months ago
    expect(asksToArchive(note(old), {}, now, 0)).toBe(true) // no import day: the edit date alone
  })

  it('finds the import day on any folder above a note', () => {
    const w = ws({ 'Imported': { importedAt: 500 }, 'Imported/Deep': { importedAt: 900 } })
    expect(importedSince(w, 'Imported/Deep/x.md')).toBe(900)
    expect(importedSince(w, 'Imported/y.md')).toBe(500)
    expect(importedSince(w, 'Other/z.md')).toBe(0)
    expect(importedSince(w, 'Imported')).toBe(0) // the folder itself isn't "above" itself
  })

  it('counts calendar months, and a short month ends on its last day', () => {
    expect(new Date(monthsBefore(new Date(2026, 4, 31, 9).getTime(), 3)).getDate()).toBe(28) // 31 May → 28 Feb
    expect(new Date(monthsBefore(new Date(2026, 4, 31, 9).getTime(), 3)).getMonth()).toBe(1)
    expect(new Date(monthsBefore(new Date(2026, 0, 15, 9).getTime(), 3)).getFullYear()).toBe(2025) // Jan → Oct last year
    expect(new Date(monthsBefore(new Date(2026, 0, 15, 9).getTime(), 3)).getMonth()).toBe(9)
  })
})

describe('withNoteSaved — a row brought up to date after the window saves its note', () => {
  const tree = (): TreeNode[] => [
    dir('Bio', [file('Bio/Old.md')]),
    dir('Biology', [dir('Biology/Topic 1', [{ ...file('Biology/Topic 1/Cells.md'), preview: 'old words', updatedAt: 1 }]), file('Biology/Loose.md')]),
    { ...file('Top.md'), preview: 'top', updatedAt: 1 }
  ]
  const find = (nodes: TreeNode[], path: string): TreeNode | undefined => {
    for (const n of nodes) {
      if (n.path === path) return n
      const deeper = n.children ? find(n.children, path) : undefined
      if (deeper) return deeper
    }
    return undefined
  }

  it('gives the note its new second line and edited time', () => {
    const next = withNoteSaved(tree(), 'Biology/Topic 1/Cells.md', 'fresh words', 99)
    expect(find(next, 'Biology/Topic 1/Cells.md')).toMatchObject({ preview: 'fresh words', updatedAt: 99 })
  })

  it('a note at the top of the vault too', () => {
    expect(find(withNoteSaved(tree(), 'Top.md', 'new top', 5), 'Top.md')).toMatchObject({ preview: 'new top', updatedAt: 5 })
  })

  it('an emptied note loses its line (the row then says "Empty note")', () => {
    const next = withNoteSaved(tree(), 'Top.md', undefined, 5)
    expect(find(next, 'Top.md')!.preview).toBeUndefined()
  })

  it('hands back every branch the note is not in as the SAME object', () => {
    const before = tree()
    const next = withNoteSaved(before, 'Biology/Topic 1/Cells.md', 'fresh words', 99)
    expect(next).not.toBe(before)
    expect(next[0]).toBe(before[0]) // "Bio" — a folder whose name merely starts the same
    expect(next[2]).toBe(before[2]) // the loose note
    expect(find(next, 'Biology/Loose.md')).toBe(find(before, 'Biology/Loose.md'))
    expect(next[1]).not.toBe(before[1]) // the folders on the way down are new…
    expect(find(next, 'Biology/Topic 1')).not.toBe(find(before, 'Biology/Topic 1'))
  })

  it('hands back the tree itself when nothing differs, or the note is not in it', () => {
    const before = tree()
    expect(withNoteSaved(before, 'Biology/Topic 1/Cells.md', 'old words', 1)).toBe(before)
    expect(withNoteSaved(before, 'Biology/Topic 1/Gone.md', 'x', 2)).toBe(before)
    expect(withNoteSaved(before, 'Nowhere/At all.md', 'x', 2)).toBe(before)
  })

  it('never touches the tree it was given', () => {
    const before = tree()
    const copy = JSON.stringify(before)
    withNoteSaved(before, 'Biology/Topic 1/Cells.md', 'fresh words', 99)
    expect(JSON.stringify(before)).toBe(copy)
  })
})

describe('withNoteSaved with the names people really use', () => {
  // one note per awkward name, each inside a folder of the same awkward name
  const tree: TreeNode[] = AWKWARD_NAMES.map((name) => dir(name, [{ ...file(`${name}/${name}.md`), preview: 'old', updatedAt: 1 }]))

  it.each(AWKWARD_NAMES.map((n) => [n]))('brings %j up to date, and only it', (name) => {
    const path = `${name}/${name}.md`
    const next = withNoteSaved(tree, path, 'fresh', 2)
    const changed = next.flatMap((d) => d.children ?? []).filter((n) => n.preview === 'fresh')
    expect(changed.map((n) => n.path)).toEqual([path])
    // every other folder — the other spelling of "Café" among them — is the same object
    next.forEach((d, i) => {
      if (d.path !== name) expect(d).toBe(tree[i])
    })
  })
})

