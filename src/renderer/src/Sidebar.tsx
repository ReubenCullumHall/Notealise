import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import logoLight from './assets/logo/notealise-mark-circle-light.svg'
import logoDark from './assets/logo/notealise-mark-circle-dark.svg'
import type { TreeNode } from '../../shared/types'
import type { Workspace } from '../../shared/workspace'
import { activeSpace, shownEmoji, withoutSpace, type AppSettings, type Space } from '../../shared/settings'
import type { UpdateStatus } from '../../shared/update'
import { UpdateBanner } from './update/UpdateBanner'
import { SidebarDeck, SidebarRecorder } from './tabs/VoiceDeck'
import { ArchiveIcon, BinIcon, Icon } from './icons'
import { MediaTag } from './MediaBadge'
import { heldPath, TRASH_DIR } from '../../shared/workspace'
import { createEdgeScroller } from './edgeScroll'
import { mediaIcon } from './mediaKind'
import { SettingsButton, type SectionId } from './settings/Settings'
import { SpaceDeleteConfirm, type SpaceActions } from './settings/Spaces'
import type { PresetActions } from './settings/Presets'
import type { SpacePreset } from '../../shared/presets'
import { ancestorsOf } from './links/model'
import { ContextMenu } from './ContextMenu'
import { SearchBar, SearchResults, type SearchHit } from './Search'
import { ArchiveResults, ArchiveSearchBar } from './ArchiveSearch'
import { archRowId, type ArchiveHit } from './organise/archiveSearch'
import { createPress } from './organise/archivePress'
import { TreeView, type Selection, type TreeActions } from './TreeView'
import { clearEndLine } from './organise/endLine'
import { HOLD_TO_OPEN_MS } from './dragHold'
import { offerDrop, useClearWhenPointerLeaves, withdrawDrop } from './dragLeaveGuard'
import { UNREADABLE_FOLDER, UNREADABLE_FOLDER_TIP } from './folderUnreadable'
import { motionOn } from './tabs/tabStyles'
import {
  ARCHIVE_SORTS,
  onDate,
  pinnedPathSet,
  pinnedRoots,
  sortArchived,
  splitMoved,
  withoutArchived,
  withoutPinned,
  type ArchiveSort
} from './organise/model'

// The whole sidebar, ported from the legacy prototype's `Sidebar`
// (legacy/src/App.jsx:157-1036) so the two apps read as the same product:
// header + archive toggle, the spotlight search pill, the Note/Folder bar, a
// Pinned section, the tree, and the archive and bin shelf views.

/** Collapsing and showing the sidebar: how long, and on what curve. The panel's
 *  own slide is CSS (app.css, `.sidebar-shell`) and repeats these two values —
 *  change one, change both, or the panel icon arrives before or after the
 *  panel does. A gentle start and a long settle (Reuben, 2026-09-25: "a bit
 *  smoother and a tiny bit slower" than the 300ms quick-out it replaced). */
const SIDEBAR_SLIDE_MS = 380
const SIDEBAR_SLIDE_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'

interface Props {
  /** The space-switch slide's current animation class, or '' — see App's
   *  `switchSpace`. Applied to the list region only: the search bar, the space
   *  switcher and the footer are chrome you are still holding, and chrome that
   *  slid away under the cursor that had just clicked it would be worse than no
   *  animation at all. */
  spaceSlideClass: string
  vaultName: string
  /** the vault's absolute path, for Settings → Source folder */
  vaultPath: string | null
  tree: TreeNode[]
  /** The open space's own folder couldn't be read (main marks it — readDir,
   *  vault.ts): its empty list says so instead of "No notes yet." */
  spaceUnreadable?: boolean
  workspace: Workspace
  openPath: string | null
  settings: AppSettings
  onChangeSettings: (partial: Partial<AppSettings>) => void
  spaceActions: SpaceActions
  /** the saved-look library, forwarded to Settings → Spaces. Held by App
   *  because it outlives the open vault (shared/presets.ts). */
  presets: SpacePreset[]
  presetActions: PresetActions
  /** Set to open Settings straight to a section (e.g. from a File-menu
   *  command) rather than through the gear. */
  settingsJumpToSection?: SectionId | null
  onSettingsJumpHandled?: () => void
  /** every space, for the footer switcher */
  spaces: Space[]
  activeSpaceFolder: string
  onSwitchSpace: (folder: string) => void
  /** notes sitting at the vault root, outside every space */
  looseNotes: TreeNode[]

  // --- the archive: a folder with a look of its own, gone INTO like a space
  //     (shared/settings.ts, AppSettings.archive). While you're in it, `tree`
  //     is the archive's contents and `activeSpaceFolder` is its folder. ---
  inArchive: boolean
  /** what sits at the top of the archive — the button's count */
  archiveTop: TreeNode[]
  /** go in, or come back out */
  onToggleArchive: () => void
  archiveQuery: string
  onArchiveQuery: (q: string) => void
  archiveHits: ArchiveHit[] | null
  /** how many names in the archive match the sidebar search, for the line
   *  under its results that offers to look there */
  archiveAlso: number
  /** go into the archive and search it for these words */
  onSearchArchive: (q: string) => void

  query: string
  onQuery: (q: string) => void
  deep: boolean
  onToggleDeep: () => void
  allSpaces: boolean
  onToggleAllSpaces: () => void
  searchHits: SearchHit[] | null
  /** name of the folder the results are being biased toward, for the results
   *  header; null when nothing's open to be close to. */
  searchContextLabel: string | null
  onOpenSearchHit: (hit: SearchHit, newTab?: boolean) => void
  update: UpdateStatus
  /** the notes showing in a column right now — the tape's player sits in the
   *  footer only while its note is not one of them (tabs/VoiceDeck.tsx) */
  notesOnScreen: string[]
  /** the tape player's ↗: back to its note, at the voice note */
  onGoToRecording: (note: string, rel: string) => void
  /** the 7-day recovery safety net (Settings-only) — see shared/workspace.ts */
  onRestoreRecovery: (ids: string[]) => void
  onPurgeRecovery: (ids?: string[]) => void
  /** run after a Settings → Transfer data import, so App re-reads the preset
   *  library (which that import changed outside App's knowledge) */
  onTransferChanged?: () => void
  /** Settings → Help → Tutorials → Try it: App puts the card's starting text in the
   *  practice note and opens it */
  onTryIt?: (text: string) => void
  /** Handed a function that opens one folder and closes the rest. An imperative
   *  handle, the same idiom as the editor's `editorRef`: the path bar lives in
   *  App and the tree state lives here, and passing the state up instead would
   *  make every expand/collapse a re-render of the whole window. */
  revealRef?: React.MutableRefObject<((folder: string) => void) | null>
  /** Collapse/expand this sidebar from outside — the View menu's Toggle
   *  Sidebar (Cmd/Ctrl+S). Imperative for the same reason `revealRef` is: the
   *  collapsed flag is this component's own local state and lifting it into App
   *  would make every expand and collapse re-render the whole window. */
  collapseRef?: React.MutableRefObject<(() => void) | null>

  actions: TreeActions & {
    onNewNote: () => void
    onNewFolder: () => void
    /** move these into the archive */
    onArchive: (paths: string[]) => void
    /** take these out of the archive, back to where they came from */
    onPutBack: (paths: string[], at?: { x: number; y: number }) => void
    /** an old note's "?" was clicked: ask "Want to archive?" under it */
    onAskArchive: (path: string, at: { x: number; y: number }) => void
    onRestoreFromBin: (ids: string[]) => void
    /** held file path, and the note it came out of (null if it wasn't in one) */
    onRevealHeld: (path: string, note: string | null) => void
    onPurge: (ids?: string[]) => void
    onPickVault: () => void
  }
}

/** The bin is a view over the list. The archive is not — it is a place you go
 *  into, like a space (the `inArchive` prop). */
type View = 'notes' | 'bin'

/** A nav-bar button (legacy's `TB`). */
function TB({
  onClick,
  active,
  title,
  children
}: {
  onClick: () => void
  active?: boolean
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      data-tip={title}
      aria-pressed={active}
      className={
        'press flex items-center gap-1.5 rounded-lg border-none px-2 py-1 text-[12px] font-medium outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-brand-300 ' +
        (active
          ? 'bg-accent-500/15 text-accent-600 hover:bg-accent-500/15'
          : 'bg-transparent text-accent-500 hover:bg-ink-300/15 hover:text-accent-600')
      }
    >
      {children}
    </button>
  )
}

