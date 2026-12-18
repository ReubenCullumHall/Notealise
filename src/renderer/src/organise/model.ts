// Pure derivation for the sidebar's organisation layer: it merges the file tree
// (the source of truth) with workspace.json (order / pins / archive) into the
// lists each view renders. No fs, no DOM — that keeps the ordering rules in one
// testable place instead of scattered through the row renderers.

import type { TreeNode } from '../../../shared/types'
import type { EntryMeta, Workspace } from '../../../shared/workspace'
import { isSelfOrDescendant } from '../../../shared/workspace'
import { pickAutoColor } from '../../../shared/color'
import type { ArchiveSortId } from '../../../shared/settings'
import { userLocale } from '../intl'

export const NO_META: EntryMeta = {}

export const metaOf = (ws: Workspace, path: string): EntryMeta => ws.entries[path] ?? NO_META

/** Archiving a folder carries its whole subtree by inheritance — only the folder
 *  the user dropped is flagged, so restoring it puts the branch back intact. */
export function isArchived(ws: Workspace, path: string): boolean {
  for (const [key, meta] of Object.entries(ws.entries)) {
    if (meta.archived && isSelfOrDescendant(path, key)) return true
  }
  return false
}

/** A row's colour, and where it came from. `own` is false when the row has no
 *  colour of its own and is showing an ancestor's. */
export interface RowColor {
  hex: string
  own: boolean
  /** the path the colour is stored on — the row itself, or the ancestor it was
   *  inherited from. What the picker names when it says where a colour is set. */
  from: string
}

/**
 * What colour a row paints in.
 *
 * NEAREST coloured ancestor wins, unlike `isArchived` just above, where ANY
 * flagged ancestor is enough. The difference is deliberate: archive is a yes/no
 * that can only be turned on, so "any" is the same as "nearest", but two
 * colours in one branch are a real disagreement — colouring `Revision` blue and
 * `Revision/Physics` green has to mean the physics notes are green. Walking up
 * from the row rather than scanning every entry also makes this O(depth)
 * instead of O(entries) per row, which matters: it runs for every visible row
 * on every sidebar render.
 */
export function colorOf(ws: Workspace, path: string, inherit = true): RowColor | null {
  const own = ws.entries[path]?.color
  if (own) return { hex: own, own: true, from: path }
  if (!inherit) return null
  let p = path
  for (;;) {
    const i = p.lastIndexOf('/')
    if (i === -1) return null
    p = p.slice(0, i)
    const hex = ws.entries[p]?.color
    if (hex) return { hex, own: false, from: p }
  }
}

/** The colours already in use by the immediate children of `dir` — what
 *  `pickAutoColor` avoids repeating so a new folder doesn't come out the same
 *  colour as the one above it. */
export function siblingColors(ws: Workspace, dir: string): string[] {
  const prefix = dir ? dir + '/' : ''
  const out: string[] = []
  for (const [key, meta] of Object.entries(ws.entries)) {
    if (!meta.color) continue
    if (!key.startsWith(prefix)) continue
    if (key.slice(prefix.length).includes('/')) continue // a grandchild, not a sibling
    out.push(meta.color)
  }
  return out
}

/**
 * Colours for every folder under `nodes` that hasn't got one — what switching
 * "colour new folders automatically" ON applies to the folders you already have.
 * Returns a `path -> hex` plan rather than writing, so the caller can do it in
 * one round trip and so the rules below are testable without a vault.
 *
 * Three of them, each learned from the alternative looking wrong:
 *  1. **A folder with its own colour is never touched.** The setting is about
 *     folders you have not decided about; overwriting a deliberate choice
 *     because a switch was flipped elsewhere is not something a toggle may do.
 *  2. **Colours already assigned in THIS pass count as taken.** Without that,
 *     every folder in a parent sees the same "used" set and the whole level
 *     comes out one colour — the exact thing auto-colour exists to prevent.
 *  3. **Notes are skipped.** They inherit their folder's colour; colouring each
 *     one individually is what makes a sidebar loud rather than legible.
 */
