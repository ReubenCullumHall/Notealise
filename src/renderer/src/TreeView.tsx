import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { TreeNode } from '../../shared/types'
import type { Workspace } from '../../shared/workspace'
import type { ColorStyle } from '../../shared/settings'
import { inkOn, rgbChannels } from '../../shared/color'
import { Icon } from './icons'
import { docLabel, docViewOf } from '../../shared/docs'
import { formatSize } from './docs/size'
import { asksToArchive, colorOf, findNode, importedSince, labelOf, metaOf, monthLabel, onDate, pinnedAfterDrop, sortPinned, sortSiblings, splitMoved } from './organise/model'
import { DRAG_NOTE } from './tabs/island'
import { clearEndLine } from './organise/endLine'
import { landMissedDrop, offerDrop, useClearWhenPointerLeaves, withdrawDrop } from './dragLeaveGuard'
import { UNREADABLE_FOLDER, UNREADABLE_FOLDER_TIP } from './folderUnreadable'
import { anyDeleted, anyDropped, pendingCreated, takeCreated, takeDropped, wasDeleted } from './organise/arrivals'
import { BOUNCE, BOUNCE_MS, BOUNCE_SOFT, SOFT_Y1, bounceAt, motionOn } from './tabs/tabStyles'
import { HOLD_TO_OPEN_MS, carryLabel } from './dragHold'
import { blockDropTarget, subscribeBlockDrop } from './organise/blockDrop'

// The sidebar tree. Ported from the legacy prototype's row renderers
// (legacy/src/App.jsx:521-722) so the two apps render the same sidebar: two-line
// note rows, folder rows with a chevron and child count, a grip handle that
// doubles as the multi-select toggle, drag-to-reorder with insertion lines, and
// hover actions. Row metrics live in app.css (.tree-row & co) so they own the
// density variables outright — see CLAUDE.md rule 8.

/** Which list a row belongs to; the shelf views are read-only. */
export type RowMode = 'tree' | 'pinned' | 'archive' | 'search'

/** Where a drop would land relative to the hovered row. */
type Hint =
  | { kind: 'into'; path: string }
  | { kind: 'sibling'; path: string; after: boolean }
  | null

export interface Selection {
  paths: Set<string>
}

export interface TreeActions {
  /** `newTab` — Cmd/Ctrl+click: open beside what's already open instead of
   *  replacing it. A plain click behaves as it always has. */
  onOpen: (path: string, newTab?: boolean) => void
  /** `targets` is what a colour or a bin action should act on: Sidebar widens
   *  it to the whole selection when the right-clicked row is part of one, and
   *  leaves it undefined otherwise. TreeView itself only ever reports the row
   *  it was clicked on — it does not build the menu. */
  onContext: (e: React.MouseEvent, node: TreeNode | null, targets?: string[]) => void
  /** Move entries into `toDir`, optionally positioned around `anchor`. */
  /** `unpin`: the drop was into the main list, so a pinned item dragged there leaves Pinned. */
  onMove: (paths: string[], toDir: string, anchor: string | null, after: boolean, unpin?: boolean) => void
  onTogglePin: (paths: string[], pinned: boolean) => void
  /** Pinned only: something was let go at a line between the pinned entries. `order` is
   *  the whole section top to bottom after the drop — anything in it not pinned yet is
   *  pinned there. `mixed`: the pins in the order "Mix notes and folders freely" ON shows. */
  onPinAt?: (order: string[], mixed?: string[]) => void
  /** Files dragged in from outside the app (Finder, Explorer) and let go on the list: copied
   *  into `toDir`, at the line (`anchor`/`after`, as `onMove`). Left out where a list takes no
   *  files. */
  onDropFiles?: (files: File[], toDir: string, anchor: string | null, after: boolean, folders?: string[]) => void
  onTrash: (paths: string[]) => void
  onRestore: (paths: string[]) => void
  onNewNoteIn: (dir: string) => void
  onNewFolderIn: (dir: string) => void
  onRename: (node: TreeNode) => void
  /** Open the colour picker for these rows, anchored to `at`. The popover
   *  itself lives in App, not here: there are four TreeViews on screen and a
   *  per-instance one could put two pickers up at once — the same reason
   *  HoverCard and ContextMenu are single and portalled.
   *
   *  No row calls this any more (2026-09-05): the swatch left the hover
   *  actions, and the two ways in are the row's context menu and the
   *  selection bar. It stays on `TreeActions` because Sidebar builds both of
   *  those out of the same action bag. */
  onPickColor: (paths: string[], at: { left: number; top: number; bottom: number }) => void
}

interface Props extends TreeActions {
  nodes: TreeNode[]
  workspace: Workspace
  openPath: string | null
  freeArrange: boolean
  /** where an entry's colour is painted — the grip, or the whole row */
  colorStyle: ColorStyle
  /** whether an uncoloured row shows its nearest coloured ancestor's colour */
  colorInherit: boolean
  /** turn a coloured row's opacity down once it's nested — same hue, just
   *  painted more quietly. Off by default (see shared/settings.ts). */
  colorFadeNested: boolean
  mode: RowMode
  selection: Selection
  onSelectionChange: (next: Selection) => void
  /** lifted so the whole sidebar knows a drag is in progress (drop zones appear) */
  dragging: string[] | null
  onDragging: (paths: string[] | null) => void
  /** '' = vault root — the drop target for empty background. */
  rootDir?: string
  /** Which folders are open, owned by Sidebar and shared by all four TreeViews.
   *
   *  This used to be per-instance state XOR'd against `workspace`'s `collapsed`
   *  flag — so membership in the set did not mean "expanded", and the same folder
   *  toggled independently in the pinned tree and the main one. Neither survives
   *  "open this folder and close every other one", which needs one answer for
   *  the whole sidebar. */
  expanded: Set<string>
  onToggleExpand: (path: string) => void
  /** scroll this row into view once, after a reveal from the path bar */
  revealTarget?: string | null
  /** The top level is shown in the order `nodes` arrives in — the archive's
   *  sort (Recently archived, A–Z…) — so it can't be dragged into a new order
   *  there; dropping INTO a folder still works, and so does everything below
   *  the top. */
  sortedTop?: boolean
  /** The archive, sorted by date, with its user's "group by month" on: a small
   *  month heading above the first row of each month. Looking only. */
  monthHeadings?: boolean
  /** Set while this tree is the archive's: what was archived says when and
   *  from where on its second line, and carries a Put back button. */
  archive?: { onPutBack: (paths: string[], at?: { x: number; y: number }) => void }
  /** A note not edited in over 3 months asks "Want to archive?" from its six-dot
   *  handle (`asksToArchive`); clicking the question opens App's pop-up under it.
   *  Left out where the question makes no sense — the archive, the pinned list,
   *  search results. */
  askArchive?: (path: string, at: { x: number; y: number }) => void
}

const parentOf = (p: string): string => {
  const i = p.lastIndexOf('/')
  return i === -1 ? '' : p.slice(0, i)
}

/** Where an archived entry came from, as the folders it sat in: "Revision ›
 *  Physics" for "Revision/Physics/Waves.md", "your vault" for a loose note. */
const placeOf = (archivedFrom: string): string => {
  const dir = parentOf(archivedFrom)
  return dir ? dir.split('/').join(' › ') : 'your vault'
}