/** The archive's sort picker (legacy's `SortMenu`). */
function SortMenu({
  value,
  onChange
}: {
  value: ArchiveSort
  onChange: (v: ArchiveSort) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const current = ARCHIVE_SORTS.find((o) => o.id === value) ?? ARCHIVE_SORTS[0]
  return (
    <span className="relative inline-flex">
      <button
        onClick={() => setOpen((o) => !o)}
        data-tip="Sort the archive"
        className="flex items-center gap-1 rounded border-none bg-transparent px-1 py-0.5 text-[11px] font-medium normal-case tracking-normal text-ink-400 outline-none transition-colors hover:bg-transparent hover:text-ink-900"
      >
        <Icon name="sort" className="h-3.5 w-3.5" />
        <span>{current.short}</span>
      </button>
      {open && (
        <>
          <span className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <span className="fade-in absolute right-0 top-7 z-40 w-max rounded-xl border border-ink-300/25 bg-surface p-1 shadow-float">
            {ARCHIVE_SORTS.map((o) => (
              <button
                key={o.id}
                onClick={() => {
                  onChange(o.id)
                  setOpen(false)
                }}
                className={
                  'flex w-full items-center gap-2 rounded-lg border-none px-2 py-1.5 text-left text-[12px] outline-none ' +
                  (o.id === value
                    ? 'bg-brand-500/15 text-brand-600 hover:bg-brand-500/15'
                    : 'bg-transparent text-ink-600 hover:bg-brand-500/[0.08] hover:text-ink-900')
                }
              >
                <span className={o.id === value ? 'opacity-100' : 'opacity-0'}>
                  <Icon name="check" className="h-3.5 w-3.5" />
                </span>
                {o.label}
              </button>
            ))}
          </span>
        </>
      )}
    </span>
  )
}

// Split rather than built by string surgery: Tailwind's scanner only sees class
// names that appear literally in the source.
const SECTION_TEXT = 'text-[11px] font-semibold uppercase tracking-wider text-ink-400'
const SECTION_HEAD = 'px-3 pb-1 pt-1 ' + SECTION_TEXT

/** How long a drag has to sit over an inactive space tab before it opens —
 *  the same number a closed folder and a tab use (dragHold.ts). */
const SPACE_HOVER_OPEN_MS = HOLD_TO_OPEN_MS

/** True only when the pointer has genuinely left `currentTarget`, rather than
 *  merely crossed onto something nested inside it.
 *
 *  `dragenter`/`dragleave` bubble exactly the way `mouseover`/`mouseout` do, so
 *  any drop target containing a child element fires a spurious "leave" the
 *  instant the pointer touches that child. That is what broke hold-to-open on a
 *  space tab with no custom emoji: its numbered fallback badge is a nested
 *  `<span>`, so crossing onto it cancelled the arming timer before it could
 *  elapse — while a tab WITH an emoji renders as bare text, has nothing to
 *  cross onto, and worked fine. An inconsistency down purely to which spaces
 *  happened to have an emoji set. */
function stillInside(e: React.DragEvent<HTMLElement>): boolean {
  const to = e.relatedTarget
  return to instanceof Node && e.currentTarget.contains(to)
}

export function Sidebar({
  spaceSlideClass,
  vaultName,
  vaultPath,
  tree,
  spaceUnreadable,
  workspace,
  openPath,
  settings,
  onChangeSettings,
  spaceActions,
  presets,
  presetActions,
  settingsJumpToSection,
  onSettingsJumpHandled,
  spaces,
  activeSpaceFolder,
  onSwitchSpace,
  looseNotes,
  inArchive,
  archiveTop,
  onToggleArchive,
  archiveQuery,
  onArchiveQuery,
  archiveHits,
  archiveAlso,
  onSearchArchive,
  query,
  onQuery,
  deep,
  onToggleDeep,
  allSpaces,
  onToggleAllSpaces,
  searchHits,
  searchContextLabel,
  onOpenSearchHit,
  update,
  notesOnScreen,
  onGoToRecording,
  onRestoreRecovery,
  onPurgeRecovery,
  onTransferChanged,
  onTryIt,
  revealRef,
  collapseRef,
  actions
}: Props): React.JSX.Element {
  const [view, setView] = useState<View>('notes')
  /** Emptying the bin one row at a time should end the same way the "Empty
   *  recycle bin" button does: back on your notes. Restoring or deleting the
   *  last item otherwise leaves you staring at an empty shelf, having to find
   *  the way out yourself. Driven off the count rather than the two handlers
   *  because either of them can be the one that empties it, and the workspace
   *  only comes back from main a tick later. */
  /** The scrolling list. Dragging a note to a folder off the bottom of a long
   *  sidebar needs the same edge-scroll the editor has, and for the same
   *  reason: on a trackpad the fingers that would scroll are holding the drag.
   *
   *  Native listeners in an effect rather than an `onDragOver` prop, and in the
   *  CAPTURE phase: rows and TreeViews have drag handlers of their own, and one
   *  of them calling `stopPropagation` would otherwise make the pointer
   *  invisible to this exactly where it matters most — over the rows. */
  const listRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const scroller = createEdgeScroller(el)
    const over = (e: DragEvent): void => scroller.track(e.clientY)
    const end = (): void => scroller.stop()
    el.addEventListener('dragover', over, true)
    // On window, because a drag can end anywhere — including outside it, which
    // fires `dragend` on the source and nothing on this element at all.
    window.addEventListener('drop', end, true)
    window.addEventListener('dragend', end, true)
    return () => {
      scroller.stop()
      el.removeEventListener('dragover', over, true)
      window.removeEventListener('drop', end, true)
      window.removeEventListener('dragend', end, true)
    }
  }, [])

  const trashCount = workspace.trash.length
  const hadTrash = useRef(trashCount)
  useEffect(() => {
    const before = hadTrash.current
    hadTrash.current = trashCount
    if (view === 'bin' && before > 0 && trashCount === 0) setView('notes')
  }, [trashCount, view])
  const [selection, setSelection] = useState<Selection>({ paths: new Set() })
  const [dragging, setDragging] = useState<string[] | null>(null)
  // Which folders are open. ONE set for all four TreeViews (archive, pinned,
  // main, loose): "open this folder and close every other one" has to have a
  // single answer, and before this each tree kept its own — so the same folder
  // could be open in one and shut in another.
  //
  // Starts empty, which is what the sidebar has always done: every folder shut
  // until you open it. Not persisted, also as before — this is a change of
  // representation, not of behaviour.
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [revealTarget, setRevealTarget] = useState<string | null>(null)
  const toggleExpand = useCallback((path: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
    setRevealTarget(null) // a manual toggle ends whatever the last reveal set up
  }, [])

  /** Open `folder` and its ancestors, and close EVERY other folder in the
   *  sidebar. Driven by the path bar: the point of clicking a crumb is to see
   *  what else is in that folder, and leaving eight other folders open is the
   *  thing that made you look at the crumb in the first place.
   *
   *  `ancestorsOf` gives exactly the chain and nothing else, so "collapse
   *  everything else" is not a separate step — it is what a fresh set means. */
  const revealFolder = useCallback((folder: string): void => {
    setView('notes') // revealing into the archive or the bin would show nothing
    setExpanded(ancestorsOf(folder))
    setRevealTarget(folder)
  }, [])
  if (revealRef) revealRef.current = revealFolder
  // Saved with the settings, so a restart keeps it (Reuben, 2026-10-26).
  const archiveSort = settings.archiveSort
  const setArchiveSort = (v: ArchiveSort): void => onChangeSettings({ archiveSort: v })
  // "Hold over a space to open it": which inactive space tab (if any) a drag
  // is currently sitting over, armed to switch after SPACE_HOVER_OPEN_MS. The
  // timer id lives in a ref (it's fired imperatively, not read by render).
  const [armingSpace, setArmingSpace] = useState<string | null>(null)
  const spaceHoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // What a drop on a space button, the bin or the archive does — one copy each,
  // used by the drop itself and by a drop Chromium loses (dragLeaveGuard.ts).
  const dropOnSpace = (carry: string[], folder: string, on: boolean): void => {
    clearSpaceHover()
    // At the top of that space, as the space buttons' comment says — for the
    // space you're in too, which put it at the bottom until 2026-11-19.
    const top = on ? splitMoved(shownTree, workspace, space.freeArrange).rest[0] : undefined
    actions.onMove(carry, folder, top ? top.path : null, false, on) // into this space's list: a pinned note unpins
    if (!on) onSwitchSpace(folder)
    setDragging(null)
    clearSel()
  }
  const dropInBin = (carry: string[] | null): void => {
    if (carry) {
      actions.onTrash(carry)
      flipLid()
      clearSel()
    }
    setDragging(null)
    setDropZone(null)
  }
  const dropInArchive = (carry: string[] | null): void => {
    if (carry && !inArchive) {
      actions.onArchive(carry)
      flipArchiveLid()
      clearSel()
    }
    setDragging(null)
    setDropZone(null)
  }

  // Pinned as a drop target (the section's handlers, below).
  const [pinLit, setPinLit] = useState(false)
  const pinBox = useRef<HTMLDivElement | null>(null)
  useClearWhenPointerLeaves(pinLit, pinBox, () => setPinLit(false))
  useEffect(() => {
    if (!dragging) setPinLit(false)
  }, [dragging])
  /** In Pinned already: pinned itself, or inside a pinned folder (shown under it there). A drop
   *  on Pinned's heading or a gap beside the folder's rows, while rearranging that folder,
   *  pinned such a note a second time on its own (bug scan 2026-12-07, item 15). */
  const inPinned = (p: string): boolean => {
    if (workspace.entries[p]?.pinned) return true
    for (let i = p.lastIndexOf('/'); i > 0; i = p.lastIndexOf('/', i - 1)) {
      if (workspace.entries[p.slice(0, i)]?.pinned) return true
    }
    return false
  }
  /** Something in it isn't in Pinned yet. Dragging what is all there already over Pinned is
   *  rearranging nothing — no light, no drop. */
  const canPin = (carry: string[]): boolean => carry.some((p) => !inPinned(p))
  const pinDropped = (carry: string[]): void => {
    actions.onTogglePin(carry.filter((p) => !inPinned(p)), true)
    setPinLit(false)
    setDragging(null)
    clearSel()
  }

  const clearSpaceHover = (): void => {
    if (spaceHoverTimer.current) {
      clearTimeout(spaceHoverTimer.current)
      spaceHoverTimer.current = null
    }
    setArmingSpace(null)
  }
  // The drag can end without ever completing a drop on a tab — released
  // elsewhere, or cancelled with Escape — so an armed timer has to be
  // cancelled the moment dragging stops, not only from onDrop/onDragLeave.
  useEffect(() => {
    if (!dragging) clearSpaceHover()
  }, [dragging])
  // Right-click on a space tab, and the confirm dialog it can open. Testers
  // didn't find Settings → Spaces' own delete control, so the same action is
  // offered from where they were actually looking. Both a portalled
  // <ContextMenu> and the confirm dialog below, same as Settings.tsx's own
  // modal — the sidebar's backdrop-blur makes it a containing block for any
  // `position: fixed` inside it (CLAUDE.md), so neither can render in place.
  const [spaceMenu, setSpaceMenu] = useState<{ x: number; y: number; space: Space } | null>(null)
  const [spaceDeleteTarget, setSpaceDeleteTarget] = useState<Space | null>(null)
  const [keepSpacePreset, setKeepSpacePreset] = useState(false)
  const [deletingSpace, setDeletingSpace] = useState(false)
  const [dropZone, setDropZone] = useState<'archive' | 'trash' | null>(null)
  const [lidClick, setLidClick] = useState(false)
  const [archiveLidClick, setArchiveLidClick] = useState(false)

  // Collapse + resize, under live evaluation — not yet logged to CHANGELOG.md's
  // Unreleased (see CLAUDE.md "Tracking pending changes"); ask before adding it
  // once it's been tried here. Ported from the legacy prototype
  // (legacy/src/App.jsx), which stays legacy-only per rule 8.
  const SIDEBAR_MIN = 200
  const SIDEBAR_MAX = 480
  const SIDEBAR_DEFAULT = 288
  const SIDEBAR_NARROW = 220
  const [collapsed, setCollapsed] = useState(false)
  // The panel icon is ONE object that travels (Reuben, 2026-09-25: it
  // "glitches"). It used to be two: the header's collapse button slid away with
  // the panel while a separate "show sidebar" button faded up in the corner, on
  // top of the tab strip's bookmark — and on the way back that button vanished
  // in a frame. Now the corner button starts exactly where the header button
  // was, glides to the corner as the panel slides out, and glides back to hand
  // over to the header button when it slides in. `returning` keeps it mounted
  // for that trip home; the header button is hidden while the corner one is
  // out, so there is never a second icon on screen.
  const [returning, setReturning] = useState(false)
  const headerBtn = useRef<HTMLButtonElement>(null)
  const cornerBtn = useRef<HTMLButtonElement>(null)
  // …and once it has landed it gets out of the way (Reuben, 2026-09-25: it sat
  // on top of the tab strip's bookmark and hid it). `peek` is whether it is out
  // in the corner; otherwise it is tucked off the window's left edge. Set with
  // the collapse itself, so it lands visible and you see where it went.
  const [peek, setPeek] = useState(false)
  const peekRef = useRef(false)
  // Settings → Sidebar → "Left or right" (Reuben, 2026-12-15). On the right, everything that hugs the
  // window's left edge hugs its right one instead: the edge line, the resize strip, the
  // slide-away, the corner button and the push-the-edge reveal.
  const onRight = activeSpace(settings).sidebarSide === 'right'
  peekRef.current = peek
  const shut = (next: boolean): void => {
    setCollapsed(next)
    setReturning(!next && motionOn())
    setPeek(next)
  }

  // Reaching for it: push the pointer against the window's left edge (any
  // height) or into the very top-left corner and it nudges out. It stays while
  // the pointer is on or near it, and tucks away a moment after it leaves.
  // Hovering the bookmark itself never brings it out — that is the point.
  useEffect(() => {
    if (!collapsed) return
    const EDGE = 8 // px in from the window's edge, or down from the top near the corner
    let timer = 0
    const tuckIn = (ms: number): void => {
      if (timer) return
      timer = window.setTimeout(() => {
        timer = 0
        setPeek(false)
      }, ms)
    }
    const stay = (): void => {
      window.clearTimeout(timer)
      timer = 0
      setPeek(true)
    }
    // landed in the corner: hold a beat so you see where it went, then tuck
    tuckIn(SIDEBAR_SLIDE_MS + 450)
    const onMove = (e: PointerEvent): void => {
      const x = e.clientX
      const y = e.clientY
      // Measured from the sidebar's own side of the window.
      const fromEdge = onRight ? window.innerWidth - x : x
      if (fromEdge <= EDGE || (y <= EDGE && fromEdge <= 64)) return stay()
      if (!peekRef.current) return
      const r = cornerBtn.current?.getBoundingClientRect()
      const near = !!r && x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12
      if (near) stay()
      else tuckIn(300)
    }
    // A window that is not against the screen's edge: the pointer leaves
    // through its left side instead of stopping there, so that counts too.
    const onLeave = (e: MouseEvent): void => {
      if ((onRight ? window.innerWidth - e.clientX : e.clientX) <= EDGE * 2) stay()
    }
    window.addEventListener('pointermove', onMove)
    document.documentElement.addEventListener('mouseleave', onLeave)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('mouseleave', onLeave)
    }
  }, [collapsed, onRight])
  // Assigned on every render, like `revealRef` above — the ref is only ever
  // read from an event (a menu command), never during one of these renders, so
  // it is always the current setter by the time anything calls it.
  if (collapseRef) collapseRef.current = () => shut(!collapsed)

  // The icon's trip, on the panel's own timing so the two arrive together.
  // Measured before paint, so its first frame is already in the right place.
  useLayoutEffect(() => {
    const corner = cornerBtn.current
    const header = headerBtn.current
    if (!corner || !header) return
    if (!motionOn()) {
      setReturning(false)
      return
    }
    const look = (el: HTMLElement): Keyframe => {
      const s = getComputedStyle(el)
      return {
        backgroundColor: s.backgroundColor,
        borderColor: s.borderColor,
        boxShadow: s.boxShadow,
        backdropFilter: s.backdropFilter,
        color: s.color
      }
    }
    // Where it is now: part-way along if a trip was cut short (Cmd/Ctrl+S
    // pressed twice quickly), otherwise the header button's spot.
    const trip = corner.getAnimations().find((a) => a.id === 'sb-icon')
    const was = corner.getBoundingClientRect()
    const wasLook = trip ? look(corner) : null
    trip?.cancel()
    const restLook = look(corner)
    // The header button's resting spot, from layout offsets rather than its
    // rect: the panel is mid-slide, and offsets ignore that transform.
    const aside = header.closest('aside')
    if (!aside) return
    let hx = 0
    let hy = 0
    for (let el: HTMLElement | null = header; el && el !== aside; el = el.offsetParent as HTMLElement | null) {
      hx += el.offsetLeft
      hy += el.offsetTop
    }
    const box = aside.getBoundingClientRect()
    const home = { x: box.left + hx + header.offsetWidth / 2, y: box.top + hy + header.offsetHeight / 2 }
    // Its own corner spot, from layout too: when it is coming home from tucked
    // away, its CSS transform is still mid-change and a rect would include it.
    // (It is position: fixed, so these offsets are from the window's corner.)
    const at = { x: corner.offsetLeft + corner.offsetWidth / 2, y: corner.offsetTop + corner.offsetHeight / 2 }
    const move = (p: { x: number; y: number }): string => `translate(${p.x - at.x}px, ${p.y - at.y}px)`
    // The header button has no fill, border or shadow; the corner one does.
    const homeLook: Keyframe = {
      backgroundColor: 'rgba(0, 0, 0, 0)',
      borderColor: 'rgba(0, 0, 0, 0)',
      boxShadow: 'none',
      backdropFilter: 'blur(0px)',
      color: getComputedStyle(header).color
    }
    const opts = { duration: SIDEBAR_SLIDE_MS, easing: SIDEBAR_SLIDE_EASE, id: 'sb-icon' }
    if (collapsed) {
      const from = trip ? { x: was.left + was.width / 2, y: was.top + was.height / 2 } : home
      corner.animate(
        [
          { transform: move(from), ...(wasLook ?? homeLook) },
          // takes on its button fill early, so it reads as its own object
          // before it reaches the tab strip
          { offset: 0.6, ...restLook },
          { transform: 'none', ...restLook }
        ],
        opts
      )
    } else {
      const from = { x: was.left + was.width / 2, y: was.top + was.height / 2 }
      const back = corner.animate(
        [
          { transform: move(from), ...(wasLook ?? restLook) },
          { offset: 0.4, ...homeLook },
          { transform: move(home), ...homeLook }
        ],
        { ...opts, fill: 'forwards' }
      )
      back.onfinish = () => setReturning(false)
    }
  }, [collapsed])
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT)
  const [resizing, setResizing] = useState(false)
  const narrow = !collapsed && sidebarWidth <= SIDEBAR_NARROW
  // Arranging belongs to the active space. Derived here rather than taken as a
  // second prop: this component has to keep the whole `settings` object anyway
  // to forward it to SettingsButton, and two props could disagree.
  const space = activeSpace(settings)
  // Icon-only nav buttons: automatic once the sidebar's dragged narrow, or
  // permanent if the user opted in under the space's Arranging settings.
  const compactNav = narrow || space.compactNav
  const startResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      const startX = e.clientX
      const startWidth = sidebarWidth
      setResizing(true)
      const onMove = (ev: MouseEvent): void => {
        // On the right the strip is the sidebar's LEFT edge: dragging it left widens it.
        const by = onRight ? startX - ev.clientX : ev.clientX - startX
        setSidebarWidth(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, startWidth + by)))
      }
      const onUp = (): void => {
        setResizing(false)
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [sidebarWidth, onRight]
  )

  const inBin = view === 'bin'
  // Each place has its own search: the archive's box while you're in it, the
  // sidebar's everywhere else.
  const searching = inArchive ? archiveHits !== null : searchHits !== null
  const selCount = selection.paths.size
  const clearSel = useCallback((): void => setSelection({ paths: new Set() }), [])

  // The tree settles back in when you come back to it — from a search, the bin
  // or the archive — with the same small rise those three views already arrive
  // with (`.fade-in`); it was the one view that snapped in. Animates the list's
  // own scroller rather than wrapping the tree in a new element, so the
  // right-click on empty space and every drop target keep the same boxes.
  // WAAPI with no fill, so nothing is left holding a transform afterwards.
  const onTree = !searching && !inBin
  const wasOnTree = useRef(onTree)
  useLayoutEffect(() => {
    const back = onTree && !wasOnTree.current
    wasOnTree.current = onTree
    if (!back || !motionOn()) return
    listRef.current?.animate(
      [
        { opacity: 0, transform: 'translate3d(0, 5px, 0)' },
        { opacity: 1, transform: 'none' }
      ],
      { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    )
  }, [onTree])

  // Escape leaves selection mode. It is one of exactly two ways out (the other
  // is the Clear button below) — clicking the background deliberately does not
  // clear any more, because in this mode a plain click on a row SELECTS, and a
  // near-miss onto the background used to throw the whole set away.
  // Not capture-phase: the settings modal and the popovers listen in capture and
  // stop propagation, so an open dialog still gets Escape first.
  useEffect(() => {
    if (selCount === 0) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') clearSel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selCount, clearSel])

  // The bin lid hinges open when something goes in — the cue that it landed.
  const flipLid = (): void => {
    setLidClick(true)
    setTimeout(() => setLidClick(false), 420)
  }
  const lidOpen = lidClick || dropZone === 'trash'

  // Same cue on the archive chest.
  const flipArchiveLid = (): void => {
    setArchiveLidClick(true)
    setTimeout(() => setArchiveLidClick(false), 420)
  }
  const archiveLidOpen = archiveLidClick || dropZone === 'archive'
  const archivePress = useMemo(() => createPress(), [])

  // Live tree = everything not archived; pinned entries are hoisted out of it
  // into their own section so they can't appear twice.
  const live = useMemo(() => withoutArchived(tree, workspace), [tree, workspace])
  const hoisted = useMemo(() => pinnedPathSet(live, workspace), [live, workspace])
  const pinned = useMemo(() => pinnedRoots(live, workspace), [live, workspace])
  const mainTree = useMemo(() => withoutPinned(live, hoisted), [live, hoisted])

  // In the archive, the top level follows the sort picked beside its heading
  // (most recently archived first, unless you choose otherwise); "Custom
  // order" hands it back to the drag order every space has. Below the top,
  // folders keep their own order as they do anywhere.
  const archiveSorted = inArchive && archiveSort !== 'custom'
  const shownTree = useMemo(
    () => (archiveSorted ? sortArchived(mainTree, workspace, archiveSort) : mainTree),
    [archiveSorted, mainTree, workspace, archiveSort]
  )

  // The archive search's keyboard cursor: which result ↓/↑ are on. Back to none
  // whenever the words change, so Enter opens the best match for what is
  // typed, not a row that has since moved.
  const [archCursor, setArchCursor] = useState(-1)
  useEffect(() => setArchCursor(-1), [archiveQuery])
  const archiveInput = useRef<HTMLInputElement | null>(null)
  const openArchiveHit = (i: number, newTab: boolean): void => {
    const h = archiveHits?.[i]
    if (!h) return
    if (h.doc.type === 'dir') revealInArchive(h.doc.path)
    else actions.onOpen(h.doc.path, newTab)
  }
  /** A folder found by the archive's search: clear the search and open the
   *  folder in the archive's tree, scrolled into view. */
  const revealInArchive = (path: string): void => {
    onArchiveQuery('')
    setExpanded(ancestorsOf(path))
    setRevealTarget(path)
  }

  // Sidebar owns the selection, so it is the only place that can answer "is the
  // row you right-clicked part of a set?" — App builds the menu and TreeView
  // renders the row, and neither of them knows. Colouring has acted on the whole
  // selection since the hover swatch existed; widening here is what keeps that
  // true now that the menu is the way in (see App's `openMenu`).
  const treeActions: TreeActions = {
    ...actions,
    onContext: (e, node) =>
      actions.onContext(
        e,
        node,
        node && selection.paths.has(node.path) ? [...selection.paths] : undefined
      )
  }

  const commonTreeProps = {
    expanded,
    onToggleExpand: toggleExpand,
    revealTarget,
    workspace,
    openPath,
    freeArrange: space.freeArrange,
    colorStyle: space.colorStyle,
    colorInherit: space.colorInherit,
    colorFadeNested: space.colorFadeNested,
    selection,
    onSelectionChange: setSelection,
    dragging,
    onDragging: setDragging,
    // A drop in the gaps between rows (under an open folder, beside the "Moved"
    // divider) lands at the top of the space you're in — or of the archive —
    // not at the top of the whole vault, outside every space.
    rootDir: activeSpaceFolder,
    ...treeActions
  }

  return (
    <>
    <aside
      // `--sb-w` lets the contents keep the full width while the aside itself
      // closes, so collapsing slides them away instead of squeezing them
      // (app.css, `.sidebar-shell`).
      style={{ width: collapsed ? 0 : sidebarWidth, '--sb-w': `${sidebarWidth}px` } as React.CSSProperties}
      className={
        'sidebar-shell relative flex h-full shrink-0 select-none flex-col overflow-hidden bg-surface/45 backdrop-blur ' +
        (onRight ? 'sb-right ' : '') +
        (collapsed ? 'sb-shut ' : onRight ? 'border-l border-ink-300/25 ' : 'border-r border-ink-300/25 ') +
        (resizing ? '' : 'sb-glide ') +
        (compactNav ? 'sidebar-narrow' : '')
      }
      onContextMenu={(e) => {
        if (e.target === e.currentTarget) actions.onContext(e, null)
      }}
    >
      {/* Under live evaluation (see note above the state block) — drag the
          right edge to resize. Transition is suspended mid-drag so React
          state, not the browser's cursor, drives it. */}
      {!collapsed && (
        <div
          onMouseDown={startResize}
          className={
            'sb-handle absolute top-0 z-40 h-full w-1.5 cursor-col-resize select-none ' +
            (onRight ? 'left-0 ' : 'right-0 ') +
            (resizing ? 'bg-brand-400/60' : 'hover:bg-brand-400/40')
          }
        />
      )}
      {/* The header is the vault name alone — the archive toggle moved down to
          the bottom strip, beside the bin, since both are shelf views and they
          read as a pair there. */}
      <div className="flex items-center gap-2 px-4 pt-4 pb-2.5">
        <img src={logoLight} alt="" className="app-logo-mark app-logo-mark-light h-7 w-7 shrink-0" />
        <img src={logoDark} alt="" className="app-logo-mark app-logo-mark-dark h-7 w-7 shrink-0" />
        <p className="min-w-0 flex-1 truncate font-display text-lg font-semibold text-ink-900" data-tip={vaultName}>
          {vaultName}
        </p>
        <button
          ref={headerBtn}
          onClick={() => shut(true)}
          data-tip={'Collapse sidebar  (Cmd/Ctrl+S)'}
          className={
            'press flex shrink-0 items-center justify-center rounded-lg border-none bg-transparent p-1.5 text-ink-400 outline-none transition duration-200 hover:bg-ink-300/15 hover:text-ink-900 focus-visible:ring-2 focus-visible:ring-brand-300 ' +
            // `invisible`, not opacity: it has to go in the same frame the
            // corner button takes its place, and opacity is on its transition.
            (collapsed || returning ? 'invisible' : '') +
            // On the right it sits at the header's notes-side end, like it does on the left.
            (onRight ? ' order-first' : '')
          }
        >
          <Icon name="panelLeft" className={'h-4 w-4' + (onRight ? ' -scale-x-100' : '')} />
        </button>
      </div>

      {/* Each place its own search: the archive's box while you're in it.
          Keyed, so the swap fades in rather than snapping. */}
      {inArchive ? (
        <div key="arch-search" className="fade-in">
          <ArchiveSearchBar
            query={archiveQuery}
            onQuery={onArchiveQuery}
            inputRef={archiveInput}
            activeId={archiveHits && archCursor >= 0 && archiveHits[archCursor] ? archRowId(archiveHits[archCursor].doc.path) : undefined}
            onStep={(by) => {
              const n = archiveHits?.length ?? 0
              if (!n) return
              setArchCursor((c) => (c < 0 ? (by > 0 ? 0 : n - 1) : Math.min(n - 1, Math.max(0, c + by))))
            }}
            onEnter={(newTab) => openArchiveHit(archCursor >= 0 ? archCursor : 0, newTab)}
          />
        </div>
      ) : (
        <SearchBar
          query={query}
          onQuery={onQuery}
          deep={deep}
          onToggleDeep={onToggleDeep}
          allSpaces={allSpaces}
          onToggleAllSpaces={onToggleAllSpaces}
        />
      )}

      {/* Hidden in the bin: nothing here applies to it. The archive keeps it —
          it is a place like a space, and you can make notes and folders in it. */}
      <div
        className={
          'flex items-center justify-center gap-1 px-3 pb-1.5 ' + (inBin ? 'hidden' : '')
        }
      >
        <TB onClick={actions.onNewNote} title="New note (Ctrl+N)">
          <Icon name="filePlus" className="h-4 w-4" />
          <span className="tb-label">Note</span>
        </TB>
        <TB onClick={actions.onNewFolder} title="New folder">
          <Icon name="folderPlus" className="h-4 w-4" />
          <span className="tb-label">Folder</span>
        </TB>
      </div>

      {/* From the FIRST item, not the second. The bar is what tells you the
          sidebar has changed mode — that a plain click now selects rather than
          opens — and it carries the only way out besides Escape. Showing it
          only at two left the one-item state looking like nothing had
          happened, with clicking around silently building a set. */}
      {/* Two rows, not one. The count and the actions share the top line and the
          hint sits under it — a single flex line put "N selected · click rows to
          add · drag to move them together" beside two buttons, which wrapped at
          any count above one, and wrapped at ONE the moment the Colour button
          joined Clear (2026-09-05). Splitting it fixes the bar's height at two
          lines whatever is selected, instead of it growing under your cursor as
          you add rows. */}
      {selCount > 0 && (
        <div className="sb-inset fade-in mx-3 mb-1.5 rounded-lg bg-brand-50 px-3 py-1.5 text-[11px] text-brand-600">
          <div className="flex items-center gap-2">
            <span className="flex-1 truncate font-medium">{selCount} selected</span>
            {/* The second way to a colour, and the only one that reaches a whole
                set in one gesture now that the row's hover swatch is gone.
                Anchored to the button, which is what the popover measures
                against. */}
            <button
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                actions.onPickColor([...selection.paths], {
                  left: box.left,
                  top: box.top,
                  bottom: box.bottom
                })
              }}
              data-tip={selCount > 1 ? `Colour these ${selCount}` : 'Colour this one'}
              className="shrink-0 rounded border-none bg-transparent px-1.5 py-0.5 text-ink-500 outline-none transition-colors hover:bg-transparent hover:text-ink-900"
            >
              Colour
            </button>
            <button
              onClick={clearSel}
              data-tip="Leave selection mode (Esc)"
              className="shrink-0 rounded border-none bg-transparent px-1.5 py-0.5 text-ink-500 outline-none transition-colors hover:bg-transparent hover:text-ink-900"
            >
              Clear
            </button>
          </div>
          <p className="pt-0.5 text-ink-500">
            Click rows to add{selCount > 1 ? ' · drag to move them together' : ''}
          </p>
        </div>
      )}

      {/* ---- the list ---- */}
      <div className={'space-vt-side relative min-h-0 flex-1 overflow-hidden ' + spaceSlideClass}>
        <div
          ref={listRef}
          className={
            'h-full overflow-y-auto px-2 pt-1.5 ' +
            ((inBin && workspace.trash.length > 0) || (!inBin && (dragging || selCount > 0))
              ? 'pb-16'
              : 'pb-3')
          }
          // No clear-on-background-click. In selection mode a plain click on a
          // row selects it, so the background is one slip away from every row —
          // and losing a set you built over a dozen clicks to a near-miss is
          // the failure this mode exists to avoid. Escape and Clear, only.
          onContextMenu={(e) => {
            if (e.target === e.currentTarget) actions.onContext(e, null)
          }}
          // Catches a drag released in the dead space below the rendered rows —
          // each TreeView's own box is only as tall as its content, so the rest
          // of this scrollable pane (often most of the sidebar) had no drop
          // target at all. Any row or TreeView background that already claimed
          // the drag calls stopPropagation in its own onDrop, so this only fires
          // when nothing more specific did — i.e. genuinely empty space. Drops
          // land at the bottom of the active space's list, and a line under the
          // list says so (2026-11-18). The strip ABOVE the notes list takes no
          // drop: overshooting the top used to send a note to the bottom.
          onDragOver={(e) => {
            if (inBin || searching || !dragging) return
            if (dragging.some((p) => activeSpaceFolder === p || activeSpaceFolder.startsWith(p + '/')))
              return
            const list = listRef.current?.querySelector<HTMLElement>('[data-tree-mode="tree"]')
            if (list && e.clientY < list.getBoundingClientRect().bottom) {
              clearEndLine()
              withdrawDrop(e.currentTarget)
              return
            }
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            list?.classList.add('tree-drop-end')
            const carry = dragging
            offerDrop(e.currentTarget, () => {
              actions.onMove(carry, activeSpaceFolder, null, false, true)
              clearSel()
            })
          }}
          onDragLeave={(e) => {
            // Left the pane (onto the bin/archive bar, a note): judged by what is
            // under the pointer now — a drag event may carry no relatedTarget.
            if (e.clientX === 0 && e.clientY === 0) return // a leave with no position
            const under = document.elementFromPoint(e.clientX, e.clientY)
            if (!under || !e.currentTarget.contains(under)) {
              clearEndLine()
              withdrawDrop(e.currentTarget)
            }
          }}
          onDrop={(e) => {
            if (inBin || searching || !dragging) return
            clearEndLine()
            e.preventDefault()
            // Same rule as onDragOver: only below the notes list.
            const list = listRef.current?.querySelector<HTMLElement>('[data-tree-mode="tree"]')
            if (list && e.clientY < list.getBoundingClientRect().bottom) {
              setDragging(null)
              return
            }
            actions.onMove(dragging, activeSpaceFolder, null, false, true)
            setDragging(null)
            clearSel()
          }}
        >
          {/* a search outranks the bin view: it is what you're doing right now */}
          {searching && inArchive && archiveHits ? (
            <ArchiveResults
              hits={archiveHits}
              cursor={archCursor}
              activePath={openPath}
              onOpen={(path, newTab) => actions.onOpen(path, newTab)}
              onReveal={revealInArchive}
              onPoint={setArchCursor}
            />
          ) : searching && searchHits ? (
            <>
              <SearchResults
                hits={searchHits}
                activePath={openPath}
                onOpen={onOpenSearchHit}
                deep={deep}
                archivedCount={searchHits.filter((h) => h.archived).length}
                contextLabel={searchContextLabel}
              />
              {/* The sidebar search leaves the archive out — it has its own —
                  but says when the archive has matches too, and one click
                  carries the words across. */}
              {archiveAlso > 0 && (
                <button
                  onClick={() => onSearchArchive(query)}
                  className="fade-in mx-1 mt-2 flex w-[calc(100%-0.5rem)] items-center gap-2 rounded-lg border-none bg-transparent px-2 py-1.5 text-left text-[12px] text-ink-500 outline-none transition-colors hover:bg-ink-300/15 hover:text-ink-900 focus-visible:ring-2 focus-visible:ring-brand-300"
                >
                  <span className="shrink-0 text-accent-500">
                    <ArchiveIcon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {archiveAlso} {searchHits.length ? 'more ' : ''}in the archive
                  </span>
                  <Icon name="chevron" className="h-3.5 w-3.5 shrink-0 text-ink-300" />
                </button>
              )}
            </>
          ) : inBin ? (
            workspace.trash.length ? (
              <div className="fade-in">
                <p className={SECTION_HEAD}>
                  Bin · {workspace.trash.length} item{workspace.trash.length === 1 ? '' : 's'}
                </p>
                {workspace.trash.map((item) => {
                  // A photo in here is not a note, and restoring it doesn't do
                  // what restoring a note does — see MediaBadge.tsx.
                  const media = item.type === 'file' ? mediaIcon(item.name) : null
                  return (
                  <div
                    key={item.id}
                    className="tree-row group flex items-center pr-1.5 text-left hover:bg-surface/70"
                    style={{ paddingLeft: 'var(--row-pad0)' }}
                  >
                    <span className="shrink-0 text-ink-300">
                      <Icon name={media ?? (item.type === 'dir' ? 'folder' : 'doc')} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="tree-title truncate font-medium text-ink-900">
                        {media ? item.name : item.name.replace(/\.md$/i, '')}
                      </span>
                      <span className="tree-sub truncate text-ink-500">
                        Deleted {onDate(item.deletedAt)} · from {item.from}
                      </span>
                    </span>
                    {media && <MediaTag hasOrigin={!!item.media} />}
                    {/* A binned file physically lives in `.mdnotes/trash/`, and
                        `.mdnotes` is a DOT-folder — Finder and File Explorer
                        both hide it. Without this, "it's in the bin, safe" is
                        true and completely unverifiable: you cannot go and look
                        at your own photo. */}
                    <button
                      onClick={() =>
                        actions.onRevealHeld(
                          heldPath(TRASH_DIR, item.id, item.name),
                          item.media?.note ?? null
                        )
                      }
                      data-tip="Show me this file on my computer"
                      className="shrink-0 rounded border-none bg-transparent p-0.5 text-ink-300 outline-none transition-colors hover:bg-transparent hover:text-ink-900"
                    >
                      <Icon name="folder" />
                    </button>
                    <button
                      onClick={() => actions.onRestoreFromBin([item.id])}
                      data-tip="Put back"
                      className="shrink-0 rounded border-none bg-transparent p-0.5 text-ink-300 outline-none transition-colors hover:bg-transparent hover:text-ink-900"
                    >
                      <Icon name="restore" />
                    </button>
                    <button
                      onClick={() => actions.onPurge([item.id])}
                      data-tip="Delete permanently"
                      className="shrink-0 rounded border-none bg-transparent p-0.5 text-ink-300 outline-none transition-colors hover:bg-transparent hover:text-ink-900"
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                  )
                })}
              </div>
            ) : (
              <div className="fade-in px-4 py-10 text-center">
                <p className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-surface/70 text-ink-400">
                  <BinIcon className="h-4 w-4" />
                </p>
                <p className="text-sm text-ink-500">The bin is empty.</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-300">
                  Deleted notes wait here until you empty it — nothing leaves your disk before that.
                </p>
              </div>
            )
          ) : inArchive && tree.length === 0 ? (
            <div className="fade-in px-4 py-10 text-center">
              <p className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-surface/70 text-ink-400">
                <ArchiveIcon className="h-4 w-4" />
              </p>
              <p className="text-sm text-ink-500">Your archive is empty.</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-300">
                Drag a note or folder onto the archive button below, or right-click it and choose Move
                to archive. It goes into the Archive folder in your vault, and Put back returns it to
                where it came from.
              </p>
            </div>
          ) : (
            <>
              {/* The archive's heading: what it holds, and how the top of it is
                  sorted. Only in the archive — a space has no heading here. */}
              {inArchive && (
                <div className="flex items-center gap-1 px-3 pb-1 pt-1">
                  <p className={'min-w-0 flex-1 ' + SECTION_TEXT}>
                    Archive · {tree.length} item{tree.length === 1 ? '' : 's'}
                  </p>
                  <SortMenu value={archiveSort} onChange={setArchiveSort} />
                </div>
              )}
              {pinned.length > 0 && (
                <div
                  ref={pinBox}
                  className={'pin-zone mb-2' + (pinLit ? ' pin-lit' : '')}
                  // Drag a note or folder onto Pinned — its heading, a pinned note, a gap —
                  // and it is pinned (Reuben, 2026-11-19). A pinned FOLDER still takes it
                  // inside: its row lights and stops the event, so this side only hears what
                  // the rows let through. Capture first, so a pinned folder's light turns
                  // this one off.
                  onDragOverCapture={() => setPinLit(false)}
                  onDragOver={(e) => {
                    const carry = dragging
                    if (!carry || !canPin(carry)) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    clearEndLine()
                    setPinLit(true)
                    offerDrop(e.currentTarget, () => pinDropped(carry))
                  }}
                  onDragLeave={(e) => {
                    if (stillInside(e)) return
                    setPinLit(false)
                    withdrawDrop(e.currentTarget)
                  }}
                  onDrop={(e) => {
                    const carry = dragging
                    if (!carry || !canPin(carry)) return
                    e.preventDefault()
                    e.stopPropagation()
                    pinDropped(carry)
                  }}
                >
                  <p className={'flex items-center gap-1.5 ' + SECTION_HEAD}>
                    <span className="text-brand-500">
                      <Icon name="starFilled" className="h-3.5 w-3.5" />
                    </span>{' '}
                    Pinned
                  </p>
                  <TreeView {...commonTreeProps} nodes={pinned} mode="pinned" />
                  <div className="mx-3 mt-2 border-b border-ink-300/20" />
                </div>
              )}

              {mainTree.length > 0 && pinned.length > 0 && <p className={SECTION_HEAD}>Notes</p>}
              <TreeView
                {...commonTreeProps}
                nodes={shownTree}
                mode="tree"
                sortedTop={archiveSorted}
                monthHeadings={
                  inArchive && settings.archiveByMonth && (archiveSort === 'recent' || archiveSort === 'oldest')
                }
                archive={inArchive ? { onPutBack: actions.onPutBack } : undefined}
                askArchive={inArchive ? undefined : actions.onAskArchive}
              />

              {/* An unreadable space says so even when loose notes are listed below it. */}
              {mainTree.length === 0 && pinned.length === 0 && (spaceUnreadable || looseNotes.length === 0) && (
                <p
                  className={'px-3 py-6 text-center text-sm ' + (spaceUnreadable ? 'text-ink-500' : 'text-ink-300')}
                  data-tip={spaceUnreadable ? UNREADABLE_FOLDER_TIP : undefined}
                >
                  {spaceUnreadable ? UNREADABLE_FOLDER : 'No notes yet.'}
                </p>
              )}

              {/* Notes sitting at the vault root once spaces exist. They are
                  NOT moved into a space on the user's behalf (rule 1: the
                  files are theirs) — they're shown here, in every space, so
                  they can't get lost, and dragging one into a folder is the
                  way out. */}
              {looseNotes.length > 0 && (
                <>
                  <p className={SECTION_HEAD} data-tip="Notes in your vault that aren't inside a space">
                    Not in a space
                  </p>
                  <TreeView
                    {...commonTreeProps}
                    nodes={looseNotes}
                    mode="tree"
                    rootDir=""
                    askArchive={actions.onAskArchive}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* ---- footer ---- */}
      <div className="relative border-t border-ink-300/25 p-3 pb-[60px]">
        {/* Standing in the same slot as the drop zone, but a real button rather
            than a target — hence a solid, lit rim instead of a dashed outline. */}
        {inBin && workspace.trash.length > 0 && (
          <button
            onClick={() => {
              // No confirmation — the button itself only appears once you've
              // deliberately switched to the bin view, and every item in it
              // already went through its own delete confirmation on the way
              // in. Still fully recoverable: this hands each item to the OS
              // trash (shell.trashItem), never a hard unlink.
              actions.onPurge()
              flipLid()
              // The bin is now empty — stay on it and there's nothing to
              // look at. Go back to whichever space's notes you were in.
              setView('notes')
            }}
            className="fade-in absolute inset-x-2 bottom-full z-30 mb-2 flex items-center justify-center gap-2 rounded-xl border border-brand-400/70 bg-surface px-3 py-3 text-[12px] font-semibold text-brand-600 outline-none ring-2 ring-brand-500/15 transition duration-200 hover:bg-ink-300/15 hover:ring-4 hover:ring-ink-300/60/25"
          >
            <span className={lidOpen ? 'lid-open' : ''}>
              <BinIcon className="h-4 w-4" />
            </span>
            <span>Empty recycle bin</span>
          </button>
        )}

        {/* A click-to-bin action for a multi-select, not a drop target — while
            dragging, the bin button itself (bottom strip) highlights instead,
            so there's no separate "drop here" banner competing for attention. */}
        {!inBin && !dragging && selCount > 0 && (
          <button
            onClick={() => {
              actions.onTrash([...selection.paths])
              flipLid()
              clearSel()
            }}
            className="fade-in absolute inset-x-2 bottom-full z-30 mb-2 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-ink-300/40 bg-surface px-3 py-3 text-[12px] font-medium text-ink-400 outline-none transition-all duration-200 hover:border-ink-300/60 hover:text-ink-900"
          >
            <span className={lidOpen ? 'lid-open' : ''}>
              <BinIcon className="h-4 w-4" />
            </span>
            <span>Move {selCount} to bin</span>
          </button>
        )}

        <UpdateBanner status={update} />

        {/* A recording that carries on while its note is off screen
            (2026-11-06): Pause, Stop, and ↗ back to it. */}
        <SidebarRecorder onGoTo={(note) => onGoToRecording(note, '')} />

        {/* The voice note playing (or last played) in a note you have moved
            away from, still playable from here — Arc's sidebar player. */}
        <SidebarDeck
          onScreen={(note) => notesOnScreen.includes(note)}
          skip={settings.voiceSkip}
          onGoTo={onGoToRecording}
        />

        {/* The space switcher, directly above "Switch folder": one row of
            emoji, one per top-level folder (up to SPACE_CAP = 15), wrapping
            once the sidebar isn't wide enough to fit them all on one line.
            Deliberately a horizontal strip *inside* the sidebar footer and not
            a vertical rail beside the tree — the rail is the shape that was
            removed in 2026-07-25 (CLAUDE.md).
            Hidden entirely when the vault has no spaces, so a flat vault shows
            no dead control. */}
        {/* A single unbound space means "the whole vault" — there is nothing to
            switch between, so the strip would be one dead button. */}
        {!(spaces.length === 1 && !spaces[0].folder) && (
          <div
            // In the bin or the archive the spaces dim a little, so it's plain
            // you've stepped out of them — the bin/archive button is the way
            // back. Still clickable; not dimmed mid-drag, when they're drop targets.
            className={
              'mb-2 flex flex-wrap items-center justify-center gap-1 transition-opacity duration-[400ms] ease-in-out ' +
              ((inBin || inArchive) && !dragging ? 'opacity-60' : '')
            }
          >
            {spaces.map((s, i) => {
              const on = s.folder === activeSpaceFolder
              const arming = armingSpace === s.folder
              return (
                <button
                  key={s.folder}
                  onClick={() => onSwitchSpace(s.folder)}
                  aria-pressed={on}
                  data-tip={
                    !on && dragging
                      ? `Hold to open ${s.folder} · drop to move here`
                      : s.folder
                  }
                  // Drag-and-drop between spaces: dropping straight on a tab
                  // files the selection at the top of that space (see
                  // App.tsx's `move`); holding over an INACTIVE tab opens it
                  // instead — the same "hover a folder to open it" gesture as
                  // an OS file manager — so a subfolder inside it can be the
                  // drop target instead. The active tab is already open, so
                  // it lights up the same but never arms a timer (until
                  // 2026-11-19 it took the drop without lighting up at all).
                  onDragOver={(e) => {
                    if (!dragging) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    const carry = dragging
                    const el = e.currentTarget
                    offerDrop(el, () => dropOnSpace(carry, s.folder, on))
                    if (armingSpace === s.folder) return
                    setArmingSpace(s.folder)
                    if (on) return
                    if (spaceHoverTimer.current) clearTimeout(spaceHoverTimer.current)
                    spaceHoverTimer.current = setTimeout(() => {
                      spaceHoverTimer.current = null
                      setArmingSpace(null)
                      onSwitchSpace(s.folder)
                    }, SPACE_HOVER_OPEN_MS)
                  }}
                  onDragLeave={(e) => {
                    if (stillInside(e)) return // crossed onto the numbered badge, not out
                    withdrawDrop(e.currentTarget)
                    if (armingSpace === s.folder) clearSpaceHover()
                  }}
                  onDrop={(e) => {
                    if (!dragging) return
                    e.preventDefault()
                    e.stopPropagation()
                    dropOnSpace(dragging, s.folder, on)
                  }}
                  onContextMenu={(e) => {
                    // The vault-fallback space (folder === '') has nothing to
                    // delete — Settings → Spaces hides its own Delete control
                    // for the same reason.
                    if (!s.folder) return
                    e.preventDefault()
                    e.stopPropagation()
                    setSpaceMenu({ x: e.clientX, y: e.clientY, space: s })
                  }}
                  className={
                    'flex h-8 w-8 items-center justify-center rounded-lg border text-[15px] leading-none outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-brand-300 ' +
                    // btn-edge only on the inactive ones: the selected space
                    // keeps its accent border, which is how you can see which
                    // space you're in
                    (on && !arming
                      ? 'border-accent-400/60 bg-accent-500/15 text-accent-600'
                      : arming
                        ? 'scale-105 border-accent-400/70 bg-accent-500/20 text-accent-600 ring-2 ring-accent-400/50'
                        : 'btn-edge border-ink-300/25 bg-transparent text-accent-500 hover:bg-ink-300/15 hover:text-accent-600')
                  }
                >
                  {/* pointer-events-none as well as the stillInside() guard: the
                      badge has no interaction of its own, so the cheapest fix is
                      for it never to be a drag target in the first place. */}
                  {s.emoji ? (
                    <span className="space-emoji pointer-events-none">{shownEmoji(s.emoji, settings.emojiStyle)}</span>
                  ) : (
                    <span className="pointer-events-none text-[12px] font-semibold">{s.num || i + 1}</span>
                  )}
                </button>
              )
            })}
          </div>
        )}

        {spaceMenu &&
          createPortal(
            <ContextMenu
              x={spaceMenu.x}
              y={spaceMenu.y}
              items={[
                // The whole space into the archive, look kept for Put back
                // (App's `archiveSpace`, Reuben 2026-10-26).
                {
                  label: 'Archive this space',
                  onClick: () => void spaceActions.onArchiveSpace(spaceMenu.space.folder)
                },
                {
                  label: 'Delete space…',
                  danger: true,
                  onClick: () => {
                    setKeepSpacePreset(false)
                    setSpaceDeleteTarget(spaceMenu.space)
                  }
                }
              ]}
              onClose={() => setSpaceMenu(null)}
            />,
            document.body
          )}

        {spaceDeleteTarget &&
          createPortal(
            <SpaceDeleteConfirm
              space={spaceDeleteTarget}
              hasPreset={presets.some(
                (p) => p.name === spaceDeleteTarget.folder && p.origin === vaultName
              )}
              keepPreset={keepSpacePreset}
              onToggleKeepPreset={() => setKeepSpacePreset((v) => !v)}
              busy={deletingSpace}
              onCancel={() => setSpaceDeleteTarget(null)}
              onConfirm={async () => {
                setDeletingSpace(true)
                try {
                  const folder = spaceDeleteTarget.folder
                  const ok = await spaceActions.onDeleteSpace(folder)
                  if (ok) {
                    onChangeSettings(withoutSpace(settings, folder))
                    if (!keepSpacePreset) {
                      const own = presets.find((p) => p.name === folder && p.origin === vaultName)
                      if (own) presetActions.onDelete(own.id)
                    }
                    setSpaceDeleteTarget(null)
                  }
                } finally {
                  setDeletingSpace(false)
                }
              }}
            />,
            document.body
          )}

        {/* "Switch folder" and the "Editing real .md files on disk" line used to
            sit here. Both were permanent furniture for something you do once:
            the reassurance is true but you only need reading once, and changing
            vault is a rare, considered act. They live in
            Settings → Source folder now, which is also where the path itself is
            — the sidebar keeps the space switcher, which you use constantly. */}
      </div>

      {/* The bottom strip: settings (untouched, still h-10 w-10), then bin +
          archive at the same h-10 height but growing to fill whatever's left
          of the sidebar's current width — wider drop targets since both are
          dropped into constantly, without standing taller than the gear.
          Under live evaluation, not yet logged to CHANGELOG.md's Unreleased.
          inset-x-3 (rather than a fixed width) is what lets them track the
          sidebar's width as it's resized. */}
      <div className="sb-strip pointer-events-none absolute inset-x-3 bottom-3 z-40 flex items-end gap-2">
        <SettingsButton
            settings={settings}
            onChange={onChangeSettings}
            spaceActions={spaceActions}
            vault={vaultPath}
            onPickVault={actions.onPickVault}
            presets={presets}
            presetActions={presetActions}
            recovery={workspace.recovery}
            onRestoreRecovery={onRestoreRecovery}
            onPurgeRecovery={onPurgeRecovery}
            onRevealHeld={actions.onRevealHeld}
            onTransferChanged={onTransferChanged}
            onTryIt={onTryIt}
            jumpToSection={settingsJumpToSection}
            onJumpHandled={onSettingsJumpHandled}
          />
        {/* ONE control holding two drop targets (2026-09-04). Bin and Archive
            used to be two separate bordered, shadowed cards sitting next to the
            Settings gear — three floating objects, which is most of what read as
            "cartoony" down here. They are grouped now: this wrapper owns the
            border, the radius, the surface and the blur, and each half keeps its
            own button, its own onDrop and its own drop tint, so nothing about
            dragging a note onto either changes.

            The shadow is gone with the grouping. These two were the last things
            in the sidebar still carrying `shadow-card`, and a control that sits
            flat on the panel is what the rest of this pass left everywhere else.

            `btn-edge` is on the WRAPPER, because the wrapper is what has a border
            for the button-definition setting to firm up. The divider keeps its
            own fixed colour — it is internal, and giving it `btn-edge` too would
            make it flicker on hover, since that rule carries a `:not(:hover)`. */}
        <div className="btn-edge pointer-events-auto flex h-10 flex-1 overflow-hidden rounded-lg border border-ink-300/30 bg-surface/90 backdrop-blur">
        <button
          onClick={() => {
            setView((v) => (v === 'bin' ? 'notes' : 'bin'))
            onQuery('')
            flipLid()
          }}
          onDragOver={(e) => {
            if (!dragging) return
            e.preventDefault()
            setDropZone('trash')
            // The Bin offers no stand-in for a lost drop: Chromium ends a drag
            // cancelled with Escape exactly like a lost one, and here guessing
            // wrong bins a note (Reuben, 2026-11-20: "make esc cancel the drag").
            // A drop it really misses just leaves the note where it was. It only
            // redraws when it first lights, so a lost drop here is rare anyway.
          }}
          onDragLeave={(e) => {
            if (stillInside(e)) return // the lid icon / count badge, not a real leave
            withdrawDrop(e.currentTarget)
            setDropZone((z) => (z === 'trash' ? null : z))
          }}
          onDrop={(e) => {
            e.preventDefault()
            dropInBin(dragging)
          }}
          data-tip={inBin ? 'Back to your notes' : 'Bin — deleted notes wait here'}
          aria-pressed={inBin}
          className={
            // No border, radius, shadow or blur of its own any more: the group
            // around both buttons owns all four (2026-09-04). What stays here is
            // this half's own state — it is still a separate button with its own
            // onDrop, so the drop tint has to land on the half you are actually
            // over, not on the pair.
            'flex h-full flex-1 items-center justify-center gap-1.5 border-none px-2 text-[12px] font-medium tabular-nums outline-none transition duration-200 hover:text-ink-900 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-300 ' +
            (inBin || dropZone === 'trash'
              ? 'bg-accent-500/15 text-accent-600'
              : 'bg-transparent text-accent-500 hover:bg-ink-300/15')
          }
        >
          <span className={lidOpen ? 'lid-open' : ''}>
            <BinIcon className="h-4 w-4" />
          </span>
          {workspace.trash.length > 0 && <span>{workspace.trash.length}</span>}
        </button>
        <button
          onClick={(e) => {
            // Into the archive, or back out — it is a place now, not a view of
            // the list, so the bin view (if it was up) gives way to it.
            setView('notes')
            onToggleArchive()
            flipArchiveLid()
            if (e.detail === 0) archivePress.key(e.currentTarget) // Enter / Space
          }}
          // The press and its bounce (organise/archivePress.ts) are the whole
          // of the motion going in and out — the window itself just switches.
          onPointerDown={(e) => {
            if (e.button === 0) archivePress.down(e.currentTarget, e.clientX, e.clientY)
          }}
          onPointerUp={(e) => archivePress.up(e.currentTarget)}
          onPointerLeave={(e) => archivePress.up(e.currentTarget)}
          onPointerCancel={(e) => archivePress.up(e.currentTarget)}
          onDragOver={(e) => {
            // From inside the archive there is nothing to drop here: it is
            // already in.
            if (!dragging || inArchive) return
            e.preventDefault()
            setDropZone('archive')
            const carry = dragging
            offerDrop(e.currentTarget, () => dropInArchive(carry))
          }}
          onDragLeave={(e) => {
            if (stillInside(e)) return // same nested-child bubble as the bin above
            withdrawDrop(e.currentTarget)
            setDropZone((z) => (z === 'archive' ? null : z))
          }}
          onDrop={(e) => {
            e.preventDefault()
            dropInArchive(dragging)
          }}
          data-tip={inArchive ? 'Back to your notes' : 'Archive — notes you have put away'}
          aria-pressed={inArchive}
          className={
            // No border, radius, shadow or blur of its own any more: the group
            // around both buttons owns all four (2026-09-04). What stays here is
            // this half's own state — it is still a separate button with its own
            // onDrop, so the drop tint has to land on the half you are actually
            // over, not on the pair.
            // The seam is this half's own LEFT BORDER, not a separate divider
            // element. A 1px <span> between the two was tried first and left a
            // 1px column belonging to neither button: `elementFromPoint` at the
            // seam returned the wrapper, so a note dragged across it fired a
            // dragLeave and flickered the drop tint. A border is part of the
            // button's own box, so the two halves tile with no dead pixel.
            // `border-none` is replaced rather than added to — it sets
            // border-style, which would leave a 1px-wide invisible border.
            // The one radius it does carry, `rounded-r-lg`, is the group's own
            // end corner (the same role, so no new value): at rest the group
            // hides it, and pressed in (organise/archivePress.ts) this half is
            // still the end of the pill rather than a square-cornered block.
            'flex h-full flex-1 items-center justify-center gap-1.5 rounded-r-lg border-y-0 border-r-0 border-l border-solid border-ink-300/30 px-2 text-[12px] font-medium tabular-nums outline-none transition duration-200 hover:text-ink-900 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-300 ' +
            (inArchive || dropZone === 'archive'
              ? 'bg-accent-500/15 text-accent-600'
              : 'bg-transparent text-accent-500 hover:bg-ink-300/15')
          }
        >
          <span className={archiveLidOpen ? 'lid-open' : ''}>
            <ArchiveIcon className="h-4 w-4" />
          </span>
          {archiveTop.length > 0 && <span>{archiveTop.length}</span>}
        </button>
        </div>
      </div>
    </aside>
    {/* A sibling of <aside>, not a fixed descendant of it: the aside's own
        backdrop-blur makes it a containing block for position:fixed, which
        would trap this at width 0 once collapsed. */}
    {(collapsed || returning) && (
      <button
        ref={cornerBtn}
        onClick={() => shut(false)}
        // reached by Tab while tucked away: come out, so focus is visible
        onFocus={() => setPeek(true)}
        onBlur={() => setPeek(false)}
        data-tip={'Show sidebar  (Cmd/Ctrl+S)'}
        className={
          // No Tailwind `transition`: `.sb-corner` (app.css) carries the full
          // list, since the slide in and out needs its own timings.
          'sb-corner press btn-edge fixed top-3 z-40 flex items-center justify-center rounded-lg border border-ink-300/30 bg-surface/90 p-1.5 text-ink-500 shadow-card backdrop-blur hover:text-ink-900 focus-visible:ring-2 focus-visible:ring-brand-300 ' +
          // on its way home it is only a picture of the header button
          (onRight ? 'sb-on-right right-2 ' : 'left-2 ') +
          (returning ? 'pointer-events-none' : collapsed && !peek ? 'sb-tucked' : '')
        }
      >
        <Icon name="panelLeft" className={'h-4 w-4' + (onRight ? ' -scale-x-100' : '')} />
      </button>
    )}
    </>
  )
}