export function autoColorPlan(
  nodes: TreeNode[],
  ws: Workspace,
  palette: readonly string[],
  /** the folder `nodes` are the children of — '' for the vault root */
  rootDir = '',
  rand: () => number = Math.random
): Record<string, string> {
  const plan: Record<string, string> = {}
  if (!palette.length) return plan

  const walk = (list: TreeNode[], dir: string): void => {
    // What this level has already spoken for. It starts from the colours on
    // disk and grows as this pass hands them out, which is rule 2: reading the
    // used-set once per level would show every sibling the same answer and
    // paint the whole level one colour.
    const used = [...siblingColors(ws, dir)]
    for (const n of list) {
      if (n.type !== 'dir') continue
      if (!ws.entries[n.path]?.color) {
        const hex = pickAutoColor(palette, used, rand)
        if (hex) {
          plan[n.path] = hex
          used.push(hex)
        }
      }
      if (n.children) walk(n.children, n.path)
    }
  }
  walk(nodes, rootDir)
  return plan
}

/** The archived entries that are the *top* of their branch — the only ones the
 *  archive view lists, since everything under them came along for the ride. */
export function archivedRoots(ws: Workspace): string[] {
  const flagged = Object.entries(ws.entries)
    .filter(([, m]) => m.archived)
    .map(([p]) => p)
  return flagged.filter((p) => !flagged.some((other) => other !== p && isSelfOrDescendant(p, other)))
}

/** Sort one level of siblings. `freeArrange` off puts folders above notes (the
 *  familiar default); on, they share one sequence and can interleave.
 *
 *  Two memories (Reuben, 2026-12-18): `order` is the Mix-on arrangement and
 *  `sortedOrder` the Mix-off one (folders, then notes). Rearranging with Mix off
 *  changes only `sortedOrder`, so turning Mix back on brings the mixed order back
 *  as it was. A level never rearranged with Mix off has no `sortedOrder` and
 *  sorts by `order` within each kind, as it always did. */
export function sortSiblings(
  nodes: TreeNode[],
  ws: Workspace,
  freeArrange: boolean
): TreeNode[] {
  const MAX = Number.MAX_SAFE_INTEGER
  const withOrder = nodes.map((n) => {
    const m = metaOf(ws, n.path)
    return { node: n, order: m.order ?? MAX, sorted: freeArrange ? MAX : (m.sortedOrder ?? MAX) }
  })
  withOrder.sort((a, b) => {
    if (!freeArrange && a.node.type !== b.node.type) return a.node.type === 'dir' ? -1 : 1
    if (a.sorted !== b.sorted) return a.sorted - b.sorted
    if (a.order !== b.order) return a.order - b.order
    return a.node.name.localeCompare(b.node.name)
  })
  return withOrder.map((x) => x.node)
}

/** What to save after one level changed (a drop, a new note, a copy, Put back), keeping
 *  both memories right (`sortSiblings`). `next` is the whole level, top to bottom, as it
 *  should now SHOW in the mode it is in; `arrived` are the entries new to this level.
 *
 *  - The mode you are in saves `next`.
 *  - The other mode keeps its own arrangement; only the arrivals are fitted into it,
 *    each just after the nearest entry above it in `next` that it can sit after (any
 *    entry for the Mix-on order; one of its own kind for Mix-off), or at the top
 *    (of its kind) when there is none. So a note made at the top of the notes with Mix
 *    off sits just under the folders once Mix is on — it never jumps above them.
 *  Null for a memory that needn't be written. */