/** Indentation is expressed in the density variables, so changing the density
 *  re-indents the tree without React re-measuring anything. */
const padFor = (depth: number): string =>
  `calc(var(--row-pad0) + ${depth} * var(--row-indent))`

/** How far a depth-N row's own BOX is pushed in — as opposed to `padFor`,
 *  which only pads its content. A row's colour/selection paint fills its own
 *  box, so indenting with padding alone left a coloured or selected nested
 *  row's background flush against the sidebar's edge, same as a top-level
 *  one. Splitting the same total offset into `marginFor` (indent, depth>0
 *  only) + a flat `var(--row-pad0)` of padding moves the box itself in,
 *  leaving bare sidebar background in the gutter to its left, while landing
 *  the icon/text at the exact same pixel `padFor` used to. Depth 0 keeps
 *  margin at 0, so top-level rows are pixel-identical to before. */
const marginFor = (depth: number): string | undefined =>
  depth > 0 ? `calc(${depth} * var(--row-indent))` : undefined

/** The "Moved" divider's label — a small caps heading, same voice as
 *  Sidebar's own SECTION_TEXT but kept local since it's rendered mid-tree
 *  (possibly nested inside a folder), not as a page-level section. */
const MOVED_LABEL_CLASS =
  'select-none pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-300'

/** The hover actions (new note, new folder, trash, pin) share ONE plate at the
 *  row's right-hand end — a single surface, no box round each icon.
 *
 *  Hover-only, and it takes no width until then (app.css `.row-acts`: zero wide
 *  at rest, so the name column is exactly as long as it would be with no actions
 *  at all). On hover it takes its own width IN the row and the name and preview
 *  shorten to make room, ending in "…" before it. Nothing runs underneath the
 *  icons, so nothing has to be faded or covered to keep them legible.
 *
 *  Third version: a floating card (v0.3) → no plate, the text faded out under the
 *  icons (2026-09-05, tester feedback: the card "reads as a popup") → this plate
 *  (2026-10-01, Reuben: the faded text behind the icons looks terrible).
 *  `always` actions (a set pin, restore in a shelf view) stay in flow beside it
 *  since they're meant to be visible without hovering. */
const ROW_ACTIONS_CLASS =
  'row-acts flex items-center gap-0.5 opacity-0 pointer-events-none ' +
  'transition-opacity duration-150 group-hover:opacity-100 group-hover:pointer-events-auto ' +
  'focus-within:opacity-100 focus-within:pointer-events-auto'

/** A quiet hover action on a row. `always` keeps it visible (a set pin).
 *  `hoverHide` is for an `always` button that has a twin inside the hover
 *  actions group: it shows the marker at rest and steps aside on hover so the
 *  group's buttons never land on top of it. */