export function levelOrders(
  nodes: TreeNode[],
  ws: Workspace,
  freeArrange: boolean,
  next: string[],
  arrived: string[]
): { order: string[] | null; sortedOrder: string[] | null } {
  const isDir = new Map(nodes.map((n) => [n.path, n.type === 'dir']))
  const fresh = new Set(arrived)
  const fitInto = (base: string[], sameKind: boolean): string[] => {
    const out = [...base]
    for (const p of next) {
      if (!fresh.has(p)) continue
      const before = next.slice(0, next.indexOf(p)).reverse()
      const anchor = before.find((q) => out.includes(q) && (!sameKind || isDir.get(q) === isDir.get(p)))
      let at: number
      if (anchor !== undefined) at = out.indexOf(anchor) + 1
      else if (!sameKind) at = 0
      else {
        // top of its own kind in a folders-first list
        const first = out.findIndex((q) => isDir.get(q) === isDir.get(p))
        at = first !== -1 ? first : isDir.get(p) ? 0 : out.length
      }
      out.splice(at, 0, p)
    }
    return out
  }
  const others = nodes.filter((n) => !fresh.has(n.path))
  if (freeArrange) {
    // Mix off has a memory only once this level was arranged with Mix off.
    const hasSorted = nodes.some((n) => metaOf(ws, n.path).sortedOrder !== undefined)
    return {
      order: next,
      sortedOrder: hasSorted && arrived.length ? fitInto(sortSiblings(others, ws, false).map((n) => n.path), true) : null
    }
  }
  return {
    order: arrived.length ? fitInto(sortSiblings(others, ws, true).map((n) => n.path), false) : null,
    sortedOrder: next
  }
}

/** Split one level of siblings into entries recently landed here via a
 *  cross-space drag (`EntryMeta.movedAt`) and everything else. The caller
 *  renders `moved` first, under a small "Moved" divider, then `rest` in the
 *  ordinary sort — a cross-space drop is blind (the destination wasn't the
 *  list the user was looking at when they let go), so alphabetical or
 *  free-arrange order would bury it instead of prompting a decision.
 *  Most-recently-moved first among themselves; `rest` keeps `sortSiblings`'s
 *  own rules untouched. */
export function splitMoved(
  nodes: TreeNode[],
  ws: Workspace,
  freeArrange: boolean
): { moved: TreeNode[]; rest: TreeNode[] } {
  const moved: TreeNode[] = []
  const rest: TreeNode[] = []
  for (const n of nodes) {
    if (metaOf(ws, n.path).movedAt) moved.push(n)
    else rest.push(n)
  }
  moved.sort((a, b) => (metaOf(ws, b.path).movedAt ?? 0) - (metaOf(ws, a.path).movedAt ?? 0))
  return { moved, rest: sortSiblings(rest, ws, freeArrange) }
}

/** Hide anything archived (or inside an archived branch) from the notes view. */
export function withoutArchived(nodes: TreeNode[], ws: Workspace): TreeNode[] {
  const out: TreeNode[] = []
  for (const n of nodes) {
    if (isArchived(ws, n.path)) continue
    out.push(n.children ? { ...n, children: withoutArchived(n.children, ws) } : n)
  }
  return out
}

/** Pinned entries hoisted into the Pinned section. An item inside a pinned folder
 *  is not hoisted separately — it is already visible under its parent. */
export function pinnedRoots(nodes: TreeNode[], ws: Workspace): TreeNode[] {
  const found: TreeNode[] = []
  const walk = (list: TreeNode[]): void => {
    for (const n of list) {
      if (metaOf(ws, n.path).pinned) {
        found.push(n)
        continue // don't descend: its children travel with it
      }
      if (n.children) walk(n.children)
    }
  }
  walk(nodes)
  return found
}

/** The Pinned section's own order (Reuben, 2026-12-15: pins couldn't be rearranged).
 *  Pins you have dragged sort by `pinOrder`; any without one come after them, in the
 *  order they always had. "Mix notes and folders freely" off keeps folders first, as
 *  it does at every level of the notes list. */
export function sortPinned(nodes: TreeNode[], ws: Workspace, freeArrange: boolean): TreeNode[] {
  const base = sortSiblings(nodes, ws, freeArrange)
  const MAX = Number.MAX_SAFE_INTEGER
  const rank = (n: TreeNode): number => metaOf(ws, n.path).pinOrder ?? MAX
  // Mix off has its own memory here too (`sortedPinOrder`, like `sortedOrder`).
  const sorted = (n: TreeNode): number => (freeArrange ? MAX : (metaOf(ws, n.path).sortedPinOrder ?? MAX))
  return base
    .map((node, i) => ({ node, i }))
    .sort((a, b) => {
      if (!freeArrange && a.node.type !== b.node.type) return a.node.type === 'dir' ? -1 : 1
      return sorted(a.node) - sorted(b.node) || rank(a.node) - rank(b.node) || a.i - b.i
    })
    .map((x) => x.node)
}

/** The Pinned section after `carry` is let go at a line beside `anchor`: every pin's
 *  new place, top to bottom. What was carried keeps its own order among itself. */
export function pinnedAfterDrop(shown: string[], carry: string[], anchor: string, after: boolean): string[] {
  const moving = new Set(carry)
  const rest = shown.filter((p) => !moving.has(p))
  const ordered = [...shown.filter((p) => moving.has(p)), ...carry.filter((p) => !shown.includes(p))]
  let at = rest.indexOf(anchor)
  if (at < 0) at = rest.length
  else if (after) at += 1
  // Dropped on its own line (the anchor is one of the carried): it stays where it is.
  if (moving.has(anchor)) {
    const before = shown.slice(0, shown.indexOf(anchor)).filter((p) => !moving.has(p))
    at = before.length
  }
  return [...rest.slice(0, at), ...ordered, ...rest.slice(at)]
}

/** Paths of the entries shown in the Pinned section, so the main tree can skip
 *  them and they don't appear twice. */
export function pinnedPathSet(nodes: TreeNode[], ws: Workspace): Set<string> {
  return new Set(pinnedRoots(nodes, ws).map((n) => n.path))
}

/** Drop the hoisted-pinned entries from the ordinary tree. */
export function withoutPinned(nodes: TreeNode[], hoisted: Set<string>): TreeNode[] {
  const out: TreeNode[] = []
  for (const n of nodes) {
    if (hoisted.has(n.path)) continue
    out.push(n.children ? { ...n, children: withoutPinned(n.children, hoisted) } : n)
  }
  return out
}

/** Every document (PDF, Word, Excel… — shared/docs.ts) under `nodes`, flattened. */
export function flattenDocs(nodes: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = []
  const walk = (list: TreeNode[]): void => {
    for (const n of list) {
      if (n.type === 'doc') out.push(n)
      else if (n.children) walk(n.children)
    }
  }
  walk(nodes)
  return out
}

/** Every note under `nodes`, flattened. */
export function flattenNotes(nodes: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = []
  const walk = (list: TreeNode[]): void => {
    for (const n of list) {
      if (n.type === 'file') out.push(n)
      else if (n.children) walk(n.children)
    }
  }
  walk(nodes)
  return out
}

/** The tree with one note's second line and edited time brought up to date, after the
 *  window has just saved it.
 *
 *  Main's walk of the vault is what normally supplies both, and the app's own saves are
 *  (rightly) not echoed back by the folder watcher — so a note you had typed in kept its
 *  old line, and its old "edited" time, until something else reloaded the list (app check
 *  2026-11-09). Every branch the note is NOT in comes back as the same object, so only
 *  what shows that note is redrawn; and the tree itself comes back as it was when the
 *  note isn't in it, or nothing about it differs. */
export function withNoteSaved(
  nodes: TreeNode[],
  path: string,
  preview: string | undefined,
  updatedAt: number
): TreeNode[] {
  let changed = false
  const next = nodes.map((n) => {
    if (n.type === 'file') {
      if (n.path !== path || (n.preview === preview && n.updatedAt === updatedAt)) return n
      changed = true
      return { ...n, preview, updatedAt }
    }
    // Only a folder the note sits under can hold it.
    if (!n.children || !path.startsWith(n.path + '/')) return n
    const children = withNoteSaved(n.children, path, preview, updatedAt)
    if (children === n.children) return n
    changed = true
    return { ...n, children }
  })
  return changed ? next : nodes
}

/** Find a node anywhere in the tree by its path. */
export function findNode(nodes: TreeNode[], path: string): TreeNode | null {
  for (const n of nodes) {
    if (n.path === path) return n
    if (n.children) {
      const hit = findNode(n.children, path)
      if (hit) return hit
    }
  }
  return null
}

/** The archive's sort is a *view*, never a rewrite of stored order — sorting A–Z
 *  must not change where things land when restored. 'custom' hands the top of
 *  the archive back to the drag order every space has (2026-10-08, when the
 *  archive became a place you can arrange like a space). */
// The ids live in shared/settings.ts, because the choice is saved there.
export type ArchiveSort = ArchiveSortId