function RowBtn({
  onClick,
  title,
  tone = 'ink',
  always = false,
  hoverHide = false,
  children
}: {
  onClick: (e: React.MouseEvent) => void
  title: string
  tone?: 'ink' | 'brand'
  always?: boolean
  hoverHide?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      data-tip={title}
      aria-label={title}
      className={
        'inline-flex shrink-0 items-center justify-center rounded border-none bg-transparent p-0.5 outline-none transition-colors hover:bg-transparent ' +
        (always
          ? 'opacity-100 ' + (hoverHide ? 'row-rest ' : '')
          : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 ') +
        (tone === 'brand' ? 'text-brand-500 hover:text-ink-900' : 'text-ink-300 hover:text-ink-900')
      }
    >
      {children}
    </button>
  )
}

export function TreeView({
  nodes,
  workspace,
  openPath,
  freeArrange,
  colorStyle,
  colorInherit,
  colorFadeNested,
  mode,
  selection,
  onSelectionChange,
  dragging,
  onDragging,
  rootDir = '',
  expanded,
  onToggleExpand,
  revealTarget,
  sortedTop = false,
  monthHeadings = false,
  archive,
  askArchive,
  onOpen,
  onContext,
  onMove,
  onTogglePin,
  onPinAt,
  onDropFiles,
  onTrash,
  onRestore,
  onNewNoteIn,
  onNewFolderIn,
  onRename
}: Props): React.JSX.Element {
  const [hint, setHintState] = useState<Hint>(null)
  // The line as last shown, readable at once — `dragend` can arrive before
  // React has redrawn, and it must see the same line the user saw.
  const hintRef = useRef<Hint>(null)
  const setHint = (h: Hint): void => {
    hintRef.current = h
    setHintState(h)
    // Over a list now, so not over the empty space under it (Sidebar.tsx).
    if (h) clearEndLine()
    // What a drop Chromium loses would do (dragLeaveGuard.ts).
    const carry = dragging
    if (h && carry) offerDrop(box.current, () => land(carry, h))
    else withdrawDrop(box.current)
  }
  // A drag that ended anywhere takes this list's line with it — the list it
  // ended in gets dragend, the others only see `dragging` go.
  useEffect(() => {
    if (dragging) return
    hintRef.current = null
    setHintState(null)
  }, [dragging])
  const shelved = mode === 'archive'
  const reorders = mode === 'tree'
  // Files dragged in from outside the app (Finder, Explorer). They aren't one of the sidebar's own
  // drags (`dragging` stays null), so this says the line is for them — set on every dragover.
  const carryingFiles = useRef(false)
  const takesFiles = !!onDropFiles && !shelved && !archive
  const filesIn = (e: React.DragEvent): boolean =>
    takesFiles && !dragging && e.dataTransfer.types.includes('Files')
  // A drag from outside can end with nothing at all said to this window — Escape, or let go
  // back in Finder — so its line would stay lit (and a held folder go on to open). Dragovers keep
  // coming while the pointer is over the list, even held still (the HTML rules say at least every
  // 350 ms ± 200); when none has come for a second, the drag has gone. Only the LINE goes: what it
  // pointed at is kept, so a drop that does come still lands there.
  const filesIdle = useRef<ReturnType<typeof setTimeout> | null>(null)
  const filesStillOver = (): void => {
    if (filesIdle.current) clearTimeout(filesIdle.current)
    filesIdle.current = setTimeout(() => {
      filesIdle.current = null
      setHintState(null)
    }, 1000)
  }
  useEffect(() => () => void (filesIdle.current && clearTimeout(filesIdle.current)), [])

  // Hold a drag over a closed folder and it opens, so the drop can go deeper — the same hold the
  // space buttons have (Reuben, 2026-11-19). Armed by the line: the folder lit to take the drop.
  const holdOpen = hint?.kind === 'into' && !expanded.has(hint.path) ? hint.path : null
  useEffect(() => {
    if (!holdOpen || !findNode(nodes, holdOpen)) return
    const t = setTimeout(() => {
      if (hintRef.current?.kind === 'into' && hintRef.current.path === holdOpen) onToggleExpand(holdOpen)
    }, HOLD_TO_OPEN_MS)
    return () => clearTimeout(t)
  }, [holdOpen, nodes, onToggleExpand])

  // A block carried by its six dots over a note row (organise/blockDrop.ts).
  const blockTarget = useSyncExternalStore(subscribeBlockDrop, blockDropTarget)

  const isOpen = (p: string): boolean => expanded.has(p)
  const toggle = onToggleExpand

  // Bring a revealed folder into view. `block: 'nearest'` so a folder already on
  // screen doesn't jump — the reveal is about what is open, not about scrolling
  // for its own sake.
  const revealRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (revealTarget && revealRef.current) {
      revealRef.current.scrollIntoView({ block: 'nearest' })
    }
  }, [revealTarget])

  // ----- selection -----
  //
  // Selecting is a MODE, entered by clicking a row's six-dot grip. The first
  // click is the only one that has to hit the dots: from then on a plain click
  // anywhere on any row adds it to the set or takes it out again, because once
  // you are picking things to bin or archive, "click the thing" is what the
  // hand wants to do — hunting for a 16px target on each subsequent row was the
  // friction that made multi-select not worth using.
  //
  // The mode ends only on Escape or the Clear button in the selection bar
  // (Sidebar.tsx), never by clicking away — an accidental click on the
  // background used to throw away a set you had spent a dozen clicks building.
  const picked = (p: string): boolean => selection.paths.has(p)
  /** True while a selection exists, i.e. while a plain click means "select". */
  const selecting = selection.paths.size > 0
  const toggleSel = (p: string): void => {
    const next = new Set(selection.paths)
    if (next.has(p)) next.delete(p)
    else next.add(p)
    onSelectionChange({ paths: next })
  }
  const clearSel = (): void => onSelectionChange({ paths: new Set() })

  // ----- drag & drop (always on) -----
  const startDrag = (e: React.DragEvent, path: string): void => {
    // Dragging a row that's part of the selection carries the whole selection.
    const carry = picked(path) ? [...selection.paths] : [path]
    onDragging(carry)
    // 'copyMove', not 'move': Option held over a note's text drops a LINK to the note instead of
    // moving it (editor/attachInput.ts), and macOS turns an Option drag into a copy, which a
    // 'move'-only drag refuses outright. Every drop in the sidebar still asks for 'move'.
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setData('text/plain', carry.join('\n'))
    // Several rows: "3 notes" beside the pointer, not a faint copy of the one row you grabbed.
    const label = carryLabel(carry)
    if (label) {
      const tag = document.createElement('div')
      tag.className = 'drag-count'
      const plate = document.createElement('span')
      plate.textContent = label
      tag.appendChild(plate)
      document.body.appendChild(tag)
      e.dataTransfer.setDragImage(tag, 0, 0)
      // The picture is taken during this event; the element can go straight after.
      setTimeout(() => tag.remove(), 0)
    }
    // Named as well as plain, and BOTH are needed. The tree's own drops read
    // `dragging` state and never touch the payload, so this changes nothing
    // here — it is for the tab island, which is a different component and can
    // only ask `dataTransfer.types` whether a drag is meant for it while the
    // pointer is still moving (`tabs/island.ts`).
    e.dataTransfer.setData(DRAG_NOTE, carry.join('\n'))
  }
  const endDrag = (): void => {
    onDragging(null)
    setHint(null)
    clearEndLine()
  }
  /** The drag's end, on the row that was picked up. Chromium sometimes sends no
   *  `drop` at all when the last `dragover` redrew the list (CLAUDE.md, "An HTML
   *  drag that re-renders on its last dragover can lose its drop"), and the row
   *  snapped back to where it was. So a drag let go over anything lit that never
   *  dropped does what that showed — a line in any list, a space button, the bin
   *  (dragLeaveGuard.ts). (Escape over a lit target then keeps the move, as with
   *  the space tabs.) */
  const finishDrag = (e: React.DragEvent): void => {
    // Before endDrag, which withdraws this list's own offer.
    landMissedDrop(e)
    endDrag()
  }

  /** Can the current drag legally land in `dir`? Never into itself or its own
   *  descendant, and never a no-op back into the same parent. */
  const dropOk = (dir: string): boolean => {
    if (!dragging) return carryingFiles.current
    return !dragging.some((p) => dir === p || dir.startsWith(p + '/'))
  }

  const overRow = (e: React.DragEvent, node: TreeNode): void => {
    carryingFiles.current = filesIn(e)
    if (carryingFiles.current) filesStillOver()
    if (!dragging && !carryingFiles.current) return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const next = hintFor(node, (e.clientY - r.top) / r.height)
    if (!next) {
      // Nothing can land on this row (the folder being dragged, or inside it).
      // In the notes list that means no drop — not "to the bottom of the list",
      // which is what falling through to the list behind it used to do.
      // In Pinned it goes on to the section around the list, which pins what is dropped
      // there (Sidebar.tsx) — unless it is files from outside, which Pinned doesn't take.
      if (reorders && !sortedTop) {
        e.stopPropagation()
        setHint(null)
      } else if (mode === 'pinned') {
        if (carryingFiles.current) e.stopPropagation()
        setHint(null)
      }
      return
    }
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = carryingFiles.current ? 'copy' : 'move'
    setHint(next)
  }

  /** The line for a pointer `rel` of the way down `node`'s row (0 = its top edge). */
  const hintFor = (node: TreeNode, rel: number): Hint => {
    if (!dragging && !carryingFiles.current) return null
    // A folder takes items *into* itself in the middle band; the outer thirds
    // reorder around it. A note only ever reorders.
    let next: Hint = null
    // A sorted top level has no drag order to set, so a row there only ever
    // takes things INTO itself (a folder) — never a line above or below it.
    const fixedLevel = sortedTop && parentOf(node.path) === rootDir
    // A row under the "Moved" heading always sits above the ordinary rows,
    // whatever the order says, so a line beside it promised a place nothing can
    // land in (the drop went far down the list — Reuben, 2026-11-18). The line goes
    // to the top of the ordinary rows instead, just under the group: the highest
    // place a drop really lands.
    const inMoved = !!metaOf(workspace, node.path).movedAt
    // Inside a pinned folder the notes and folders rearrange like the notes list
    // (Reuben, 2026-12-04: "you should be able to rearrange notes inside a folder").
    // The pinned entries themselves (the section's own level) still only pin or take
    // a drop into a folder. Pinned shows no "Moved" group, so its first row is plain.
    const inPinnedFolder = mode === 'pinned' && !nodes.some((n) => n.path === node.path)
    // The pinned entries themselves rearrange too (Reuben, 2026-12-15): a line above or
    // below one, for other pins or for something not pinned yet (pinned at the line).
    // Not for what's inside a pinned folder — pinning that on its own would show it twice.
    const pinLine =
      mode === 'pinned' &&
      !inPinnedFolder &&
      !!dragging &&
      !!onPinAt &&
      dragging.every((p) => nodes.some((n) => n.path === p) || !nodes.some((n) => n.type === 'dir' && p.startsWith(n.path + '/')))
    if (node.type === 'dir' && rel > 0.25 && rel < 0.75 && dropOk(node.path)) {
      next = { kind: 'into', path: node.path }
    } else if ((reorders || mode === 'pinned') && node.type === 'dir' && rel >= 0.75 && isOpen(node.path) && node.children?.length && dropOk(node.path)) {
      // An OPEN folder's bottom edge is drawn between it and its first note, so the
      // drop goes there — first inside the folder. "After the folder" put it below
      // everything the folder holds, rows away from the line (2026-11-18).
      // The first ordinary note, even if it is the one being dragged: a line on
      // itself means "stays where it is", which is what that spot is.
      const first = reorders
        ? splitMoved(node.children, workspace, freeArrange).rest[0]
        : sortSiblings(node.children, workspace, freeArrange)[0]
      next = first ? { kind: 'sibling', path: first.path, after: false } : { kind: 'into', path: node.path }
    } else if (reorders && !fixedLevel && inMoved && dropOk(parentOf(node.path))) {
      const dir = parentOf(node.path)
      const level = dir === rootDir ? nodes : (findNode(nodes, dir)?.children ?? [])
      const top = splitMoved(level, workspace, freeArrange).rest[0] // even the one being dragged — see above
      // Everything at this level is under "Moved": the one place left is just under
      // the group, which is where "into the folder" puts it.
      next = top ? { kind: 'sibling', path: top.path, after: false } : { kind: 'into', path: dir }
    } else if ((reorders || inPinnedFolder) && !fixedLevel && dropOk(parentOf(node.path))) {
      next = { kind: 'sibling', path: node.path, after: rel >= 0.5 }
    } else if (pinLine) {
      next = { kind: 'sibling', path: node.path, after: rel >= 0.5 }
    } else if (node.type === 'dir' && dropOk(node.path)) {
      next = { kind: 'into', path: node.path }
    }
    return next
  }

  /** Over the list but between rows (the gaps, the "Moved" heading): the line goes
   *  on the top edge of the next row down and the drop lands there. Before, a gap
   *  meant "to the bottom of the list", with no line to say so (2026-11-18).
   *  Below the last row stays "to the bottom of the list". `'none'` = a gap whose
   *  next row takes nothing (a folder dragged over its own contents): no drop there.
   *  Only the notes list — Pinned and the archive keep "a gap is the list". */
  const gapHint = (y: number): Hint | 'none' => {
    if (!box.current || !reorders || sortedTop) return null
    for (const el of box.current.querySelectorAll<HTMLElement>('[data-row-path]')) {
      if (!el.offsetParent || el.getBoundingClientRect().bottom <= y) continue
      const node = findNode(nodes, el.dataset.rowPath ?? '')
      return (node && hintFor(node, 0)) || 'none'
    }
    return null
  }

  const drop = (e: React.DragEvent): void => {
    const h = hintRef.current
    // Let go over Pinned but not on a pinned folder: the section around the list pins it
    // (Sidebar.tsx), so the drop goes on to it.
    if (mode === 'pinned' && dragging && !h) {
      setHint(null)
      return
    }
    e.preventDefault()
    e.stopPropagation()
    if (filesIn(e)) {
      // A folder from Finder comes as a File too; it is told apart by its entry, and named in
      // the notice rather than copied (Import brings a whole folder in).
      const files: File[] = []
      const folders: string[] = []
      for (const item of Array.from(e.dataTransfer.items)) {
        if (item.kind !== 'file') continue
        const f = item.getAsFile()
        if (!f) continue
        if (item.webkitGetAsEntry?.()?.isDirectory) folders.push(f.name)
        else files.push(f)
      }
      setHint(null)
      carryingFiles.current = false
      if (h && (files.length || folders.length) && onDropFiles) {
        if (h.kind === 'into') onDropFiles(files, h.path, null, false, folders)
        else onDropFiles(files, parentOf(h.path), h.path, h.after, folders)
      }
      return
    }
    const carry = dragging
    endDrag()
    if (!carry || !h) {
      clearSel()
      return
    }
    land(carry, h)
  }
  /** Move what was dragged to exactly where the line was. */
  const land = (carry: string[], h: NonNullable<Hint>): void => {
    // A completed move ends the selection: the whole point of building the set
    // was to move it, and the items are now where you put them. Escape and
    // Clear are the only ways OUT of the mode; finishing the job is not the
    // same thing as backing out of it.
    clearSel()
    // Dragged out of Pinned into the main list: it unpins and lands at the line
    // (Reuben, 2026-11-19). Into a pinned folder it stays in Pinned anyway.
    const unpin = mode === 'tree'
    if (mode === 'pinned' && onPinAt && h.kind === 'sibling' && nodes.some((n) => n.path === h.path)) {
      // `mixed`: the pins as "Mix notes and folders freely" ON shows them — what a drop with Mix off
      // must leave as it was (pins never dragged have no `pinOrder` to tell it; Windows pass 2026-12-18).
      onPinAt(pinnedAfterDrop(restTop.map((n) => n.path), carry, h.path, h.after), sortPinned(nodes, workspace, true).map((n) => n.path))
      return
    }
    if (h.kind === 'into') onMove(carry, h.path, null, false, unpin)
    else onMove(carry, parentOf(h.path), h.path, h.after, unpin)
  }

  const dropHintClass = (path: string): string => {
    if (blockTarget === path) return ' drop-into'
    if (!hint) return ''
    if (hint.kind === 'into' && hint.path === path) return ' drop-into'
    if (hint.kind === 'sibling' && hint.path === path)
      return hint.after ? ' drop-after' : ' drop-before'
    return ''
  }

  // ----- colour -----
  // Resolved per row: its own colour, or the nearest coloured ancestor's when
  // the space inherits. The shelf views (archive, bin) don't paint it — they
  // are a different list about a different thing, and colour there would read
  // as a status rather than as which folder something came from.
  const rowColor = (path: string): ReturnType<typeof colorOf> =>
    shelved ? null : colorOf(workspace, path, colorInherit)

  /** The two custom properties app.css's `.tint-*` rules paint from. Inline
   *  because the value is the user's data, not a design token — the STYLING
   *  stays in the stylesheet (rule 5). */
  const colorVars = (c: ReturnType<typeof colorOf>): React.CSSProperties =>
    c
      ? ({
          '--row-rgb': rgbChannels(c.hex),
          '--row-ink': inkOn(c.hex) === 'dark' ? '0 0 0' : '255 255 255'
        } as React.CSSProperties)
      : {}

  // ----- row renderers -----
  const rowClass = (node: TreeNode, c: ReturnType<typeof colorOf>): string => {
    const isPicked = picked(node.path)
    const open = openPath === node.path
    // 'row' and 'solid' both own the row's background; 'tag' only paints the grip.
    const painted = !!c && colorStyle !== 'tag'
    // Selection wins over "open" so a picked row always shows visibly, including
    // on the note you're reading; is-open keeps an outline so it stays findable.
    // A painted row keeps its colour under BOTH (app.css layers the selection
    // ring over it) — losing the colour on the row you just clicked is exactly
    // when you're trying to see which group it belongs to.
    const tone = isPicked
      ? `row-picked${open ? ' is-open' : ''}`
      : open && !painted
        ? 'bg-brand-500/15 ring-1 ring-brand-300/50'
        : ''
    // Tailwind's hover background is emitted only when nothing else owns the
    // row's background. A utility and an app.css rule at the same specificity
    // would be decided by source order, which is the drift CLAUDE.md warns
    // about — so the component opts out in JS instead.
    const hover = !painted && !isPicked && !open ? 'hover:bg-surface/70' : ''
    const paint = !c
      ? ''
      : colorStyle === 'tag'
        ? 'tint-tag '
        : `tint-${colorStyle}${open ? ' is-open' : ''} `
    return (
      'tree-row press-row group flex cursor-pointer items-center pr-1.5 text-left ' +
      paint +
      tone +
      (tone && hover ? ' ' : '') +
      hover +
      (dragging?.includes(node.path) ? ' dragging' : '') +
      dropHintClass(node.path)
    )
  }

  /** The row's colour control: a swatch when it has one, an outline when it
   *  doesn't. In the hover-action group beside pin and bin, because that is
   *  where the app already puts "do something to this row". */
  const grip = (path: string, asks = false): React.JSX.Element => {
    // "Want to archive?" is asked while nothing is being selected; once a
    // selection is under way the handle selects, as every handle does.
    const ask = asks && !selecting && !!askArchive
    const press = (el: HTMLElement): void => {
      if (ask) {
        const r = el.getBoundingClientRect()
        askArchive?.(path, { x: r.left, y: r.bottom + 4 })
      } else toggleSel(path)
    }
    return (
      <span
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation()
          press(e.currentTarget)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            press(e.currentTarget)
          }
        }}
        className={
          'grip shrink-0 cursor-grab text-ink-300 outline-none active:cursor-grabbing' +
          (picked(path) ? ' is-on' : '') +
          (ask ? ' asks' : '')
        }
        data-tip={
          ask
            ? 'Not edited in over 3 months'
            : picked(path)
              ? 'Click to deselect · drag to move'
              : 'Click to select · drag to move'
        }
      >
        <Icon name="grip" />
        {ask && (
          <span className="grip-ask" aria-hidden="true">
            <Icon name="question" />
          </span>
        )}
      </span>
    )
  }

  const noteRow = (node: TreeNode, depth: number): React.JSX.Element => {
    const open = openPath === node.path
    const meta = metaOf(workspace, node.path)
    // In the archive, what was archived (not what came along inside a folder,
    // nor a note made in there) says when it went in and where from.
    const stamp = shelved || (archive && meta.archivedAt) ? onDate(meta.archivedAt) : null
    const from = archive && meta.archivedFrom !== undefined ? placeOf(meta.archivedFrom) : null
    const isPinned = meta.pinned === true
    const c = rowColor(node.path)
    return (
      <div
        key={node.path}
        data-row-path={node.path}
        data-row-box={node.path}
        role="button"
        tabIndex={0}
        className={rowClass(node, c) + (depth > 0 ? ' nested' : '') + (depth > 0 && colorFadeNested ? ' colorFade' : '')}
        style={{ marginLeft: marginFor(depth), paddingLeft: 'var(--row-pad0)', ...colorVars(c) }}
        draggable={!shelved}
        onDragStart={shelved ? undefined : (e) => startDrag(e, node.path)}
        onDragEnd={finishDrag}
        onDragOver={(e) => overRow(e, node)}
        onDrop={drop}
        onContextMenu={(e) => onContext(e, node)}
        onClick={(e) => {
          // Cmd/Ctrl+click opens the note in ANOTHER tab beside the current one.
          // It does NOT clear the selection: the mode is only ended by Escape or
          // Clear, so reaching for a note mid-selection can't cost you the set.
          if (e.metaKey || e.ctrlKey) {
            e.preventDefault()
            onOpen(node.path, true)
            return
          }
          // In selection mode a plain click is the select gesture — on this row
          // whether it is already in the set or not.
          if (selecting) {
            toggleSel(node.path)
            return
          }
          onOpen(node.path)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onOpen(node.path)
        }}
      >
        {!shelved && grip(node.path, asksToArchive(node, meta, Date.now(), importedSince(workspace, node.path)))}
        <span className={'shrink-0 ' + (open || picked(node.path) ? 'text-brand-600' : 'text-ink-300')}>
          {/* A document beside the notes (shared/docs.ts): a page with print on it, or
              a table for a spreadsheet — never the note's blank page. */}
          <Icon name={node.type !== 'doc' ? 'doc' : /^(sheet|csv)$/.test(docViewOf(node.name) ?? '') ? 'table' : 'fileLines'} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="tree-title truncate font-medium">{labelOf(node)}</span>
          {/* hidden entirely at ultra density — see --row-sub-display */}
          <span className="tree-sub truncate text-ink-500">
            {stamp
              ? `Archived ${stamp}${from ? ` · from ${from}` : ''}`
              : node.type === 'doc'
                ? [docLabel(node.name), formatSize(node.size)].filter(Boolean).join(' · ')
                : node.preview || 'Empty note'}
          </span>
        </span>

        {shelved ? (
          <RowBtn
            title="Restore to notes"
            always
            onClick={(e) => {
              e.stopPropagation()
              onRestore([node.path])
            }}
          >
            <Icon name="restore" />
          </RowBtn>
        ) : (
          <>
            {isPinned && (
              <RowBtn
                title="Unpin"
                tone="brand"
                always
                hoverHide
                onClick={(e) => {
                  e.stopPropagation()
                  onTogglePin([node.path], !isPinned)
                }}
              >
                <Icon name="starFilled" />
              </RowBtn>
            )}
            <div className={ROW_ACTIONS_CLASS}>
              {archive && meta.archivedFrom !== undefined && (
                <RowBtn
                  title="Put back…"
                  onClick={(e) => {
                    e.stopPropagation()
                    // Opens Put back's menu just under the button: where it
                    // came from, or any space.
                    const r = e.currentTarget.getBoundingClientRect()
                    archive.onPutBack([node.path], { x: r.left, y: r.bottom + 4 })
                  }}
                >
                  <Icon name="restore" />
                </RowBtn>
              )}
              {/* Star on the inside, bin on the OUTSIDE at the row's right
                  edge (Reuben, 2026-10-16). It was the other way round, so the
                  hover star landed on the set pin's resting spot; a pinned row
                  now shows its star one place further in while hovered. */}
              <RowBtn
                title={isPinned ? 'Unpin' : 'Pin to favourites'}
                tone={isPinned ? 'brand' : 'ink'}
                onClick={(e) => {
                  e.stopPropagation()
                  onTogglePin([node.path], !isPinned)
                }}
              >
                <Icon name={isPinned ? 'starFilled' : 'star'} />
              </RowBtn>
              <RowBtn
                title="Move to bin"
                onClick={(e) => {
                  e.stopPropagation()
                  onTrash([node.path])
                }}
              >
                <Icon name="trash" />
              </RowBtn>
            </div>
          </>
        )}
      </div>
    )
  }

  const folderRow = (node: TreeNode, depth: number): React.JSX.Element => {
    const childNodes = node.children ?? []
    const { moved: movedKids, rest: restKids } = reorders
      ? splitMoved(childNodes, workspace, freeArrange)
      : { moved: [] as TreeNode[], rest: sortSiblings(childNodes, workspace, freeArrange) }
    const count = childNodes.length
    const expandedNow = isOpen(node.path)
    const folderMeta = metaOf(workspace, node.path)
    const isPinned = folderMeta.pinned === true
    const c = rowColor(node.path)
    return (
      <div key={node.path} data-row-box={node.path}>
        <div
          // Scrolled to when the path bar reveals this folder. A ref on the row
          // rather than a querySelector from Sidebar: the row knows whether it
          // is the target, and a selector would have to guess which of the four
          // TreeViews rendered it.
          ref={node.path === revealTarget ? revealRef : undefined}
          data-row-path={node.path}
          className={rowClass(node, c) + (depth > 0 ? ' nested' : '') + (depth > 0 && colorFadeNested ? ' colorFade' : '')}
          style={{ marginLeft: marginFor(depth), paddingLeft: 'var(--row-pad0)', ...colorVars(c) }}
          draggable={!shelved}
          onDragStart={shelved ? undefined : (e) => startDrag(e, node.path)}
          onDragEnd={finishDrag}
          onDragOver={(e) => overRow(e, node)}
          onDrop={drop}
          onContextMenu={(e) => onContext(e, node)}
          onClick={() => {
            // In selection mode the row joins the set instead of expanding. The
            // chevron beside it still expands (it stops propagation), which is
            // the point: you often need to open a folder to reach the subnotes
            // you are trying to select.
            if (selecting) toggleSel(node.path)
            else toggle(node.path)
          }}
        >
          {!shelved && grip(node.path)}
          {/* Chevron + folder icon share a tight inner gap, distinct from the
              row's wider --row-gap between other elements — both already
              toggle the same collapse, so the space between them is just
              dead air, not a meaningful separation. */}
          <span className="flex shrink-0 items-center gap-0.5">
            <button
              onClick={(e) => {
                e.stopPropagation()
                toggle(node.path)
              }}
              data-tip={expandedNow ? 'Collapse' : 'Expand'}
              className="inline-flex shrink-0 items-center justify-center rounded border-none bg-transparent p-0.5 text-ink-400 outline-none transition-colors hover:bg-transparent hover:text-ink-900"
            >
              <span className={'chev inline-flex' + (expandedNow ? ' open' : '')}>
                <Icon name="chevron" />
              </span>
            </button>
            <span className={picked(node.path) ? 'text-brand-600' : 'text-brand-500/80'}>
              <Icon name="folder" />
            </span>
          </span>
          <button
            onClick={(e) => {
              e.stopPropagation()
              // The name is part of the row, not part of the expander — so in
              // selection mode it selects, like the rest of the row.
              if (selecting) toggleSel(node.path)
              else toggle(node.path)
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              onRename(node)
            }}
            className="tree-title min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left font-semibold text-ink-800 outline-none hover:bg-transparent"
          >
            {/* `truncate` on a <button> clips but never draws the "…" — the text
                has to sit in a box of its own for the ellipsis to show. */}
            <span className="block truncate">{node.name}</span>
          </button>
          {/* `.tree-count` — app.css hides it while the hover actions are up,
              since it sits in flow right where they land. */}
          {count > 0 && (
            <span className="tree-count shrink-0 px-0.5 text-xs text-ink-300 transition-opacity duration-150">
              {count}
            </span>
          )}

          {shelved ? (
            <RowBtn
              title="Restore folder and its contents"
              always
              onClick={(e) => {
                e.stopPropagation()
                onRestore([node.path])
              }}
            >
              <Icon name="restore" />
            </RowBtn>
          ) : (
            <>
              {isPinned && (
                <RowBtn
                  title="Unpin folder"
                  tone="brand"
                  always
                  hoverHide
                  onClick={(e) => {
                    e.stopPropagation()
                    onTogglePin([node.path], !isPinned)
                  }}
                >
                  <Icon name="starFilled" />
                </RowBtn>
              )}
              <div className={ROW_ACTIONS_CLASS}>
                {archive && folderMeta.archivedFrom !== undefined && (
                  <RowBtn
                    title="Put back…"
                    onClick={(e) => {
                      e.stopPropagation()
                      const r = e.currentTarget.getBoundingClientRect()
                      archive.onPutBack([node.path], { x: r.left, y: r.bottom + 4 })
                    }}
                  >
                    <Icon name="restore" />
                  </RowBtn>
                )}
                <RowBtn
                  title="New note in folder"
                  onClick={(e) => {
                    e.stopPropagation()
                    onNewNoteIn(node.path)
                  }}
                >
                  <Icon name="filePlus" />
                </RowBtn>
                <RowBtn
                  title="New subfolder"
                  onClick={(e) => {
                    e.stopPropagation()
                    onNewFolderIn(node.path)
                  }}
                >
                  <Icon name="folderPlus" />
                </RowBtn>
                <RowBtn
                  title={isPinned ? 'Unpin folder' : 'Pin folder'}
                  tone={isPinned ? 'brand' : 'ink'}
                  onClick={(e) => {
                    e.stopPropagation()
                    onTogglePin([node.path], !isPinned)
                  }}
                >
                  <Icon name={isPinned ? 'starFilled' : 'star'} />
                </RowBtn>
              </div>
            </>
          )}
        </div>

        {expandedNow && (
          <div className="relative mt-0.5" data-kids-of={node.path}>
            {/* Connects a folder's contents back to it — the guide line a flat
                indent alone doesn't give you, so where a nested group ends is
                as legible as where it starts. This folder's own box starts at
                marginFor(depth) and its children's start one --row-indent step
                further right; the line sits in that gutter, 3px short of the
                children's boxes — as far in as it goes without touching them.
                Inside the boxes it ran through the grip dots and the archive "?"
                (tried 2026-11-18, Reuben: "thingymajigs overlap"). */}
            <span
              aria-hidden="true"
              className="tree-guide pointer-events-none absolute inset-y-0 border-l"
              style={{ left: `calc((${depth} + 1) * var(--row-indent) - 3px)` }}
            />
            {movedGroup(movedKids, depth + 1)}
            {restKids.map((k) => renderRow(k, depth + 1))}
            {count === 0 && (
              <p
                onDragOver={(e) => {
                  carryingFiles.current = filesIn(e)
                  if (carryingFiles.current) filesStillOver()
                  if (shelved || !dropOk(node.path)) return
                  e.preventDefault()
                  e.stopPropagation()
                  if (carryingFiles.current) e.dataTransfer.dropEffect = 'copy'
                  setHint({ kind: 'into', path: node.path })
                }}
                onDrop={drop}
                className={
                  'rounded-lg py-1.5 ' +
                  (node.unreadable ? 'text-ink-500 ' : 'text-xs italic text-ink-300 ') +
                  (hint?.kind === 'into' && hint.path === node.path ? 'bg-brand-50' : '')
                }
                // A folder the app couldn't read (main marks it — readDir, vault.ts) says
                // so in a note row's grey second-line size, rather than passing for an
                // empty folder. Wording approved by Reuben, 2026-11-13.
                style={{
                  paddingLeft: padFor(depth + 1),
                  ...(node.unreadable ? { fontSize: 'var(--row-sub)', lineHeight: 1.35 } : null)
                }}
                data-tip={node.unreadable ? UNREADABLE_FOLDER_TIP : undefined}
              >
                {/* "Empty — drop items here" read as an instruction about
                    something you had to do, and the leading "Empty" as the
                    folder's name. The state is stated plainly; the drop hint
                    only appears when there is actually something in hand
                    (Reuben, 2026-09-05, from tester feedback). */}
                {node.unreadable
                  ? UNREADABLE_FOLDER
                  : !shelved && dragging
                    ? 'Drop items here'
                    : 'This folder is currently empty'}
              </p>
            )}
          </div>
        )}
      </div>
    )
  }

  const renderRow = (node: TreeNode, depth: number): React.JSX.Element =>
    node.type === 'dir' ? folderRow(node, depth) : noteRow(node, depth)

  /** The "Moved" divider and its rows, indented to match `depth` — used both
   *  at the top of the tree and inside an expanded folder, since a
   *  cross-space drop can land in either (see `App.tsx`'s `move`). `null`
   *  when there's nothing to show, so the caller can inline it. */
  const movedGroup = (items: TreeNode[], depth: number): React.JSX.Element | null => {
    if (!items.length) return null
    const indent = { marginLeft: marginFor(depth), paddingLeft: 'var(--row-pad0)' }
    return (
      <div className="mb-1">
        <p className={MOVED_LABEL_CLASS} style={indent}>
          Moved
        </p>
        {items.map((n) => renderRow(n, depth))}
        <div className="mx-1 mb-1 mt-0.5 border-b border-ink-300/20" style={indent} />
      </div>
    )
  }

  // A row made by New note / New folder grows in: its height opens on the tab
  // strip's bounce and the rows below slide down with it, the same slow settle
  // as a new tab. Only in the main tree — the other lists never show a note the
  // moment it is made. See organise/arrivals.ts for what gets marked.
  const box = useRef<HTMLDivElement | null>(null)
  useClearWhenPointerLeaves(hint !== null, box, () => setHint(null))
  useLayoutEffect(() => {
    // The tree and the Pinned list — the lists a note is made or binned in
    // front of, archived out of or put back into (the archive is this same
    // tree when you're in it).
    if (!(mode === 'tree' || mode === 'pinned') || !box.current) return
    for (const path of pendingCreated()) {
      const row = box.current.querySelector<HTMLElement>(`[data-row-path="${CSS.escape(path)}"]`)
      if (!row) continue
      takeCreated(path)
      if (!motionOn()) continue
      // Inside a folder opening in this same render (opened straight after a
      // note was made or put back in it), the folder's own grow brings the row
      // in. Growing the row as well left the folder measured a row short while
      // both moved.
      // `wasOpen` is still the last render's here: the folder effect below,
      // which updates it, runs after this one.
      let kids = row.parentElement?.closest<HTMLElement>('[data-kids-of]')
      let carried = false
      while (kids && !carried) {
        const p = kids.dataset.kidsOf as string
        carried = !!wasOpen.current && !wasOpen.current.has(p) && expanded.has(p)
        kids = kids.parentElement?.closest<HTMLElement>('[data-kids-of]')
      }
      if (carried) continue
      const cs = getComputedStyle(row)
      const h = row.getBoundingClientRect().height
      row.style.overflow = 'hidden'
      const grow = row.animate(
        [
          { height: '0px', minHeight: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px' },
          { height: `${h}px`, minHeight: '0px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, marginTop: cs.marginTop, marginBottom: cs.marginBottom }
        ],
        { duration: BOUNCE_MS, easing: BOUNCE }
      )
      const done = (): void => {
        row.style.overflow = ''
      }
      grow.onfinish = done
      grow.oncancel = done
    }
  })

  // Move to bin, the other way round: the row shrinks shut and the rows below
  // close up on the same bounce, overshooting a little and settling — the
  // closing-tab motion turned on its side.
  //
  // React has already removed the row by the time this runs, so each render
  // notes where every row sits; a binned one's old element is put back in its
  // spot as an inert stand-in, shrunk, and removed. A folder's box holds its
  // open contents too, so they go with it.
  const placed = useRef(new Map<string, { el: HTMLElement; parent: Element; next: Element | null }>())
  useLayoutEffect(() => {
    if (!(mode === 'tree' || mode === 'pinned') || !box.current) return
    const was = placed.current
    const now = new Map<string, { el: HTMLElement; parent: Element; next: Element | null }>()
    box.current.querySelectorAll<HTMLElement>('[data-row-box]').forEach((el) => {
      if (el.parentElement)
        now.set(el.dataset.rowBox as string, { el, parent: el.parentElement, next: el.nextElementSibling })
    })
    placed.current = now
    // A drop moved a row inside this list: a copy of it goes back in its old
    // spot and shrinks shut there, as a binned row does (the row itself grows in
    // at its new spot — App's `move` marks it created).
    if (anyDropped()) {
      for (const [path, w] of [...was].reverse()) {
        const n = now.get(path)
        if (n && n.parent === w.parent && n.next === w.next) continue // not moved (yet)
        if (!takeDropped(path) || !motionOn() || !w.parent.isConnected) continue
        const copy = w.el.cloneNode(true) as HTMLElement
        for (const e of [copy, ...copy.querySelectorAll<HTMLElement>('[data-row-box],[data-row-path],[draggable]')]) {
          e.removeAttribute('data-row-box')
          e.removeAttribute('data-row-path')
          e.removeAttribute('draggable')
        }
        const at = w.next && w.next.isConnected && w.next.parentElement === w.parent && w.next !== n?.el ? w.next : null
        w.parent.insertBefore(copy, at)
        shrinkAway(copy)
      }
    }
    if (!anyDeleted()) return
    // Last first, so a run of binned neighbours each finds the one after it
    // already back in place to sit in front of.
    const gone = [...was.keys()].filter((p) => !now.has(p)).reverse()
    for (const path of gone) {
      if (!wasDeleted(path) || !motionOn()) continue
      const { el, parent, next } = was.get(path)!
      if (!parent.isConnected) continue // inside a folder that went too
      el.removeAttribute('data-row-box')
      el.removeAttribute('data-row-path')
      parent.insertBefore(el, next && next.isConnected && next.parentElement === parent ? next : null)
      shrinkAway(el)
    }
  })

  /** Shrink an inert stand-in row shut where it sits, and the rows below close
   *  up on the bounce — Move to bin's motion, and a drop's old spot. */
  const shrinkAway = (el: HTMLElement): void => {
    const STEPS = 24
    el.setAttribute('aria-hidden', 'true')
    el.style.pointerEvents = 'none'
    const cs = getComputedStyle(el)
    const h = el.getBoundingClientRect().height
    const [pt, pb, mt, mb] = [cs.paddingTop, cs.paddingBottom, cs.marginTop, cs.marginBottom].map(parseFloat)
    el.style.overflow = 'hidden'
    const frames: Keyframe[] = []
    for (let i = 0; i <= STEPS; i++) {
      const p = bounceAt(i / STEPS)
      const left = Math.max(0, 1 - p)
      frames.push({
        offset: i / STEPS,
        height: `${h * left}px`,
        minHeight: '0px',
        paddingTop: `${pt * left}px`,
        paddingBottom: `${pb * left}px`,
        marginTop: `${mt * left}px`,
        // Past zero the rows below keep rising for the overshoot, then settle.
        marginBottom: `${mb * left - h * Math.max(0, p - 1)}px`
      })
    }
    const shrink = el.animate(frames, { duration: BOUNCE_MS, fill: 'forwards' })
    const bye = (): void => el.remove()
    shrink.onfinish = bye
    shrink.oncancel = bye
  }

  // A folder's contents open and fold shut instead of appearing and vanishing
  // (Reuben, 2026-09-25: "sidebar a bit more animated"). The same grow as a new
  // row above, on the SOFT bounce: a folder can be twenty rows tall, and the
  // full bounce's 6.6% of that is a long swing, where a 1.5% settle still reads
  // as the same family. Keyed off `expanded` changing, so the chevron, a click
  // on the name and the path bar's reveal all move alike, while contents that
  // turn up for any other reason (the tree coming back from a search, a space
  // switch) just appear.
  //
  // Folding shut is Move to bin's trick again: React has already removed the
  // contents, so the old element goes back in as an inert stand-in and shrinks
  // away. Opening a folder that is still folding shut starts from wherever the
  // stand-in had got to, so a quick double-click turns round instead of jumping.
  const wasOpen = useRef<Set<string> | null>(null)
  const kids = useRef(new Map<string, { el: HTMLElement; parent: Element; next: Element | null }>())
  const growing = useRef(new Map<string, { anim: Animation; h: number }>())
  const folding = useRef(new Map<string, HTMLElement>())
  useLayoutEffect(() => {
    if (!box.current) return
    const before = wasOpen.current
    wasOpen.current = new Set(expanded)
    const was = kids.current
    const now = new Map<string, { el: HTMLElement; parent: Element; next: Element | null }>()
    box.current.querySelectorAll<HTMLElement>('[data-kids-of]').forEach((el) => {
      if (el.parentElement)
        now.set(el.dataset.kidsOf as string, { el, parent: el.parentElement, next: el.nextElementSibling })
    })
    kids.current = now
    if (!before || !motionOn()) return

    // Shut: outermost first (document order), and a folder inside one that is
    // already folding rides along inside its parent's stand-in.
    const standIns: HTMLElement[] = []
    for (const [path, { el, parent, next }] of was) {
      if (!before.has(path) || expanded.has(path) || now.has(path)) continue
      if (standIns.some((s) => s.contains(el))) continue
      if (!parent.isConnected) continue // the folder itself went — binned, moved
      // Still opening? Start from the height it had reached.
      let from: number | null = null
      const g = growing.current.get(path)
      if (g) {
        const p = g.anim.effect?.getComputedTiming().progress ?? 1
        from = g.h * Math.min(1, Math.max(0, p))
        g.anim.onfinish = null
        g.anim.oncancel = null
        g.anim.cancel()
        growing.current.delete(path)
      }
      el.removeAttribute('data-kids-of')
      el.querySelectorAll('[data-kids-of], [data-row-box], [data-row-path]').forEach((n) => {
        n.removeAttribute('data-kids-of')
        n.removeAttribute('data-row-box')
        n.removeAttribute('data-row-path')
      })
      el.setAttribute('aria-hidden', 'true')
      el.inert = true
      el.style.pointerEvents = 'none'
      el.style.overflow = 'hidden'
      parent.insertBefore(el, next && next.isConnected && next.parentElement === parent ? next : null)
      const h = from ?? el.getBoundingClientRect().height
      const mt = parseFloat(getComputedStyle(el).marginTop)
      const STEPS = 24
      const frames: Keyframe[] = []
      for (let i = 0; i <= STEPS; i++) {
        const p = bounceAt(i / STEPS, SOFT_Y1)
        const left = Math.max(0, 1 - p)
        frames.push({
          offset: i / STEPS,
          height: `${h * left}px`,
          minHeight: '0px',
          marginTop: `${mt * left}px`,
          // Past zero the rows below keep rising for the overshoot, then settle.
          marginBottom: `${-h * Math.max(0, p - 1)}px`,
          // Fading as they are covered, gone just before the end. Faster than
          // this (gone by half shut) left an empty band where the rows had
          // been for a frame or two before the gap closed.
          opacity: Math.max(0, 1 - p / 0.8)
        })
      }
      const shrink = el.animate(frames, { duration: BOUNCE_MS, fill: 'forwards' })
      folding.current.set(path, el)
      const bye = (): void => {
        el.remove()
        if (folding.current.get(path) === el) folding.current.delete(path)
      }
      shrink.onfinish = bye
      shrink.oncancel = bye
      standIns.push(el)
    }

    // Open — outermost only again: the path bar can open a whole chain at once,
    // and a folder growing inside a folder that is itself growing leaves a gap
    // at the bottom of the outer one, which was measured at full height.
    const opened: HTMLElement[] = []
    for (const [path, { el }] of now) {
      if (!expanded.has(path) || before.has(path)) continue
      if (opened.some((o) => o.contains(el))) continue
      opened.push(el)
      let from = 0
      const old = folding.current.get(path)
      if (old) {
        from = old.getBoundingClientRect().height
        folding.current.delete(path)
        old.getAnimations().forEach((a) => {
          a.onfinish = null
          a.oncancel = null
          a.cancel()
        })
        old.remove()
      }
      const mt = getComputedStyle(el).marginTop
      const h = el.getBoundingClientRect().height
      el.style.overflow = 'hidden'
      const grow = el.animate(
        [
          { height: `${from}px`, minHeight: '0px', marginTop: from ? mt : '0px', opacity: from ? 1 : 0 },
          { offset: 0.7, opacity: 1 },
          { height: `${h}px`, minHeight: '0px', marginTop: mt, opacity: 1 }
        ],
        { duration: BOUNCE_MS, easing: BOUNCE_SOFT }
      )
      growing.current.set(path, { anim: grow, h })
      const done = (): void => {
        el.style.overflow = ''
        if (growing.current.get(path)?.anim === grow) growing.current.delete(path)
      }
      grow.onfinish = done
      grow.oncancel = done
    }
  })

  const { moved: movedTop, rest: restTop } = sortedTop
    ? { moved: [] as TreeNode[], rest: nodes }
    : reorders
      ? splitMoved(nodes, workspace, freeArrange)
      : { moved: [] as TreeNode[], rest: mode === 'pinned' ? sortPinned(nodes, workspace, freeArrange) : sortSiblings(nodes, workspace, freeArrange) }

  return (
    <div
      ref={box}
      data-tree-mode={mode}
      data-archive={archive ? '1' : undefined}
      data-root-dir={rootDir}
      onDragOver={(e) => {
        carryingFiles.current = filesIn(e)
        if (carryingFiles.current) filesStillOver()
        if (shelved || (!dragging && !carryingFiles.current)) return
        // The Pinned list only takes a drop INTO a pinned folder (its row lights
        // up). A gap or a pinned note used to move the dragged note to the bottom
        // of the space with nothing on screen saying so (2026-11-19).
        if (mode === 'pinned') {
          if (carryingFiles.current) e.stopPropagation()
          setHint(null)
          return
        }
        const gap = gapHint(e.clientY)
        if (gap === 'none' || (!gap && !dropOk(rootDir))) {
          setHint(null)
          return
        }
        e.preventDefault()
        e.dataTransfer.dropEffect = carryingFiles.current ? 'copy' : 'move'
        setHint(gap ?? { kind: 'into', path: rootDir })
      }}
      onDragLeave={(e) => {
        // Out of the list (into a note, onto the tabs): the line goes, so a line
        // is never left showing somewhere the drop won't land.
        // Judged by the pointer, not relatedTarget, which a drag event may not carry.
        // (0, 0) is a leave with no position at all — ignored, or the line blinks
        // off at every row edge.
        if (e.clientX === 0 && e.clientY === 0) return
        const r = e.currentTarget.getBoundingClientRect()
        const out = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
        if ((dragging || carryingFiles.current) && out) setHint(null)
      }}
      onDrop={drop}
      onContextMenu={(e) => {
        if (e.target === e.currentTarget) onContext(e, null)
      }}
    >
      {movedGroup(movedTop, 0)}
      {restTop.map((n, i) => {
        const month = monthHeadings ? monthLabel(metaOf(workspace, n.path).archivedAt) : null
        const before =
          monthHeadings && i > 0 ? monthLabel(metaOf(workspace, restTop[i - 1].path).archivedAt) : null
        return (
          <Fragment key={n.path}>
            {month !== null && month !== before && (
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400 first:pt-1">
                {month}
              </p>
            )}
            {renderRow(n, 0)}
          </Fragment>
        )
      })}
    </div>
  )
}