export const ARCHIVE_SORTS: { id: ArchiveSort; label: string; short: string }[] = [
  { id: 'recent', label: 'Recently archived', short: 'Recent' },
  { id: 'oldest', label: 'Oldest first', short: 'Oldest' },
  { id: 'az', label: 'Title A–Z', short: 'A–Z' },
  { id: 'za', label: 'Title Z–A', short: 'Z–A' },
  { id: 'custom', label: 'Custom order (drag to arrange)', short: 'Custom' }
]

const stripMd = (s: string): string => (s.toLowerCase().endsWith('.md') ? s.slice(0, -3) : s)
export const labelOf = (n: TreeNode): string => (n.type === 'dir' ? n.name : stripMd(n.name))

/** Relative-day stamp for the archive/bin subtitle ("Today", "Yesterday", or a
 *  short date). Intl formatting proper is a later settings feature — legacy's
 *  own archive/bin rows don't read the Formatting settings either (see
 *  legacy/src/App.jsx:68), they're a fixed absolute date; this stays as-is. */
export function onDate(ms: number | undefined): string | null {
  if (!ms) return null
  const d = new Date(ms)
  const today = new Date()
  const days = Math.floor(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() -
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) /
      86400000
  )
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  // The year once it isn't this one: the archive is long-term storage, and
  // "29 Sept" on something put away two years ago reads as last month.
  return d.toLocaleDateString(userLocale, {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {})
  })
}

/** How long a note goes unedited before it asks "Want to archive?". */
export const ARCHIVE_ASK_MONTHS = 3

/** `months` calendar months before `now`, on the same day of the month — or the
 *  month's last day when it is shorter (31 May less 3 months is 28/29 Feb). */
export function monthsBefore(now: number, months: number): number {
  const d = new Date(now)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() - months)
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return d.getTime()
}

/** Does this sidebar row ask "Want to archive?" from its six-dot handle (Reuben,
 *  2026-10-26)? A note — not a folder — that hasn't been edited for over
 *  ARCHIVE_ASK_MONTHS. Never a pinned note (a favourite is in use by
 *  definition), never one you answered "Never ask me this again", and never
 *  one whose filesystem keeps no edit time. `since` is the day the note's space
 *  was imported (`importedSince`): an import keeps each note's old edit date,
 *  so the clock starts at the later of the two (Reuben, 2026-10-31). Where the
 *  archive's own rows are drawn the question is simply not asked (TreeView
 *  gets no `askArchive`). */
export function asksToArchive(node: TreeNode, meta: EntryMeta, now: number, since = 0): boolean {
  if (node.type !== 'file' || !node.path.toLowerCase().endsWith('.md')) return false
  if (meta.pinned || meta.keepOutOfArchive || !node.updatedAt) return false
  return Math.max(node.updatedAt, since) < monthsBefore(now, ARCHIVE_ASK_MONTHS)
}

/** The month a row went into the archive, as its heading reads ("October 2026"),
 *  or "Earlier" for one with no archive date (put there by hand). */
export function monthLabel(archivedAt: number | undefined): string {
  if (!archivedAt) return 'Earlier'
  return new Date(archivedAt).toLocaleDateString(userLocale, { month: 'long', year: 'numeric' })
}

/** The latest import day stamped on any folder above this path (0 for none). */
export function importedSince(ws: Workspace, path: string): number {
  const parts = path.split('/')
  let at = 0
  for (let i = 1; i < parts.length; i++) {
    at = Math.max(at, metaOf(ws, parts.slice(0, i).join('/')).importedAt ?? 0)
  }
  return at
}

export function sortArchived(nodes: TreeNode[], ws: Workspace, sort: ArchiveSort): TreeNode[] {
  if (sort === 'custom') return nodes
  const at = (n: TreeNode): number => metaOf(ws, n.path).archivedAt ?? 0
  return [...nodes].sort((a, b) => {
    if (sort === 'recent') return at(b) - at(a)
    if (sort === 'oldest') return at(a) - at(b)
    if (sort === 'az') return labelOf(a).localeCompare(labelOf(b))
    return labelOf(b).localeCompare(labelOf(a))
  })
}

