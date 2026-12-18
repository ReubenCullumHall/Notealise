import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { TreeNode } from '../../shared/types'
import type { Workspace } from '../../shared/workspace'
import type { EditorView } from '@codemirror/view'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { usesLetter, type PrintMode } from './print/page'
import type { PaperChoice } from './print/paper'
import { SaveAs, type SaveAsMode } from './print/SaveAs'
import { folderPlan, type FolderPlan } from './print/folder'
import { prepareFolder } from './print/folderPage'
import { clearAssetCaches } from './editor/assetCache'
import { forgetChanged } from './searchCache'
import { setVaultSwitchGuard } from './vaultSwitch'
import { checkMainIsCurrent } from './boot'
import { encodeTarget, indexEmbeds, isDocFilename, kindForFilename, repointFileLinks, resolveVaultPath } from '../../shared/attachments'
import { docExt, docViewOf, isListedDoc } from '../../shared/docs'
import {
  docEditsOwed,
  docEditWaiting,
  dropDocEdit,
  flushDocEdits,
  forgetAllDocEdits,
  forgetDocEditsUnder,
  keepUnsavedDocCopies,
  moveDocEdits,
  onDocEditKept,
  saveDocEdit
} from './docs/docEdits'
import { mediaUsage, otherNotesUsing } from './media/usage'
import type { SectionId } from './settings/Settings'
import { FormatToolbar } from './editor/FormatToolbar'
import { NotePane, ROW_CLASS, type Drag } from './tabs/NotePane'
import { PaneDivider } from './tabs/PaneDivider'
import { markCreated, markDeleted, markDropped } from './organise/arrivals'
import { appendBlock } from './organise/blockDrop'
import { offerDrop } from './dragLeaveGuard'
import { PRACTICE_HEAD, PRACTICE_TITLE } from './settings/tutorials/tryIt'
import { focusNoteEnd, viewsShowing } from './editor/viewRegistry'
import { formatEdit } from './editor/markPairs'
import { chartNames, chartTabKey, chartTabNote, findCharts, isChartTab, type ChartEdit } from '../../shared/charts'
import { chartNoteChanged, chartTabTitle, forgetChartTab, makeChartTab, openTabFor, type ChartBridge } from './charts/chartTabs'
import { placeNotice } from './noticePlace'
import { addRecovered, flushRecordings, forgetWaitingRecordings, recorderStatus, recordingsPending, voiceNoteMoved } from './editor/voiceRecorder'
import { deckNoteMoved, ejectDeck } from './editor/voicePlayer'
import { transcribeNoteMoved } from './editor/transcribeUi'
import { noteLayoutChange, notePaneChange } from './tabs/stripMotion'
import { TabStrip } from './tabs/TabStrip'
import { Island } from './tabs/TabIsland'
import {
  DRAG_CHIP,
  DRAG_NOTE,
  DRAG_SEARCH,
  inSpace as belongsToSpace,
  islandNotes,
  ISLAND_NAME_DEFAULT,
  rankWrites,
  withAdded,
  withRemoved
} from './tabs/island'
import {
  activePath,
  closeTab,
  closeUnder,
  cycle,
  EMPTY_LAYOUT,
  equalisePanes,
  MAX_PANES,
  moveTab,
  BLANK,
  movePane,
  openBesideLayout,
  openTab,
  paneSizes,
  resizePanes,
  renamePath,
  replaceActive,
  restoreLayout,
  selectTab,
  showInPane,
  splitAt,
  splitBlank,
  splitWith,
  chartBesideNote,
  nudgePane,
  moveWithinSplit,
  takeOutOfSplit,
  ungroupPanes,
  moveGroup,
  addTab,
  addBackgroundTab,
  showTab,
  newBlankTab,
  type TabLayout
} from './tabs/model'
import { applySettings, resolveTheme } from './settings/model'
import { loadInstalledFont } from './settings/fontLoader'
import { findPack, packFontsToFetch } from '../../shared/packs'
import { copyLinkName, indexFingerprint, keepNoteRefs, liveIndex, noteRefs } from './links/model'
import { forbiddenIn, sanitizeFilename } from '../../shared/filenames'
import { cleanIpcError } from './ipcError'
import { PathBar } from './PathBar'
import { Tooltip } from './Tooltip'
import { StartupSplash } from './StartupSplash'
import { Onboarding } from './onboarding/Onboarding'
import { seedWelcomeNotes } from './onboarding/welcomeNotes'
import { STEPS, type StepId } from './onboarding/model'
import { LinkInspector, type Inspect } from './links/LinkInspector'
import { rewriteLinks, titleOf, type LinkRow, type NoteRef } from '../../shared/links'
import { notePreview } from '../../shared/plainText'
import { countNow, countSoon, remapWordCounts } from './wordCounts'
import type { LinkEnv, LinkHandlers, MediaDelete, OpenHow, PickedMediaDelete } from './editor/linkEnv'
import {
  type MediaLanding,
  asRestoreResult,
  mediaRestoreOrder,
  isWorkspace,
  spliceMediaBack,
  type MediaOrigin,
  type RecoveryItem,
  type TrashItem
} from '../../shared/workspace'
import {
  activeSpace,
  DEFAULT_SETTINGS,
  inArchive as isInArchive,
  isArchiveName,
  reconcileSpaces,
  shownEmoji,
  SPACE_CAP,
  withArchivedSpaceMoved,
  withNewSpace,
  withSpaceArchived,
  withSpaceBack,
  withSpacePatch,
  type AccentMode,
  type AppSettings,
  type Space
} from '../../shared/settings'
import type { SpaceActions } from './settings/Spaces'
import { ALL_SPACES, type PresetActions } from './settings/Presets'
import {
  lookKey,
  pickLook,
  PRESET_CAP,
  presetFromSpace,
  vaultName as vaultFolderName,
  type SpacePreset
} from '../../shared/presets'
import { Sidebar } from './Sidebar'
import type { SearchHit } from './Search'
import { JumpToNote } from './JumpToNote'
import { HeadingJump } from './HeadingJump'
import { Shortcuts } from './Shortcuts'
import { headingsOf, lineAnchor, type HeadingRow } from './headingMatch'
import { EMPTY_NAV, leave, pushBack, pushForward, renameInNav, stepBack, stepForward, type NavHistory } from './tabs/navHistory'
import { rememberClosed, renameInClosed, takeClosed, type ClosedTab } from './tabs/closedTabs'
import { copyText } from './editor/copyBlockLink'
import { EarlierVersions } from './history/EarlierVersions'
import { ClipEditorHost } from './editor/clipEdit/ClipEditor'
import { clipEditorTakesCommand } from './editor/clipEdit/open'
import type { JumpNote } from './jumpMatch'
import { MAC_INSTALL_GUIDE_URL, type UpdateStatus } from '../../shared/update'
import { UpdateToast } from './update/UpdateToast'
import { Icon } from './icons'
import { formatDate, formatWhenShort } from './intl'
import {
  ARCHIVE_ASK_MONTHS,
  archivedRoots,
  autoColorPlan,
  colorOf,
  findNode,
  flattenNotes,
  flattenDocs,
  isArchived,
  siblingColors,
  sortSiblings,
  levelOrders,
  withNoteSaved
} from './organise/model'
import { prepare, searchableText, searchArchive, type ArchiveDoc, type ArchiveHit } from './organise/archiveSearch'
import { contentSnippet, readerText, type ReaderText } from './searchSnippet'
import { motionOn } from './tabs/tabStyles'
import { ColorPopover, type Anchor } from './color/Picker'
import { bindColorMemory } from './color/memory'
import { createSwipeDetector, scrollsSideways } from './spaceSwipe'
import { nudgeSpaces, slideSpaces, spaceSlideAvailable } from './spaceTransition'
import { PALETTE_MAX, pickAutoColor } from '../../shared/color'
import { UNREADABLE_VAULT } from './folderUnreadable'

// --- small path helpers (renderer works in vault-relative POSIX paths) ---
const parentOf = (p: string): string => {
  const i = p.lastIndexOf('/')
  return i === -1 ? '' : p.slice(0, i)
}
const nameOf = (p: string): string => {
  const i = p.lastIndexOf('/')
  return i === -1 ? p : p.slice(i + 1)
}
const joinPath = (dir: string, name: string): string => (dir ? `${dir}/${name}` : name)
/** Every folder path in a tree. */
const folderPaths = (nodes: TreeNode[]): string[] =>
  nodes.flatMap((n) => (n.type === 'dir' ? [n.path, ...folderPaths(n.children ?? [])] : []))
/** Which space's folder `path` sits under, or '' when it's outside every space
 *  (loose at the vault root). Spaces are top-level vault folders (CLAUDE.md
 *  rule 1: "the folders on disk ARE the spaces"), so this is pure path
 *  arithmetic — no need to know which space is currently active. */
const spaceFolderOf = (path: string, spaces: Space[]): string => {
  for (const s of spaces) {
    if (s.folder && (path === s.folder || path.startsWith(s.folder + '/'))) return s.folder
  }
  return ''
}
const baseName = (osPath: string): string => osPath.split(/[\\/]/).filter(Boolean).pop() ?? osPath
const stripMd = (s: string): string => (s.toLowerCase().endsWith('.md') ? s.slice(0, -3) : s)

/** Why a name came back different from the one that was typed.
 *
 *  Main decides the real filename (`shared/filenames.ts`, the same rules on both
 *  platforms), and this says so in the user's own terms: which character it was,
 *  and what the thing is actually called now. The old line — "adjusted for
 *  cross-platform safety" — named neither, so the one question it raised ("what
 *  did I do wrong?") was the one it didn't answer (Reuben, 2026-09-19). */
const nameChangedNotice = (typed: string, actual: string): string => {
  const bad = forbiddenIn(typed)
  const list =
    bad.length > 1 ? `${bad.slice(0, -1).join(' ')} or ${bad[bad.length - 1]}` : bad[0]
  return bad.length
    ? `A name can't contain ${list} — saved as "${stripMd(actual)}"`
    : `Saved as "${stripMd(actual)}" — the name you typed wouldn't work on every computer`
}
// Counts what a reader sees, not what the file holds — see shared/plainText.ts
// for why every markdown mark used to score as a word.
/** What to call a column out loud — the pane divider's `aria-label` names the two
 *  it sits between, so "Resize Meeting notes and Ideas" tells a screen reader
 *  which seam it has landed on. Matches the name `NotePane` puts on its own
 *  `<section>`, including the blank column's standing question. */
const paneLabel = (p: string): string =>
  p === BLANK ? 'Select a note' : isChartTab(p) ? chartTabTitle(p) : stripMd(nameOf(p))

// Steps up to the nearest shared ancestor folder, then back down — 0 for two
// notes in the same folder, 1 for parent/child, etc. Used to bias search
// results toward whatever folder you're currently working in.
const folderDistance = (a: string, b: string): number => {
  const as = a.split('/').filter(Boolean)
  const bs = b.split('/').filter(Boolean)
  let shared = 0
  while (shared < as.length && shared < bs.length && as[shared] === bs[shared]) shared++
  return as.length - shared + (bs.length - shared)
}

const EMPTY_WS: Workspace = { entries: {}, trash: [], recovery: [] }

/** Back and Forward (tabs/navHistory.ts) and Reopen closed note
 *  (tabs/closedTabs.ts) deal in notes: a blank tab or a chart's tab is not
 *  somewhere to go back to. */
const navWorthy = (p: string | null): p is string => !!p && p !== BLANK && !isChartTab(p)

const IS_MAC_APP = typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent)

/** A line on the bottom strip. `action` is the one-click way back out of
 *  something that happened WITHOUT asking — currently only a media delete with
 *  the confirmation turned off, which is the single thing in the app that can
 *  remove a file with no dialog in front of it. A notice carrying one is given
 *  longer on screen, since it now has to be read AND acted on. */
interface Notice {
  text: string
  action?: { label: string; run: () => void }
  /** Hold a beat longer than the usual line. For something that went WRONG:
   *  you did not ask for it, it is usually longer than a success message, and
   *  there is generally something for you to do about it. Capped at 5s rather
   *  than the 9s an `action` notice gets, because the strip has no dismiss
   *  button — a line you cannot close is one you have to wait out, so it must
   *  not outstay (Reuben, 2026-09-20). */
  linger?: boolean
}

/** A tick and a label as one clickable row.
 *
 *  `role="checkbox"` on a <button> rather than a real <input>, because every
 *  other control in these dialogs is a button and inherits the same focus ring
 *  — at the cost of having to undo the base `button` styling (border-none,
 *  bg-transparent) or the row renders as a grey pill. Sized to its own content,
 *  not the dialog: a full-width row with a hover fill reads as a wide flat
 *  button sitting where a button shouldn't be. */
function TickRow({
  on,
  onClick,
  label
}: {
  on: boolean
  onClick: () => void
  label: string
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onClick}
      className={
        'flex items-center gap-2 rounded-lg border-none bg-transparent px-1.5 py-1.5 text-left ' +
        'text-[12.5px] outline-none transition duration-150 hover:bg-ink-300/15 ' +
        'hover:text-ink-700 focus-visible:ring-2 focus-visible:ring-brand-300 ' +
        (on ? 'text-ink-700' : 'text-ink-500')
      }
    >
      {/* Accent, not brand — same reason as the pill Switch (primitives.tsx):
          the default accent mode never touches the brand ramp, so a ticked box
          stayed the theme's grey whatever accent was picked. Unticked stays on
          the ink ramp, faded. */}
      <span
        aria-hidden="true"
        className={
          'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-control border ' +
          (on ? 'border-accent-400 bg-accent-500/25 text-accent-600' : 'border-ink-300/50')
        }
      >
        {on && <Icon name="check" className="h-3 w-3" />}
      </span>
      {label}
    </button>
  )
}

/** How long each half of the space-switch slide runs. These MUST match
 *  `space-slide-*` in app.css: the out phase is a timer that decides when the
 *  content is swapped, and the in phase is a timer that decides when the class
 *  comes back off. A CSS-only change to either keyframe leaves the swap landing
 *  mid-animation, which looks like a flicker rather than a slide. */
const SPACE_SLIDE_OUT_MS = 130
const SPACE_SLIDE_IN_MS = 240

/** The placeholder command row has no editor behind it; its buttons are inert
 *  and it is only there to hold the space open. */
const NO_VIEW: React.RefObject<EditorView | null> = { current: null }

/** Re-key a path map after a rename/move (a moved folder takes its notes with
 *  it, so descendants are re-keyed too). */
const remapKeys = <T,>(m: Map<string, T>, map: (p: string) => string): void => {
  for (const [p, v] of [...m]) {
    const next = map(p)
    if (next === p) continue
    m.delete(p)
    m.set(next, v)
  }
}
const remapRecord = <T,>(r: Record<string, T>, map: (p: string) => string): Record<string, T> =>
  Object.fromEntries(Object.entries(r).map(([p, v]) => [map(p), v]))

export default function App(): React.JSX.Element {
  const [ready, setReady] = useState(false)
  const [vault, setVault] = useState<string | null>(null)
  /** The notes folder is there but couldn't be read — at launch or straight after
   *  picking it. Only read by the "Choose folder…" screen, which then says why. */
  const [vaultUnreadable, setVaultUnreadable] = useState(false)
  // null = not yet answered by main. Gates onboarding, not vault activation —
  // an already-onboarded user whose vault folder went missing still gets the
  // plain recovery picker below, never the full first-run flow again.
  const [hasOnboarded, setHasOnboarded] = useState<boolean | null>(null)
  // syncSpaces reads the flag through THIS, never the state value beside it,
  // and the reason is a boot loop rather than staleness: the boot effect
  // depends on `syncSpaces` and is also what calls `setHasOnboarded`, so if
  // `hasOnboarded` were in syncSpaces' dependency list, answering it would
  // change syncSpaces' identity and re-run the whole boot sequence mid-flight —
  // tree, workspace and settings all loaded a second time, with the second
  // run's `restoreSession` free to overwrite a note the user had already opened
  // in the gap. Same `xRef.current = x` idiom as layoutRef/settingsRef below.
  const hasOnboardedRef = useRef<boolean | null>(null)
  hasOnboardedRef.current = hasOnboarded
  // Which step to mount Onboarding on — fetched once at boot alongside
  // hasOnboarded, so a quit mid-flow resumes instead of always restarting at
  // 'welcome'. Only ever read; Onboarding.tsx itself persists further changes.
  const [onboardingResumeStep, setOnboardingResumeStep] = useState<StepId>('welcome')

  /** The space-switch slide (see `switchSpace`). `n` only exists to make each
   *  phase a distinct object, so re-entering the same phase re-fires the
   *  animation rather than React seeing an unchanged value. */
  const [spaceSlide, setSpaceSlide] = useState<{
    dir: 1 | -1
    phase: 'out' | 'in'
    n: number
  } | null>(null)
  const spaceSlideN = useRef(0)
  // Set once, the moment a vault becomes active from a cold boot or a first-run
  // folder pick (never from a mid-session "Switch folder") — see the two call
  // sites below. StartupSplash reads `settings.playStartupAnimation` itself at
  // render time, so a settings.json that turns this off still wins even though
  // this flips true first.
  const [splashActive, setSplashActive] = useState(false)
  // A ref alongside the state for the capture-phase keydown listener below,
  // which — like layoutRef beside it — reads this without depending on it, so
  // the global listener doesn't unsubscribe/resubscribe on every change.
  const splashActiveRef = useRef(splashActive)
  splashActiveRef.current = splashActive
  const [tree, setTree] = useState<TreeNode[]>([])
  const treeRef = useRef(tree)
  treeRef.current = tree
  const [workspace, setWorkspaceRaw] = useState<Workspace>(EMPTY_WS)
  /** Every workspace that arrives from main goes through here, and a malformed
   *  one is refused rather than stored.
   *
   *  Roughly fifteen call sites hand this whatever an IPC call returned, so one
   *  reply of the wrong shape used to reach React state and blow up on the next
   *  render — taking the entire window with it (ErrorBoundary.tsx exists
   *  because of exactly that). Keeping the last good value is always better
   *  than storing a broken one: the sidebar goes stale, which is visible and
   *  survivable, instead of the app disappearing. */
  /** Bumped on every workspace the window takes in, so a re-read that was out while a save of
   *  ours came back can tell it is older and drop itself (`refreshWorkspace`). */
  const wsTaken = useRef(0)
  const setWorkspace = (next: Workspace): void => {
    if (!isWorkspace(next)) {
      console.error('refusing a malformed workspace from main', next)
      return
    }
    wsTaken.current++
    setWorkspaceRaw(next)
  }
  // Is the tab island unfolded? Session state, not settings: the island folds
  // itself the moment you take a note out of it, so "open" is where you are in a
  // gesture rather than a preference, and a launch that came back expanded would
  // be showing you the middle of something you finished last week.
  const [islandOpen, setIslandOpen] = useState(false)
  // Which notes are open as tabs, and which of them each pane shows. All the
  // arithmetic (what a pane falls back to, where a dropped tab lands) is in
  // tabs/model.ts; App only holds the result and the documents behind it.
  const [layout, setLayout] = useState<TabLayout>(EMPTY_LAYOUT)
  const openPath = activePath(layout) // the focused pane's note
  // A chart's tab counts as its note for the sidebar, the path bar and search.
  const openNotePath = openPath ? chartTabNote(openPath) : openPath
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  // The FOCUSED pane's own scroll position, true once scrolled past the very
  // top — the tab strip and path bar each render once for the whole editor
  // area, so they follow whichever column has the keyboard rather than
  // tracking their own scroll. Each NotePane reports this via
  // `onScrollTopChange`, passed only to the one at `layout.focus`; switching
  // focus to an already-open pane reports its current position immediately
  // (see NotePane.tsx). Reading it while nothing is open would be stale, so
  // both uses below also require `openPath`.
  const [focusedScrolledPastTop, setFocusedScrolledPastTop] = useState(false)
  // What is being dragged, if anything — a tab out of the strip or a whole
  // column by its row. The panes show their drop zones for either.
  const [drag, setDrag] = useState<Drag | null>(null)
  // Loaded text for every open note. A ref, not state: a keystroke must not
  // re-render the other panes' editors. `versions` IS state, because pushing a
  // freshly loaded document into an editor is exactly what a render is for — it
  // bumps only on an intentional load (open, external change), never on typing,
  // so no editor is ever re-seeded out from under the cursor.
  const docsRef = useRef<Map<string, string>>(new Map())
  const loadingRef = useRef<Set<string>>(new Set())
  const [versions, setVersions] = useState<Record<string, number>>({})
  const [menu, setMenu] = useState<{
    x: number
    y: number
    items: MenuItem[]
    heading?: string
    note?: string
  } | null>(null)
  // Which rows the colour picker is open for, and where it points. One popover
  // for the whole window, like the context menu and the hover card — the
  // sidebar renders four TreeViews and a per-instance picker could put two on
  // screen at once.
  const [colorFor, setColorFor] = useState<{ paths: string[]; at: Anchor } | null>(null)
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  // Appearance, arranging and the format bar's custom buttons belong to the
  // active space; the rest of `settings` is global. Derived rather than stored,
  // so the two can never disagree — a find over at most SPACE_CAP items.
  const space = activeSpace(settings)
  // The archive is one more top-level folder with a look of its own, kept apart
  // from the spaces (shared/settings.ts, AppSettings.archive). Being in it is
  // being in a space whose folder is the archive's, so `space` above already
  // IS the archive while you're there — these two say so by name.
  const archiveFolder = settings.archive.folder
  const inArchive = isInArchive(settings)
  // The archive's own search, separate from the sidebar's: its own words, kept
  // while you go in and out, and always over everything in the archive — names,
  // folders and what the notes say (organise/archiveSearch.ts).
  const [archiveQuery, setArchiveQuery] = useState('')
  // The saved-preset library (shared/presets.ts). App owns it rather than the
  // settings window, because the mirror below has to keep running whether or not
  // that window is open. There is nothing here about WHERE it lives: it lives in
  // the app, so a vault switch neither moves it nor has anything to ask.
  const [presets, setPresets] = useState<SpacePreset[]>([])
  // Search (spotlight pill). `deep` also matches note contents, not just titles;
  // `allSpaces` widens the index from the active space to the whole vault.
  //
  // There was a third, `withArchived`, letting shelved notes back into the
  // results. Removed 2026-09-06 (Reuben) while the archive area is reworked:
  // archived notes are now always out of a search, and getting at them will be
  // whatever that rework decides rather than a toggle in the sidebar pill.
  const [query, setQuery] = useState('')
  const [deep, setDeep] = useState(false)
  const [allSpaces, setAllSpaces] = useState(false)
  const [cacheVersion, setCacheVersion] = useState(0)
  const contentCache = useRef<Map<string, string>>(new Map())
  /** Each note's text as a reader sees it, for the "Search notes" preview line — worked out once
   *  per version of the note rather than on every key (searchSnippet.ts; Windows pass 2026-12-18). */
  const plainCache = useRef<Map<string, { raw: string } & ReaderText>>(new Map())
  const plainFor = (path: string, raw: string): ReaderText => {
    const kept = plainCache.current.get(path)
    if (kept && kept.raw === raw) return kept
    const fresh = { raw, ...readerText(raw) }
    plainCache.current.set(path, fresh)
    return fresh
  }
  // Every note's outgoing [[links]], as main last read them off disk. The
  // backlink half of the links block is derived from this; the notes that are
  // OPEN are laid over the top from `docsRef`, so what you have just typed shows
  // up before the autosave rather than after it.
  const [linkRows, setLinkRows] = useState<LinkRow[]>([])
  const linkRowsRef = useRef(linkRows)
  linkRowsRef.current = linkRows
  // Bumped when an open note's links change, which is the only thing about
  // typing that the links block cares about — not every keystroke.
  const [openLinkVersion, setOpenLinkVersion] = useState(0)
  const openTargetsRef = useRef<Map<string, string>>(new Map())
  // `[[Note#Heading]]`: the note opens, and the heading is looked for once its
  // text has landed in the pane.
  const [pendingHeading, setPendingHeading] = useState<{ path: string; heading: string } | null>(null)
  /** "Take me to where that picture is" — the note to open and the file to find
   *  in it. Same shape and same job as `pendingHeading` beside it: App decides
   *  WHICH note, the pane decides WHERE in it, because only the pane has the
   *  text (see CodeEditor's `revealEmbed` effect). */
  // `at`: play the voice note from there once it is on screen (a link to a moment, momentLink.ts)
  const [pendingEmbed, setPendingEmbed] = useState<{ path: string; file: string; at?: number } | null>(null)
  /** "Search notes" result clicked: the words to find and show in that note. */
  const [pendingText, setPendingText] = useState<{ path: string; text: string } | null>(null)
  // The sidebar's "open this folder, close the rest", handed up so the path bar
  // can drive it. Imperative on purpose — see Sidebar's `revealRef` prop.
  const revealRef = useRef<((folder: string) => void) | null>(null)
  // Collapse/expand the sidebar from the View menu (Cmd/Ctrl+S). Imperative for
  // the same reason `revealRef` is — see Sidebar's `collapseRef` prop.
  const collapseSidebarRef = useRef<(() => void) | null>(null)
  // Each space's own tabs. A note opened in one space stays open when you go
  // elsewhere — it just isn't on screen, because a strip showing notes you
  // can't see in the sidebar is the confusing part. Swapped explicitly by
  // `switchSpace` rather than in an effect, so following a cross-space link
  // can't race the swap and open into the space it just left.
  // In memory only: `settings.session` remembers the space you were IN, which is
  // the one you come back to.
  const spaceTabs = useRef<Map<string, TabLayout>>(new Map())
  /** The space you were in when you went into the archive — where leaving it
   *  takes you back to. In memory only: after a restart in the archive, leaving
   *  goes to the first space. */
  const spaceBeforeArchive = useRef('')
  /** The one-time move of an older build's archive flags (see
   *  `adoptOldArchiveRef.current` beside the archive actions). Through a ref
   *  because the boot effect calls it and is declared long before it. */
  const adoptOldArchiveRef = useRef<() => Promise<void>>(async () => {})
  const adoptingRef = useRef(false)
  /** Set while a trip into or out of the archive is under way. */
  const archiveTrip = useRef(false)
  // The one hover card, for every link anywhere: a chip in a note's links strip
  // or a [[link]] in the text. Held here rather than by whatever raised it so
  // there is only ever one on screen, and so it can be portalled clear of the
  // strip — which carries a transform and a backdrop blur, either of which would
  // capture a `position: fixed` child (CLAUDE.md).
  const [inspect, setInspect] = useState<Inspect | null>(null)
  // In-app updates. `unsupported` covers a dev build and unsigned macOS; the
  // banner and Settings both read it, so it lives here and flows down.
  const [update, setUpdate] = useState<UpdateStatus>({ state: 'idle' })
  /** false on the unsigned macOS build, which cannot replace its own binary.
   *  Seeded from main below; assume it can until told otherwise, so a Windows
   *  install never flashes the macOS wording on first paint. */
  const [selfInstall, setSelfInstall] = useState(true)
  const [notice, setNotice] = useState<Notice | null>(null)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showNotice = useCallback((n: Notice): void => {
    setNotice(n)
    if (noticeTimer.current) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(
      () => setNotice(null),
      n.action ? 9000 : n.linger ? 5000 : 4000
    )
  }, [])
  /** Say one line and let it fade. The plain form — everything that is only
   *  telling you something, which is everything but the undo above. */
  const flash = useCallback((msg: string): void => showNotice({ text: msg }), [showNotice])

  // A document's "Edit in Excel": the real app, lined up beside this window (main/sideBySide.ts).
  const editInItsApp = useCallback(
    (p: string): void => {
      void window.api.editBeside(p).then((r) => {
        if (r.ok) {
          showNotice({
            text: `${r.app} is open beside this tab. Changes show here when you save.`,
            action: { label: 'Undo', run: () => void window.api.undoEditBeside() }
          })
        } else if (r.why === 'permission') {
          showNotice({ text: `Turn on Notealise in the Mac’s Accessibility settings, then press Edit in ${r.app} again.`, linger: true })
        } else if (r.why === 'no-app') {
          showNotice({ text: 'No app on this computer opens this kind of file.', linger: true })
        } else if (r.why === 'narrow') {
          showNotice({ text: `${r.app} is open. This screen is too small to line the two up.`, linger: true })
        } else if (r.why === 'not-placed') {
          showNotice({ text: `${r.app} is open, but its window couldn’t be moved.`, linger: true })
        } else {
          showNotice({ text: `Couldn’t open ${p.slice(p.lastIndexOf('/') + 1)}`, linger: true })
        }
      })
    },
    [showNotice]
  )

  // The message rises clear of a note's corner buttons, and checks again when the
  // window or the columns change while it is up (noticePlace.ts).
  const noticeRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = noticeRef.current
    if (!el) return
    placeNotice(el)
    const again = (): void => placeNotice(el)
    window.addEventListener('resize', again)
    return () => window.removeEventListener('resize', again)
  }, [notice, layout])

  // in-app prompt (window.prompt is unreliable in Electron)
  const [prompt, setPrompt] = useState<{ title: string; value: string } | null>(null)
  const promptResolve = useRef<((v: string | null) => void) | null>(null)
  const ask = useCallback((title: string, initial = ''): Promise<string | null> => {
    setPrompt({ title, value: initial })
    return new Promise((resolve) => {
      promptResolve.current = resolve
    })
  }, [])
  /** true when the press that started the click landed on the backdrop itself —
   *  see the prompt's own note below. */
  const promptDownOutside = useRef(false)
  const closePrompt = (v: string | null): void => {
    setPrompt(null)
    promptResolve.current?.(v)
    promptResolve.current = null
  }

  // --- autosave: 400ms after typing stops, on window blur, and before quit ---
  // Keyed by path now that several notes can be open at once: one timer, but a
  // buffer per dirty note, so a pane you last typed in ten seconds ago still
  // gets written when a pane you are typing in now triggers the flush.
  const dirtyRef = useRef<Map<string, string>>(new Map())
  /** Every note typed in since the app opened — what Earlier versions' "When you
   *  close the app" keeps a copy of as the app quits, open or not. */
  const changedRef = useRef<Set<string>>(new Set())
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // A note being renamed from its title row: Enter drops you into the note while
  // the rename is still on its way, so typing in that gap is held here rather
  // than written under the OLD name (which recreated "Untitled.md" and left the
  // named note empty — bug scan 2026-10-27). `movedTo` covers the one render
  // after the rename lands, before the pane hears its new path.
  const renamingRef = useRef<Set<string>>(new Set())
  const movedToRef = useRef<Map<string, string>>(new Map())
  // Once the panes have rendered with their new paths, the old name is free
  // again (a fresh "Untitled" may well take it) and must not be redirected.
  useEffect(() => {
    movedToRef.current.clear()
  }, [layout])

  /** The flush currently in flight, if any. Two of these must never overlap.
   *
   *  Each pass takes a SNAPSHOT of the dirty map and then clears it, so two
   *  running at once is a lost update, not just wasted work: blur starts pass A
   *  holding note 2's text as it was; while A is awaiting note 1's write the
   *  user types into note 2; a second blur starts pass B, which writes the NEW
   *  text; A then reaches its own snapshot of note 2 and writes the OLD text
   *  over it. The map is empty by then, so disk keeps the stale version and the
   *  newer one survives only in the editor buffer — until the user quits. */
  const flushing = useRef<Promise<void> | null>(null)
  /** Notes whose save is on its way right now. Their typing has left `dirtyRef` but isn't on disk yet,
   *  so an outside change read meanwhile must not replace what the editor shows (bug scan 2026-12-11,
   *  item 7). */
  const savingRef = useRef(new Set<string>())

  const flush = useCallback((): Promise<void> => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    const run = async (): Promise<void> => {
      const pending = [...dirtyRef.current]
      if (!pending.length) return
      dirtyRef.current.clear()
      for (const [path, text] of pending) {
        if (renamingRef.current.has(path)) {
          if (!dirtyRef.current.has(path)) dirtyRef.current.set(path, text)
          continue
        }
        savingRef.current.add(path)
        try {
          await window.api.writeNote(path, text)
          // Keep "Search notes" up to date with what was just saved. Its copy of
          // each note was only refreshed by changes made OUTSIDE the app, so words
          // typed here weren't found (bug scan 2026-10-27).
          if (contentCache.current.has(path)) contentCache.current.set(path, text)
          // ...and the note's own row. Its second line in the sidebar and its "edited"
          // time both come from the tree, which only a walk of the vault refreshed — so
          // what you typed never showed there until something else reloaded the list
          // (app check 2026-11-09). The app's own saves are deliberately not echoed back
          // by the folder watcher, so the row is brought up to date here.
          setTree((t) => withNoteSaved(t, path, notePreview(text), Date.now()))
        } catch (e) {
          // Keep the buffer for a later retry — unless typing has already put a
          // newer one in its place, which must not be overwritten by this one.
          if (!dirtyRef.current.has(path)) dirtyRef.current.set(path, text)
          const why = (e as Error).message
          // "No such file" right after the note's folder was renamed outside the app is
          // normal for a moment: the watcher follows the note to its new place (Windows
          // takes a second or two to settle a renamed folder). Only say so if the typing
          // is still unsaved, under the same name, after that.
          if (/ENOENT/.test(why)) {
            window.setTimeout(() => {
              if (dirtyRef.current.get(path) === text) flash(`Save failed: ${why}`)
            }, 3000)
          } else flash(`Save failed: ${why}`)
        } finally {
          savingRef.current.delete(path)
        }
      }
    }
    // Queue behind whatever is already running, rather than starting a second
    // pass beside it. `then(run, run)` so a rejected predecessor still lets the
    // next one go — a failed save must not wedge every save after it.
    const next = flushing.current ? flushing.current.then(run, run) : run()
    flushing.current = next
    void next.finally(() => {
      if (flushing.current === next) flushing.current = null
    })
    return next
  }, [flash])

  const onDocChange = useCallback(
    (typedPath: string, text: string): void => {
      const path = movedToRef.current.get(typedPath) ?? typedPath
      dirtyRef.current.set(path, text)
      changedRef.current.add(path)
      // Keep the loaded copy current too: a pane that shows this note again
      // later re-seeds from here, and stale text would look like lost edits.
      docsRef.current.set(path, text)
      // An open chart tab on this note follows it (charts/chartTabs.ts).
      chartNoteChanged(path, text)
      // Counted a moment from now, off this keystroke's path, and without redrawing
      // the whole window for it (wordCounts.ts).
      countSoon(path, text)
      // Re-derive the index only when the links or the EMBEDS changed, not on
      // every keystroke: typing inside a paragraph must not cost a backlink
      // rebuild across every open note.
      //
      // Embeds belong in this fingerprint even though the block being rebuilt
      // is about links, because the same index answers "which notes hold this
      // photo" — and that is what the delete dialog reads to warn you that
      // another note is about to lose its picture. Watching links alone meant
      // an embed pasted as TEXT (the only way to make two notes share one file)
      // never reached the index: no warning was shown, the delete went through,
      // and the other note only revealed the damage on the next restart, once
      // the blob cache that had been masking it was empty.
      const targets = indexFingerprint(text)
      if (openTargetsRef.current.get(path) !== targets) {
        openTargetsRef.current.set(path, targets)
        setOpenLinkVersion((v) => v + 1)
      }
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => void flush(), 400)
    },
    [flush]
  )

  /** Read a note from disk into the open-documents map. The version bump is what
   *  the pane showing it reacts to. */
  const loadDoc = useCallback(async (path: string): Promise<void> => {
    if (path === BLANK || loadingRef.current.has(path)) return
    // A document's tab reads its own file (DocView). It never enters the open-notes
    // map: that map is what gets saved, counted, searched, link-scanned and kept as
    // earlier versions, and a PDF must be none of those (docs/plans/file-tabs.md).
    if (isListedDoc(path) || isChartTab(path)) return
    loadingRef.current.add(path)
    let text = ''
    try {
      text = await window.api.readNote(path, true)
    } catch {
      text = '' // unreadable (gone, or not yet written) — show it empty
    } finally {
      loadingRef.current.delete(path)
    }
    // Typing whose save failed after its tab closed is still waiting (dropDoc): show that, not the file.
    const unsaved = dirtyRef.current.get(path)
    if (unsaved !== undefined) text = unsaved
    docsRef.current.set(path, text)
    countNow(path, text)
    setVersions((v) => ({ ...v, [path]: (v[path] ?? 0) + 1 }))
  }, [])

  const loadTree = useCallback(async (): Promise<TreeNode[]> => {
    const t = await window.api.listTree()
    setTree(t)
    return t
  }, [])
  const loadWorkspace = useCallback(async (): Promise<void> => {
    setWorkspace(await window.api.getWorkspace())
  }, [])
  /** Pick up what the other computer arranged (bug scan 2026-12-07, item 22) — unless one of
   *  our own changes came back while this was being read: main doesn't hold a read for a save
   *  in progress, so this answer could be the order from BEFORE your drag. */
  const refreshWorkspace = useCallback(async (): Promise<void> => {
    const seen = wsTaken.current
    const ws = await window.api.getWorkspace()
    if (wsTaken.current === seen) setWorkspace(ws)
  }, [])

  // Appearance: load the active vault's settings (or cached defaults) and apply
  // theme/density/accent to <html>. `applySettings` is the only DOM writer.
  //
  // One save at a time, and the changes that arrive while one is on its way
  // are merged into ONE next save (Reuben, 2026-11-01). A colour picker or a
  // slider that recolours the app live calls this on every pointer move; each
  // call used to go straight to main, which queues them and does a full
  // read-write-rename of settings.json per call — dozens a second, so the app
  // fell further and further behind the pointer and caught up in jumps after
  // it stopped. Merging is safe because main applies partials in order with
  // later keys winning, which is exactly what `{ ...a, ...b }` does. Each
  // caller still gets back the settings its change was saved in.
  //
  // A batch remembers the vault it was asked for in, and is dropped rather
  // than sent if the vault has changed by the time it would go: main writes to
  // whichever vault is open WHEN it is called (main/settings.ts), so a late
  // send would put the old vault's change into the new one.
  const vaultNow = useRef(vault)
  vaultNow.current = vault
  const settingsBatch = useRef<{
    partial: Partial<AppSettings>
    /** the window's copy when the batch began — what its changes were worked out from */
    base: AppSettings
    vault: string | null
    waiters: { resolve: (s: AppSettings) => void; reject: (e: unknown) => void }[]
  } | null>(null)
  const settingsSaving = useRef(false)
  const pumpSettings = useCallback((): void => {
    if (settingsSaving.current || !settingsBatch.current) return
    const batch = settingsBatch.current
    settingsBatch.current = null
    if (batch.vault !== vaultNow.current) {
      batch.waiters.forEach((w) => w.reject(new Error('vault changed before this settings change was saved')))
      return
    }
    settingsSaving.current = true
    window.api.setSettings(batch.partial, batch.base).then(
      (next) => {
        settingsSaving.current = false
        setSettings(next)
        applySettings(next)
        batch.waiters.forEach((w) => w.resolve(next))
        pumpSettings()
      },
      (err) => {
        settingsSaving.current = false
        batch.waiters.forEach((w) => w.reject(err))
        pumpSettings()
      }
    )
  }, [])
  const changeSettings = useCallback(
    (partial: Partial<AppSettings>): Promise<AppSettings> =>
      // Resolves with what was saved, for a caller that writes again straight
      // after: the `settingsRef` copy only catches up at the next render.
      new Promise<AppSettings>((resolve, reject) => {
        const b = settingsBatch.current
        if (b && b.vault === vaultNow.current) {
          b.partial = { ...b.partial, ...partial }
          b.waiters.push({ resolve, reject })
        } else {
          // A batch left over from another vault is dropped by the pump; this
          // one replaces it as the next to send.
          b?.waiters.forEach((w) => w.reject(new Error('vault changed before this settings change was saved')))
          settingsBatch.current = { partial, base: settingsRef.current, vault: vaultNow.current, waiters: [{ resolve, reject }] }
        }
        pumpSettings()
      }),
    [pumpSettings]
  )
  /** Which vault the `settings` in state were read from.
   *
   *  `vault` is set at the START of a folder switch and the settings arrive
   *  several awaits later, so for a moment the two disagree — and the preset
   *  mirror below, which stamps every saved look with the vault it came from,
   *  would file the OLD vault's spaces under the NEW vault's name. Passing the
   *  vault in rather than reading it from state is what keeps the pair honest. */
  const settingsVault = useRef<string | null>(null)
  /** The vault whose settings.json couldn't be read when the window asked (loadSettings). */
  const [settingsHeldFor, setSettingsHeldFor] = useState<string | null>(null)
  /** The same, read at once (syncSpaces runs inside the same pass that loaded the settings). */
  const settingsHeldRef = useRef(false)
  const loadSettings = useCallback(async (forVault: string | null): Promise<AppSettings> => {
    const s = await window.api.getSettings()
    // The file is there but couldn't be read: these are stand-ins. Main refuses every save
    // until it can be read, and nothing is mirrored into the preset library from them
    // (settingsVault stays unset); the effect beside `settingsHeldFor` tries again
    // (bug scan 2026-12-07, item 3).
    const held = !!forVault && (await window.api.settingsHeld())
    settingsVault.current = held ? null : forVault
    settingsHeldRef.current = held
    setSettingsHeldFor(held ? forVault : null)
    setSettings(s)
    applySettings(s)
    return s
  }, [])

  /** Read the saved-preset library (shared/presets.ts).
   *
   *  Declared up here with the other loaders and NOT beside the rest of the
   *  preset code below, because the boot effect lists it as a dependency — and a
   *  deps array is evaluated during render, at the `useEffect` call itself, so a
   *  `const` declared further down would be read before its initialiser has run
   *  and throw on launch. */
  const loadPresets = useCallback(async (): Promise<void> => {
    try {
      setPresets(await window.api.listPresets())
    } catch {
      // The library is a convenience layer over settings.json, which none of
      // this touches — a failure here must never stop a vault opening.
    }
  }, [])

  const rescanLinks = useCallback(async (paths?: string[]): Promise<void> => {
    try {
      const rows = await window.api.scanLinks(paths)
      setLinkRows((prev) => {
        if (!paths) return rows
        // A partial rescan replaces only what it looked at. A path that came back
        // with nothing is a note whose links are gone — or a note that is gone —
        // and either way its old row must not survive.
        const touched = new Set(paths)
        return [...prev.filter((r) => !touched.has(r.path)), ...rows]
      })
    } catch {
      // No vault open yet, or it went away mid-scan. The block shows nothing,
      // which is honest — the alternative is showing a stale set of backlinks.
    }
  }, [])

  /** After a move the app made itself, re-read the links of exactly the notes it
   *  moved. The watcher stays quiet about the app's own moves, so the links list
   *  kept each one under its OLD path — and a tab closed at the new path is read
   *  there too — so after archiving the note you're in and pressing Undo, its
   *  backlink showed twice (found 2026-10-26). A path that is gone comes back
   *  empty, which drops its row. (Every rename too, through `followRename`: a note nothing linked
   *  to kept its links under its old name, and a later rename of a note IT links to missed them —
   *  bug scan 2026-12-11, item 11.) */
  const rescanMoved = useCallback((from: string, to: string): void => {
    const under = (p: string, root: string): boolean => p === root || p.startsWith(root + '/')
    const olds = linkRowsRef.current.map((r) => r.path).filter((p) => under(p, from) || under(p, to))
    const news = olds.map((p) => (under(p, from) ? to + p.slice(from.length) : p))
    const paths = [...new Set([...olds, ...news, ...(/\.md$/i.test(to) ? [to] : [])])]
    if (paths.length) void rescanLinks(paths)
  }, [rescanLinks])

  /** Let go of a note that has just left the strip: write anything unsaved (a
   *  tab closing is not a way to discard edits, and the 400ms autosave may not
   *  have fired), then drop its loaded copy. */
  const dropDoc = useCallback(
    (path: string): void => {
      if (path === BLANK) return // the "+" tab never had a file
      if (isChartTab(path)) {
        // A rename gives the tab a new path under the same key: only a real close forgets it.
        const key = chartTabKey(path)
        if (!layoutRef.current.tabs.some((t) => chartTabKey(t) === key)) forgetChartTab(path)
        return
      }
      const pending = dirtyRef.current.get(path)
      let written: Promise<unknown> = Promise.resolve()
      if (pending !== undefined) {
        dirtyRef.current.delete(path)
        // Behind any save pass already running: one may hold an OLDER copy of this
        // same note and write it after ours, putting the old text back (bug scan
        // 2026-11-19, item 4; why two writes must never overlap: `flushing`).
        const before = flushing.current ?? Promise.resolve()
        written = before.then(
          () => window.api.writeNote(path, pending),
          () => window.api.writeNote(path, pending)
        ).then(
          // its row follows this save too, as in `flush`
          () => setTree((t) => withNoteSaved(t, path, notePreview(pending), Date.now())),
          (e: Error) => {
            // Kept, as `flush` keeps an open note's: the next save tries again, the note shows it if
            // reopened (loadDoc), and a quit writes it to a "Recovered" note. Dropping it here lost the
            // typing for good (bug scan 2026-12-11, item 3).
            if (!dirtyRef.current.has(path)) dirtyRef.current.set(path, pending)
            flash(`Save failed: ${e.message}`)
          }
        )
      }
      // Earlier versions on "When you close the note" (the default): keep the note
      // as it leaves the screen — after its last typing is written. A note that
      // left because it was binned or deleted has nothing to keep; that refusal is
      // expected, so it is not reported.
      if (settingsRef.current.versionEvery === 'close' && !isListedDoc(path)) {
        written = written.then(() => window.api.keepVersionNow(path)).catch(() => {})
      }
      docsRef.current.delete(path)
      // And re-read what it says, because until now nothing did.
      //
      // `liveIndex` lays open buffers over the last vault scan, so while a note
      // is open its edits are in the index for free — and the moment the buffer
      // is dropped the index silently reverts to whatever the scan said, which
      // for a note edited since startup is wrong. That is not cosmetic: the
      // same index answers "which other notes hold this photo", so adding a
      // picture to a note and then switching away made the note invisible to
      // the shared-photo warning. Deleting the photo elsewhere then took it
      // with no warning at all, and the damage only showed on the next restart
      // once the blob cache stopped masking it.
      //
      // After the write, not before: rescanning first would read the old file.
      void written.then(() => rescanLinks([path]))
    },
    [flash, rescanLinks]
  )

  // Back and Forward between notes (Go menu; tabs/navHistory.ts). `navLast` is the
  // note on screen as far as the history knows; `navHold` counts the moments the
  // history must not write — its own steps, and the space change a link makes on
  // its way to a note in another space (`enterSpace`), which would otherwise put
  // that space's last note on the list as somewhere you "went".
  const navRef = useRef<NavHistory>(EMPTY_NAV)
  const navLast = useRef<string | null>(null)
  const navHold = useRef(0)
  /** Tabs you closed, newest last — File → Reopen Closed Note (tabs/closedTabs.ts). */
  const closedRef = useRef<ClosedTab[]>([])

  /** The single way the layout changes. Everything that opens, closes, splits,
   *  cycles or reorders goes through here, so "which notes are loaded" is
   *  reconciled with "which notes are open" in one place instead of at every
   *  call site — and `layoutRef` stays correct for the handler that runs next,
   *  before React has re-rendered. */
  const applyLayout = useCallback(
    /** `quiet` — the whole strip is being swapped (switching space, restoring
     *  the last session, changing vault), so nothing is "opening" or "closing"
     *  and the strip should not animate as if it were. */
    (next: TabLayout, quiet = false): void => {
      const prev = layoutRef.current
      if (next === prev) return
      if (!quiet) noteLayoutChange(prev.tabs, next.tabs)
      notePaneChange(quiet ? [] : prev.panes, next.panes, paneSizes(prev))
      layoutRef.current = next
      setLayout(next)
      for (const gone of prev.tabs) if (!next.tabs.includes(gone)) dropDoc(gone)
      // The history: the note on screen changed, so the one you left goes on
      // Back. Moving between two columns that were both already showing is not
      // going anywhere, so it isn't recorded.
      const now = activePath(next)
      if (navHold.current === 0 && navWorthy(now) && now !== navLast.current) {
        const from = navLast.current
        const sideways = from !== null && prev.panes.includes(from) && prev.panes.includes(now) && next.panes.includes(from)
        if (from !== null && !sideways) {
          // Left by being swapped out of its tab (a sidebar or link click): going
          // back swaps it in again (navHistory.ts `swap`).
          navRef.current = leave(navRef.current, { path: from, swap: !next.tabs.includes(from) && !prev.tabs.includes(now) })
        }
        navLast.current = now
      }
    },
    [dropDoc]
  )

  // After a rename/move, keep every open tab — and any pending unsaved buffer —
  // pointed at the entry's new path (covers a moved folder's descendants too).
  const remapOpen = useCallback(
    (oldPath: string, newRel: string): void => {
      const map = (p: string): string =>
        p === oldPath
          ? newRel
          : p.startsWith(oldPath + '/')
            ? newRel + p.slice(oldPath.length)
            : p
      remapKeys(dirtyRef.current, map)
      remapKeys(docsRef.current, map)
      moveDocEdits(map)
      remapWordCounts(map)
      setVersions((v) => remapRecord(v, map))
      // Back / Forward and Reopen closed note follow it too — BEFORE the layout changes: applyLayout
      // took the renamed note on screen for somewhere new you went, and emptied Forward (bug scan
      // 2026-12-11, item 19).
      navRef.current = renameInNav(navRef.current, oldPath, newRel)
      if (navLast.current) navLast.current = map(navLast.current)
      applyLayout(renamePath(layoutRef.current, oldPath, newRel))
      closedRef.current = renameInClosed(closedRef.current, oldPath, newRel)
      // The voice note on the tape, if its note is the one that moved.
      deckNoteMoved(oldPath, newRel)
      // ...and a recording running in it, or waiting to be added to it.
      voiceNoteMoved(oldPath, newRel)
      // ...and a transcription running for it, or words waiting to go in. Never wired
      // until bug scan 2026-12-07 (item 4): the words were parked under the old name.
      transcribeNoteMoved(oldPath, newRel)
      // A tab open in a space that ISN'T on screen right now lives in
      // spaceTabs' stash (see its declaration), not in layoutRef — the line
      // above never reaches it. Repath every stashed space too, or switching
      // back to it later re-opens the note at a path that no longer exists
      // (spotted 2026-09-28: drag a note onto another space's tab while it's
      // open, and switching between spaces can start the stash before this
      // rename's remap has landed).
      for (const [folder, stashed] of spaceTabs.current) {
        spaceTabs.current.set(folder, renamePath(stashed, oldPath, newRel))
      }
    },
    [applyLayout]
  )

  /** Forget open notes / pending writes that have just left the vault. */
  const forgetIfInside = useCallback(
    (roots: string[]): void => {
      const inside = (p: string): boolean => roots.some((r) => p === r || p.startsWith(r + '/'))
      for (const p of [...dirtyRef.current.keys()]) if (inside(p)) dirtyRef.current.delete(p)
      for (const p of [...docsRef.current.keys()]) if (inside(p)) docsRef.current.delete(p)
      forgetDocEditsUnder(roots)
      applyLayout(closeUnder(layoutRef.current, roots))
      // ...and from every other space's tabs (closeTabsUnder does the same for a move). A loose
      // note binned from another space stayed in this one's strip, reopened empty, and typing
      // in it made the note again beside the one in the Bin (bug scan 2026-12-07, item 5).
      for (const [folder, stashed] of spaceTabs.current) spaceTabs.current.set(folder, closeUnder(stashed, roots))
    },
    [applyLayout]
  )

  // --- spaces ---------------------------------------------------------------
  // The vault's top-level folders ARE the spaces. The tree already comes back
  // vault-relative, so scoping is a slice of it rather than a different query:
  // main keeps returning the whole vault and the sidebar renders one branch.
  // Memoised, not derived inline: an unmemoised `?? []` hands back a fresh array
  // every render, which would defeat the search index's own memo downstream.
  const spaceTree = useMemo<TreeNode[]>(() => {
    if (!space.folder) return tree // no spaces yet — the whole vault is the view
    return tree.find((n) => n.type === 'dir' && n.path === space.folder)?.children ?? []
  }, [tree, space.folder])
  /** The open space's own folder couldn't be read — main lists it, marked, with nothing in it. */
  const spaceUnreadable = useMemo(
    () => !!space.folder && !!tree.find((n) => n.type === 'dir' && n.path === space.folder)?.unreadable,
    [tree, space.folder]
  )
  // Notes sitting loose at the vault root, outside every space. Shown in their
  // own group rather than moved — nothing on disk shifts without being asked.
  // Not in the archive: it holds what was put there, and loose notes weren't.
  const looseNotes = useMemo(
    () => (settings.spaces.length && !inArchive ? tree.filter((n) => n.type === 'file') : []),
    [tree, settings.spaces.length, inArchive]
  )
  // What is in the archive, wherever you are — its button's count and the
  // main search's "also in the archive" line both need it from a space.
  const archiveTree = useMemo<TreeNode[]>(
    () => tree.find((n) => n.type === 'dir' && n.path === archiveFolder)?.children ?? [],
    [tree, archiveFolder]
  )

  // Folders on disk are the source of truth, so every tree load re-syncs the
  // saved spaces against them: a folder made in Explorer becomes a space, and
  // one deleted there stops being one. `reconcileSpaces` returns null when
  // nothing changed, which keeps this from writing settings.json on every load.
  //
  // A vault must never settle on zero REAL (folder-backed) spaces — otherwise
  // the switcher hides and new notes/folders silently land at the vault root
  // ("Not in a space"). If reconciling leaves only the unbound whole-vault
  // placeholder, make a folder and register it. `withNewSpace` already rebinds
  // a lone unbound placeholder rather than appending beside it, so this carries
  // the placeholder's theme/density forward instead of resetting to defaults.
  // Termination: the folder created here is already a bound space in the
  // settings this call writes, so the watcher-triggered call this create
  // provokes sees a bound space and takes the normal no-op path.
  const syncSpaces = useCallback(
    async (t: TreeNode[], current: AppSettings): Promise<void> => {
      // Never on stand-in settings: binding the default space to the real folders wrote the
      // default look over every space (bug scan 2026-12-07, item 3). Main refuses it anyway.
      if (settingsHeldRef.current) return
      const folders = t.filter((n) => n.type === 'dir').map((n) => n.path)
      const reconciled = reconcileSpaces(current, folders)
      const merged = reconciled ? { ...current, ...reconciled } : current
      if (merged.spaces.some((sp) => sp.folder)) {
        if (reconciled) await changeSettings(reconciled)
        return
      }
      // Onboarding's own Spaces step is what's supposed to create the first
      // real space, from what the user picks — this fallback firing first
      // (on the very first tree load, before that screen even shows) would
      // pre-empt it with a blank "New folder" nobody asked for. A vault with
      // zero bound spaces for the length of onboarding is expected, not the
      // "switcher hides, new notes land at the root" problem this guards
      // against for the plain (already-onboarded, no-Onboarding-UI) picker.
      // Read through the ref (see hasOnboardedRef's own note) — `null`, meaning
      // main hasn't answered yet, counts as "not onboarded" here, which is the
      // safe direction: it defers creating a folder until the answer is in.
      if (!hasOnboardedRef.current) {
        if (reconciled) await changeSettings(reconciled)
        return
      }
      try {
        const folder = await window.api.createFolder('')
        await loadTree()
        await changeSettings(withNewSpace(merged, folder))
      } catch (e) {
        flash(`Couldn't create your first space: ${(e as Error).message}`)
        if (reconciled) await changeSettings(reconciled)
      }
    },
    [changeSettings, loadTree, flash]
  )

  /** Kept pointing at the live `colorExistingFolders` below — see the note on
   *  `onColorExistingFolders` in the object this feeds. */
  const colorExistingRef = useRef<(folders: string[]) => void>(() => {})

  /** Kept pointing at the live `openImportedSpace` below — see the note on
   *  `onOpenSpace` in the object this feeds. */
  const openSpaceRef = useRef<(folder: string) => Promise<void>>(async () => {})

  /** Kept pointing at the live `openArchive` below, for the same reason as the
   *  two above: Settings → Archive's "Open the archive" is wired up here. */
  const openArchiveRef = useRef<() => Promise<void>>(async () => {})
  /** The same again for "Archive this space" (`archiveSpace`, beside the rest
   *  of the archive). */
  const archiveSpaceRef = useRef<(folder: string) => Promise<void>>(async () => {})

  /** Kept pointing at the live `followMove` below, for the same reason: the space
   *  rename is declared long before it. */
  const followMoveRef = useRef<(from: string, to: string) => Promise<void>>(async () => {})
  const followRenameRef = useRef<(from: string, to: string) => Promise<void>>(async () => {})

  const spaceActions: SpaceActions = useMemo(
    () => ({
      // Via a ref for the same reason onColorExistingFolders is: it needs
      // switchSpace and settingsRef, both declared further down.
      onOpenSpace: (folder) => openSpaceRef.current(folder),
      onCreateSpace: async () => {
        try {
          const path = await window.api.createFolder('') // '' = vault root
          await loadTree()
          return path
        } catch (e) {
          flash(`Couldn't create the space: ${(e as Error).message}`)
          return null
        }
      },
      onRenameSpace: async (from, to) => {
        try {
          await flush() // typing waiting or on its way is written under the old name first, or a save still out recreates it there (bug scan 2026-12-11, item 4)
          const actual = await window.api.renameEntry(from, to)
          await loadTree()
          await loadWorkspace() // main re-keys the entry and its descendants
          // Anything open inside this space moved with it. Without this the
          // open note keeps its old path and the next autosave writes into a
          // folder that no longer exists. Same call the tree's own rename makes.
          remapOpen(from, actual)
          // A space is a folder: notes in OTHER spaces that link to a photo or file
          // inside it would be left aiming at its old name.
          await followMoveRef.current(from, actual)
          // ...and so would `[[Space/Note]]` links into it from other spaces.
          await followRenameRef.current(from, actual)
          // Main sanitises for cross-platform safety, so say so rather than
          // letting the name quietly come back different — same as tree rename.
          if (actual !== to) flash(`Renamed to "${actual}" (adjusted for cross-platform safety)`)
          // The library keys a preset by (space name, vault), so a rename has to
          // move the saved look with it — otherwise the next mirror writes a
          // second preset under the new name and the old one sits there as a
          // twin that never updates again.
          //
          // Caught SEPARATELY, because by this line the rename has already
          // happened: the folder moved, the tree reloaded, the open tabs were
          // remapped. Letting a preset failure fall to the outer catch returns
          // null, and `renameSpace` reads that as "the rename failed" and skips
          // withSpaceRenamed — leaving settings pointed at a folder that is no
          // longer there. The library is a mirror (it can be rebuilt); the
          // filesystem rename is the real work and it succeeded, so this reports
          // the shortfall and still returns the name main actually used.
          if (vault) {
            try {
              setPresets(await window.api.renamePreset(from, actual, vaultFolderName(vault)))
            } catch (e) {
              flash(`Space renamed, but its saved look kept the old name: ${(e as Error).message}`)
            }
          }
          return actual
        } catch (e) {
          flash(`Couldn't rename the space: ${cleanIpcError(e) || (e as Error).message}`)
          return null
        }
      },
      onDeleteSpace: async (folder) => {
        try {
          // Straight to the OS trash — deliberately NOT window.api.trashEntries,
          // which is the app's own recoverable bin. A deleted space sitting in
          // that bin next to individually-trashed notes conflates two different
          // levels of the hierarchy; the two-step "click again" button is the
          // confirmation, so it doesn't need a second, in-app safety net too.
          setWorkspace(await window.api.deleteSpace(folder))
          await loadTree()
          // If the open note was inside it, close it and drop any pending save —
          // otherwise autosave would try to write it back into a gone folder.
          forgetIfInside([folder])
          return true
        } catch (e) {
          flash(`Couldn't delete the space: ${(e as Error).message}`)
          return false
        }
      },
      // Through a ref, because the implementation needs `run` and the tree
      // helpers, which are declared further down this component — calling it
      // directly here would read a `const` before its initialiser has run. Same
      // idiom `menuHandler` uses below, and for the same reason.
      onColorExistingFolders: (folders) => colorExistingRef.current(folders),
      onOpenArchive: () => openArchiveRef.current(),
      onArchiveSpace: (folder) => archiveSpaceRef.current(folder)
    }),
    [loadTree, loadWorkspace, flash, flush, remapOpen, forgetIfInside, vault]
  )

  /** Open a note. A plain sidebar click REPLACES the focused note — the strip
   *  doesn't grow, which is how clicking a note behaved before tabs existed;
   *  Cmd/Ctrl+click (`newTab`) is what adds one. Notes stay open until closed,
   *  so this only reads from disk the first time. */
  const openNote = useCallback(
    async (p: string, newTab = false): Promise<void> => {
      // A document the app can't draw (slides, an old .doc…) opens in its own app,
      // as a link to it in a note always has — no empty tab (docs/plans/file-tabs.md).
      if (isListedDoc(p) && !docViewOf(p)) {
        if (!(await window.api.openVaultFile(p))) flash(`Couldn't open ${nameOf(p)}`)
        return
      }
      applyLayout(newTab ? addTab(layoutRef.current, p) : replaceActive(layoutRef.current, p))
      if (!docsRef.current.has(p)) await loadDoc(p)
    },
    [applyLayout, loadDoc, flash]
  )

  /** A file whose change can't be saved, waiting on "Try again" or "Close anyway". */
  const [closeAsk, setCloseAsk] = useState<{ path: string; busy: boolean; again: boolean } | null>(null)

  // Every way of closing a tab comes through here. A text or CSV file's change is
  // saved first, and if the computer refuses (another program holds the file) the
  // tab stays until the person decides: closing it would lose the change.
  /** Close a tab you asked to close — remembered for File → Reopen Closed Note,
   *  with the tab it sat before. Every route a person closes by ends here (a tab
   *  closed because its note was binned or deleted does not, on purpose). */
  const shutTab = useCallback(
    (path: string): void => {
      if (navWorthy(path)) closedRef.current = rememberClosed(closedRef.current, layoutRef.current, path)
      applyLayout(closeTab(layoutRef.current, path))
    },
    [applyLayout]
  )

  const closeNote = useCallback(
    (path: string): void => {
      if (!docEditWaiting(path)) return shutTab(path)
      void saveDocEdit(path).then((saved) => (saved ? shutTab(path) : setCloseAsk({ path, busy: false, again: false })))
    },
    [shutTab]
  )

  const retryClose = async (): Promise<void> => {
    if (!closeAsk || closeAsk.busy) return
    const { path } = closeAsk
    setCloseAsk({ path, busy: true, again: false })
    if (await saveDocEdit(path)) {
      setCloseAsk(null)
      shutTab(path)
    } else setCloseAsk({ path, busy: false, again: true })
  }

  // Escape is "not yet": the tab and the change both stay.
  useEffect(() => {
    if (!closeAsk || closeAsk.busy) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setCloseAsk(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeAsk])

  /** The top-level folder a path belongs to — "" for a note loose at the vault
   *  root, which belongs to no space and so shows in all of them. */
  const spaceOf = (p: string): string => (p.includes('/') ? p.slice(0, p.indexOf('/')) : '')

  /** Move to another space, taking this one's tabs with you.
   *
   *  Slides, macOS-Spaces style (Reuben, 2026-09-05). Two phases on one
   *  element, because there is only ever one: the outgoing space is pushed off
   *  in the direction of travel and faded, the content is swapped while nothing
   *  is on screen, and the incoming space arrives from the opposite side. A
   *  cross-fade of two live copies would mean rendering two sidebars and two
   *  sets of panes — two CodeMirrors — for the duration, which is not worth it
   *  for 380ms of motion.
   *
   *  The swap is therefore DELAYED by the out phase. That is the point: an
   *  instant swap followed by a slide-in reads as the new space arriving late,
   *  not as the old one leaving.
   *
   *  Chrome that is not part of a space does not move — the search bar, the
   *  space switcher itself, the sidebar footer. You are still holding those. */
  const switchSpaceNow = useCallback(
    async (folder: string): Promise<void> => {
      const from = settingsRef.current.activeSpaceFolder
      if (from === folder) return
      const arch = settingsRef.current.archive.folder
      // The space to go back to when you leave the archive (`leaveArchive`).
      if (folder === arch && from !== arch) spaceBeforeArchive.current = from

      const swap = async (): Promise<void> => {
        spaceTabs.current.set(from, layoutRef.current)
        // Each space has its OWN island, so the one you were looking into is not
        // the one that arrives. Folding first means the new space's island is
        // never shown mid-open with someone else's notes in it.
        setIslandOpen(false)
        await changeSettings({ activeSpaceFolder: folder })
        applyLayout(spaceTabs.current.get(folder) ?? EMPTY_LAYOUT, true)
      }

      if (!settingsRef.current.animationsEnabled) {
        await swap()
        return
      }

      // Into or out of the archive: no slide — the window switches at once and
      // the archive button's own press is the motion (Sidebar.tsx). Reuben,
      // 2026-10-08, after trying a genie here: "just forget that animation and
      // make it a button that is clicked and has some bounce to it".
      if (folder === arch || from === arch) {
        await swap()
        return
      }

      // Direction of travel: later in the list slides the same way a later
      // desktop does. A space that is not in the list (a link into somewhere
      // unreconciled) gets `1`, which is a direction rather than a guess about
      // one.
      const list = settingsRef.current.spaces
      const a = list.findIndex((sp) => sp.folder === from)
      const b = list.findIndex((sp) => sp.folder === folder)
      const dir: 1 | -1 = b >= 0 && a >= 0 && b < a ? -1 : 1

      // The slide (spaceTransition.ts): the space you are leaving goes out one side as the
      // next comes in from the other, together, and a swipe the same way while it runs just
      // carries it on. Settings go to main FIRST, outside the transition, so the page isn't
      // held on the old picture while it waits; what runs inside is only the React flush.
      if (spaceSlideAvailable()) {
        spaceTabs.current.set(from, layoutRef.current)
        const next = await window.api.setSettings({ activeSpaceFolder: folder })
        await slideSpaces(dir, () => {
          flushSync(() => {
            setIslandOpen(false)
            setSettings(next)
            applyLayout(spaceTabs.current.get(folder) ?? EMPTY_LAYOUT, true)
          })
          applySettings(next)
        })
        return
      }

      // No View Transitions (the browser preview): the older two-step slide.
      setSpaceSlide({ dir, phase: 'out', n: spaceSlideN.current++ })
      await new Promise((r) => setTimeout(r, SPACE_SLIDE_OUT_MS))
      await swap()
      setSpaceSlide({ dir, phase: 'in', n: spaceSlideN.current++ })
    },
    [changeSettings, applyLayout]
  )

  /** One switch at a time, in the order they were asked for. Each one reads the space it is
   *  leaving when ITS turn comes, so two that overlap — quick swipes, a space button
   *  clicked mid-slide, the archive button, a fast Shift+scroll — can't file the tabs of
   *  the space you were in under the wrong name (the second used to read the old space,
   *  pick the same target, and swap in the new space's empty tabs as the old one's).
   *  `queuedTarget` is where the last request is heading until it arrives: what the next
   *  swipe works out its step from. */
  const switchChain = useRef<Promise<void>>(Promise.resolve())
  /** placeNew's turn: two quick New notes each re-ordered the level from the order as it was
   *  BEFORE the other's, and the first one landed at the bottom (bug scan 2026-12-07, item 27). */
  const placeChain = useRef<Promise<void>>(Promise.resolve())
  const queuedTarget = useRef<string | null>(null)
  const switchSpace = useCallback(
    (folder: string): Promise<void> => {
      queuedTarget.current = folder
      const run = switchChain.current.then(() => switchSpaceNow(folder))
      const settled = run.then(
        () => undefined,
        () => undefined
      )
      switchChain.current = settled
      void settled.then(() => {
        if (queuedTarget.current === folder) queuedTarget.current = null
      })
      // A refused switch says why, whichever way it was asked for — a space button, a swipe,
      // Shift+scroll, a link (Reuben, 2026-12-12: a held settings file left the click doing
      // nothing, silently). A caller with words of its own still has the last say: its catch
      // runs after this one.
      void run.catch((e) => {
        const why = cleanIpcError(e)
        if (!why.startsWith('vault changed')) flash(why || "Couldn't switch space.")
      })
      return run
    },
    [switchSpaceNow, flash]
  )

  /** A settings write that may also change which space is on screen — Settings →
   *  Spaces' own tabs, "Add a space", a new space from a saved look, deleting the
   *  space you're in. Those used to write `activeSpaceFolder` straight into
   *  settings, so the sidebar moved but the TABS didn't: the old space's tabs
   *  were shown in the new one and then saved under the wrong space (bug scan
   *  2026-10-27). The rest of the write lands first (a new space must exist
   *  before it can be switched to); the switch itself goes through switchSpace,
   *  the one route that swaps each space's tabs. */
  const changeSettingsAndSpace = useCallback(
    async (partial: Partial<AppSettings>): Promise<void> => {
      const to = partial.activeSpaceFolder
      if (to === undefined || to === settingsRef.current.activeSpaceFolder) {
        await changeSettings(partial)
        return
      }
      const { activeSpaceFolder: _switch, ...rest } = partial
      if (Object.keys(rest).length) await changeSettings(rest)
      await switchSpace(to)
    },
    [changeSettings, switchSpace]
  )

  // Clear the class once the entry animation is over, so the next switch gets a
  // fresh one to fire (an element already carrying the class does not replay
  // it) and nothing is left holding a transform.
  useEffect(() => {
    if (spaceSlide?.phase !== 'in') return
    const t = setTimeout(() => setSpaceSlide(null), SPACE_SLIDE_IN_MS)
    return () => clearTimeout(t)
  }, [spaceSlide])

  /**
   * Shift+wheel slides between spaces (Reuben, 2026-09-05: "shift and scroll
   * slides between spaces for quick movability"). Live over the whole window.
   *
   * Shift+wheel is also the platform gesture for scrolling something sideways,
   * so this has to give way to anything that actually scrolls sideways or it
   * would break the tab strip, the format toolbar's scroller, the path bar, and
   * every wide table and code block in a note. It is checked by MEASURING the
   * ancestor chain — `scrollWidth` against `clientWidth`, plus the computed
   * `overflow-x` — rather than by listing selectors: a class list goes stale the
   * first time someone adds a scroller, and the failure (a table that silently
   * jumps space instead of scrolling) is exactly the kind nobody reports.
   *
   * The wheel is accumulated rather than acted on per event: one flick of a
   * trackpad is dozens of events, and one space per event would fly past every
   * space in the vault. THRESHOLD is the distance that counts as a flick, and
   * the accumulator resets on every switch and after a pause.
   *
   * It clamps at both ends rather than wrapping. Wrapping makes the gesture
   * unpredictable at speed — you cannot tell whether you have gone one space
   * forward or all the way round — and "the last space" is a useful wall.
   */
  useEffect(() => {
    const THRESHOLD = 80
    /** a pause this long starts a fresh flick, so a slow drift never adds up */
    const IDLE_MS = 220
    let travel = 0
    let last = 0
    /** After a flick has moved a space, the rest of its momentum — the same way, for about
     *  another third of a second — is not a second flick. Switching used to take long enough
     *  that the tail was over before the next switch could start, which hid this; a space
     *  now arrives within a frame or two, and a fast flick would have run on through two or
     *  three of them. */
    const HOLD_MS = 400
    let heldDir = 0
    let heldUntil = 0

    const scrollsSideways = (start: EventTarget | null): boolean => {
      let el = start instanceof HTMLElement ? start : null
      while (el && el !== document.body) {
        if (el.scrollWidth - el.clientWidth > 1) {
          const ox = getComputedStyle(el).overflowX
          if (ox === 'auto' || ox === 'scroll') return true
        }
        el = el.parentElement
      }
      return false
    }

    const onWheel = (e: WheelEvent): void => {
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
      // Any modal owns the whole screen while it is up (Settings, the delete
      // prompts, onboarding), and sliding the space out from under one is not a
      // thing to do. `[aria-modal="true"]` is the marker every one of them
      // already carries — the colour popover is `role="dialog"` WITHOUT it, and
      // is deliberately not caught here. Onboarding is gated by
      // `hasOnboardedRef` rather than by a selector — it has no modal marker of
      // its own, and the ref is what this listener can read (it is bound once).
      if (!hasOnboardedRef.current) return
      if (document.querySelector('[aria-modal="true"]')) return
      // Taken by something in the note that scrolls sideways itself (a zoomed-in voice note).
      if (e.defaultPrevented || scrollsSideways(e.target)) return

      const list = settingsRef.current.spaces
      if (list.length < 2) return
      const i = list.findIndex((sp) => sp.folder === (queuedTarget.current ?? settingsRef.current.activeSpaceFolder))
      if (i < 0) return

      // Chromium turns a mouse wheel's deltaY into deltaX while Shift is held,
      // but a trackpad's horizontal swipe arrives as deltaX with no Shift at
      // all — so take whichever axis actually moved, and only once Shift says
      // this was meant as the gesture.
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (d === 0) return
      const now = e.timeStamp
      if (Math.sign(d) === heldDir && now < heldUntil) {
        last = now
        travel = 0
        return
      }
      if (now - last > IDLE_MS || Math.sign(d) !== Math.sign(travel)) travel = 0
      last = now
      travel += d
      if (Math.abs(travel) < THRESHOLD) return

      const dirNow = travel > 0 ? 1 : -1
      const next = i + dirNow
      travel = 0
      heldDir = dirNow
      heldUntil = now + HOLD_MS
      if (next < 0 || next >= list.length) return // clamped, not wrapped
      void switchSpace(list[next].folder)
    }

    // Passive: nothing here calls preventDefault — when the gesture is not
    // taken, the browser's own horizontal scroll must still happen.
    window.addEventListener('wheel', onWheel, { passive: true })
    return () => window.removeEventListener('wheel', onWheel)
  }, [switchSpace])

  /**
   * One space to the left (-1) or right (+1): the shortcut and the trackpad swipe both come
   * here.
   *
   * Worked out from where the last request is HEADING (`queuedTarget`), not from where the
   * app is now: swipes arrive faster than a switch completes, and the second of two quick
   * ones has to go one further than the first, not the same space again. A step never waits
   * and is never dropped — `switchSpace` takes them in turn.
   *
   * At either end of the row nothing moves, and the two regions give a little with the swipe
   * (`nudgeSpaces`) so it still answers. In the archive, which is not in the row, nothing
   * happens at all. Same walls as the Shift+wheel above otherwise: nothing while onboarding or
   * an `aria-modal` window is up.
   */
  const stepSpace = useCallback(
    (dir: 1 | -1): void => {
      if (!hasOnboardedRef.current) return
      if (document.querySelector('[aria-modal="true"]')) return
      const { spaces, activeSpaceFolder } = settingsRef.current
      const i = spaces.findIndex((sp) => sp.folder === (queuedTarget.current ?? activeSpaceFolder))
      if (i < 0) return
      const next = i + dir
      if (next < 0 || next >= spaces.length) {
        nudgeSpaces(dir, motionOn())
        return
      }
      void switchSpace(spaces[next].folder)
    },
    [switchSpace]
  )

  /**
   * A plain two-finger swipe sideways changes space — no Shift (Reuben's first ask,
   * 2026-10-08, and the only trackpad gesture an app can see on his Mac: a three-finger
   * swipe never reaches it). `spaceSwipe.ts` decides what counts as a swipe; this feeds
   * it every wheel event and carries the answer out through `stepSpace`.
   *
   * Left alone: anything with Shift (the older gesture above), Ctrl (Chromium sends a
   * pinch as ctrl+wheel), and anything over a box that scrolls sideways — and the rest of
   * that movement, which the detector is told about. It lives in a ref so it survives this
   * effect re-registering — a fresh one mid-flick would count the rest of the flick as a
   * second swipe.
   */
  const swipeFeed = useRef(createSwipeDetector())
  useEffect(() => {
    const onWheel = (e: WheelEvent): void => {
      if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
      const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1 // lines/pages → px
      const taken = e.defaultPrevented || scrollsSideways(e.target) // a zoomed-in voice note takes its own
      const step = swipeFeed.current(e.deltaX * px, e.deltaY * px, e.timeStamp, taken)
      if (step) void stepSpace(step)
    }
    // Passive, like the Shift+wheel above: nothing here may stop a scroll that isn't ours.
    window.addEventListener('wheel', onWheel, { passive: true })
    return () => window.removeEventListener('wheel', onWheel)
  }, [stepSpace])

  /** switchSpace, but only for a folder `settings.spaces` has actually
   *  reconciled as a space. That check is not optional and is why this exists:
   *  switching to an unregistered folder sets `activeSpaceFolder` to one with no
   *  tab layout of its own, so whatever is opened next lands in what looks like
   *  a blank pane. Every "take me to this note's space" caller goes through
   *  here — following a link, revealing a folder from the path bar, and the
   *  hand-off at the end of onboarding, where the folder in question may be one
   *  an import created seconds ago and syncSpaces hasn't caught up with yet. */
  const enterSpace = useCallback(
    async (folder: string): Promise<void> => {
      if (!folder || folder === settingsRef.current.activeSpaceFolder) return
      // The archive counts: a link to a note in it, or its crumb in the path
      // bar, takes you into the archive like any space.
      const known =
        folder === settingsRef.current.archive.folder ||
        settingsRef.current.spaces.some((sp) => sp.folder === folder)
      if (!known) return
      // On the way to a note in that space: the note the space happens to show
      // when it arrives isn't somewhere you went, so Back skips it (navHold).
      navHold.current++
      try {
        await switchSpace(folder)
      } finally {
        navHold.current--
      }
    },
    [switchSpace]
  )

  // --- links ------------------------------------------------------------------
  /** Show a folder from the path bar. The sidebar does the opening and closing;
   *  what App has to add is the space, because the sidebar only ever renders one
   *  space's branch — so revealing a folder in a space you aren't in has to
   *  switch to it first, or the reveal would silently do nothing. */
  const reveal = useCallback(
    async (folder: string): Promise<void> => {
      await enterSpace(folder.split('/')[0])
      // The space's own crumb has no row of its own — the sidebar is already
      // showing its contents — so revealing it means closing everything else,
      // which an empty ancestor chain does anyway.
      revealRef.current?.(folder)
    },
    [enterSpace]
  )



  /** Open a note beside the one you're in, rather than over it — what Alt+click
   *  on a link does, and what dropping a link on a column's edge does. */
  const openBeside = useCallback(
    async (p: string): Promise<void> => {
      applyLayout(openBesideLayout(layoutRef.current, p))
      if (!docsRef.current.has(p)) await loadDoc(p)
    },
    [applyLayout, loadDoc]
  )

  /** Ask the pane showing `p` to go to a heading or block. Cleared first, so
   *  asking for the SAME one again — the same link clicked twice — is still a new
   *  request: the pane only looks when the request changes, and until
   *  2026-09-29 a second click on a link to where you'd scrolled away from did
   *  nothing (found in the block-links bug check). */
  const requestHeading = useCallback((p: string, heading: string): void => {
    setPendingHeading(null)
    requestAnimationFrame(() => setPendingHeading({ path: p, heading }))
  }, [])

  const openLink = useCallback(
    async (p: string, how: OpenHow, heading?: string | null): Promise<void> => {
      // A note belongs to its space. Following a link into another one takes you
      // there rather than dragging the note across — otherwise the tab strip
      // would show a note the sidebar beside it can't.
      // A background tab can't sit behind a note in another space — the strip
      // only shows one space's tabs — so that link takes you there instead.
      // The one exception is a note in the archive: it opens where you are, with
      // a line across its top saying it is in the archive and offering Put back
      // (Reuben, 2026-10-26 — being thrown into the archive by a link was the
      // part that got in the way). Going INTO the archive is its button's job.
      const s = settingsRef.current
      const archived = spaceOf(p) === s.archive.folder && s.activeSpaceFolder !== s.archive.folder
      const behind = how === 'background' && (archived || spaceOf(p) === s.activeSpaceFolder)
      if (!archived) await enterSpace(spaceOf(p))
      if (heading) requestHeading(p, heading)
      if (how === 'split') await openBeside(p)
      else if (behind) {
        applyLayout(addBackgroundTab(layoutRef.current, p))
        if (!docsRef.current.has(p)) await loadDoc(p)
      } else await openNote(p, how === 'tab' || how === 'background')
    },
    [openBeside, openNote, enterSpace, requestHeading, applyLayout, loadDoc]
  )

  /** Back (-1) or Forward (1) — Go menu, Alt+←/→ (Ctrl+Cmd+←/→ on a Mac), the
   *  mouse's own buttons (tabs/navHistory.ts). A note still open anywhere just
   *  has its tab shown; one that was swapped out of its tab by a click is swapped
   *  back in, so the strip ends up as it was; anything else opens in a tab of its
   *  own. Into another space as a link does — the archive opening where you are. */
  const goStep = useCallback(
    async (dir: -1 | 1): Promise<void> => {
      const here = navLast.current
      const there = (p: string): boolean => !!findNode(treeRef.current, p)
      const step = (dir < 0 ? stepBack : stepForward)(navRef.current, here, there)
      if (!step) return
      const p = step.to.path
      navHold.current++
      try {
        const s = settingsRef.current
        const archived = spaceOf(p) === s.archive.folder && s.activeSpaceFolder !== s.archive.folder
        if (!archived) await enterSpace(spaceOf(p))
        const l = layoutRef.current
        const cur = activePath(l)
        applyLayout(!l.tabs.includes(p) && step.to.swap && navWorthy(cur) ? replaceActive(l, p) : showTab(l, p))
        if (!docsRef.current.has(p)) await loadDoc(p)
        // The note you were on joins the other list, remembering whether this
        // step closed it (so stepping again swaps it back in).
        const v = here && navWorthy(here) ? { path: here, swap: !layoutRef.current.tabs.includes(here) } : null
        navRef.current = v ? (dir < 0 ? pushForward(step.history, v) : pushBack(step.history, v)) : step.history
        navLast.current = p
      } finally {
        navHold.current--
      }
    },
    [enterSpace, applyLayout, loadDoc]
  )

  /** File → Reopen Closed Note (Cmd/Ctrl+Shift+T): the last tab you closed, back
   *  in its old place in the strip and its own space (tabs/closedTabs.ts). */
  /** One reopen at a time: a second press while the first is still switching space took the next
   *  closed note and switched again under it, and the first tab landed in the wrong strip (bug scan
   *  2026-12-11, item 19). */
  const reopening = useRef<Promise<void>>(Promise.resolve())
  const reopenClosed = useCallback((): Promise<void> => {
    const next = reopening.current.then(reopenOne, reopenOne)
    reopening.current = next
    return next
  }, [])
  const reopenOne = async (): Promise<void> => reopenClosedNow.current()
  const reopenClosedNow = useRef<() => Promise<void>>(async () => {})
  reopenClosedNow.current = async (): Promise<void> => {
    // Open here, or in another space's tabs. Not the stash under THIS space's name:
    // that is the copy taken when you last left it, and goes stale once you're back.
    const here = settingsRef.current.activeSpaceFolder
    const openAnywhere = (p: string): boolean =>
      layoutRef.current.tabs.includes(p) || [...spaceTabs.current].some(([f, l]) => f !== here && l.tabs.includes(p))
    const got = takeClosed(closedRef.current, openAnywhere, (p) => !!findNode(treeRef.current, p))
    if (!got) {
      flash('No closed notes to reopen.')
      return
    }
    closedRef.current = got.list
    const { path: p, before } = got.tab
    const s = settingsRef.current
    const archived = spaceOf(p) === s.archive.folder && s.activeSpaceFolder !== s.archive.folder
    if (!archived) await enterSpace(spaceOf(p))
    let l = showTab(layoutRef.current, p)
    if (before && l.tabs.includes(before) && before !== p) l = moveTab(l, p, before)
    applyLayout(l)
    if (!docsRef.current.has(p)) await loadDoc(p)
  }

  /** The sidebar tape player's arrow: back to the note it is playing from —
   *  its space, its tab (opened again if it was closed), the voice note itself
   *  scrolled to. The same "take me to it" as the photo dialog's (`pendingEmbed`). */
  const goToRecording = useCallback(
    async (note: string, rel: string): Promise<void> => {
      if (!noteRefs(treeRef.current).some((n) => n.path === note)) {
        // Binned or deleted since it was played: nothing to go back to.
        ejectDeck()
        flash("That note isn't there any more")
        return
      }
      await enterSpace(spaceOf(note))
      applyLayout(showTab(layoutRef.current, note))
      if (!docsRef.current.has(note)) await loadDoc(note)
      setPendingEmbed({ path: note, file: rel })
    },
    [enterSpace, applyLayout, loadDoc, flash]
  )

  /** A link to a moment in a recording (momentLink.ts), clicked in a note that
   *  doesn't hold it: open a note that does — the way a [[link]] opens one — and
   *  play the voice note from `t`. */
  const openMoment = useCallback(
    async (file: string, t: number, how: OpenHow): Promise<void> => {
      const live = new Set(noteRefs(treeRef.current).map((n) => n.path))
      const note = (mediaUsageRef.current.get(file) ?? []).find((n) => live.has(n))
      if (!note) {
        flash("That recording isn't in any note now. It may have been edited, moved or deleted.")
        return
      }
      await openLink(note, how)
      setPendingEmbed({ path: note, file, at: t })
    },
    [openLink, flash]
  )

  /** Clicking a `[[link]]` to a note nobody has written yet: make it, beside the
   *  note that mentioned it, and open it. The name is sanitised in main, so the
   *  path that comes back is the one to use — never the title we asked for. */
  const createFromLink = useCallback(
    async (dir: string, title: string, how: OpenHow): Promise<void> => {
      try {
        const actual = await window.api.createNote(dir, title)
        markCreated(actual)
        await loadTree()
        await openLink(actual, how)
        if (titleOf(actual) !== title) {
          // The link still resolves onto it — `resolveLink` tries the name as a
          // FILENAME when the exact one matches nothing — so this says what it
          // is called rather than warning that the link is broken.
          flash(nameChangedNotice(title, titleOf(actual)))
        }
      } catch (e) {
        flash(`Couldn't make that note: ${(e as Error).message}`)
      }
    },
    [loadTree, openLink, flash]
  )

  /** Every note in the whole vault, for resolving links. Deliberately not the
   *  space-scoped `allNotes` the search uses: a link may point outside the space
   *  you're in, and showing which space it lands in is the point. */
  //
  // The SAME array until a note or folder is really added, removed, renamed or moved:
  // the tree is renewed after every save now (a note's second line and edited time,
  // `withNoteSaved`), and each open note re-works its incoming links whenever this is
  // a new array — the cost `spaceMarks` below was written to stop.
  const vaultNotesKept = useRef<NoteRef[]>([])
  const vaultNotes = useMemo(() => (vaultNotesKept.current = keepNoteRefs(vaultNotesKept.current, noteRefs(tree))), [tree])

  /** When each note was made and last written, straight off the tree main sends.
   *  Rebuilt with the tree, which is also what the watcher refreshes — so an edit
   *  made in another app updates the "last edited" here without anything extra. */
  const fileTimes = useMemo(() => {
    const out: Record<string, { createdAt?: number; updatedAt?: number }> = {}
    const walk = (nodes: TreeNode[]): void => {
      for (const n of nodes) {
        if (n.type === 'file') out[n.path] = { createdAt: n.createdAt, updatedAt: n.updatedAt }
        else if (n.children) walk(n.children)
      }
    }
    walk(tree)
    return out
  }, [tree])

  /** Each space's folder and emoji — already in the chosen emoji style, so the
   *  path bar, link chips and link hover cards draw it without each needing the
   *  setting. Kept as the SAME array until a folder or emoji really changes:
   *  every settings save hands back a new `settings.spaces`, and each open
   *  note re-works its incoming links whenever this array is new — 50+ ms a
   *  save on a real vault, for a slider tick or a switch that has nothing to do
   *  with links (Reuben, 2026-11-01). */
  const spaceMarksKey = JSON.stringify(
    settings.spaces.map((sp) => ({ folder: sp.folder, emoji: shownEmoji(sp.emoji, settings.emojiStyle) }))
  )
  const spaceMarks = useMemo(() => JSON.parse(spaceMarksKey) as LinkEnv['spaces'], [spaceMarksKey])

  /** What the editors need to know about the vault. Per-pane `path` is added by
   *  the pane itself — a link resolves relative to the note it is written in. */
  const linkEnvBase = useMemo(
    (): Omit<LinkEnv, 'path' | 'blocks' | 'headings'> => ({
      notes: vaultNotes,
      spaces: spaceMarks,
      // how far a voice note's skip buttons jump — arriving with the rest of
      // this is what redraws every voice note on screen when one is changed
      voiceSkip: settings.voiceSkip
    }),
    [vaultNotes, spaceMarks, settings.voiceSkip]
  )

  // --- Mermaid charts' own tabs (docs/plans/flow-charts.md) ---------------------------

  /** Where a note is now, waiting out a rename in progress. Mid-rename its old name is already
   *  gone from disk, and reading it there would make a chart look deleted. */
  const settledPath = useCallback(async (noteNow: () => string): Promise<string> => {
    for (let i = 0; i < 200 && renamingRef.current.has(noteNow()); i++) {
      await new Promise((r) => setTimeout(r, 25))
    }
    // Asked again, not remembered: the tab may have heard its new path while this waited.
    // `movedTo` covers the moment before it has.
    const note = noteNow()
    return movedToRef.current.get(note) ?? note
  }, [])

  /** Change a note from outside its editor, by the one route that fits how it is open:
   *  - on screen: a change in its editor, so its undo, autosave and versions all carry on;
   *  - open in a tab with no editor up: its loaded copy, then the normal save;
   *  - not open at all: read, change and write the file.
   *  Never a whole-note reload under a live editor, which would wipe its undo. */
  const editNote = useCallback(
    async (noteNow: () => string, make: (text: string) => ChartEdit | null): Promise<boolean> => {
      const note = await settledPath(noteNow)
      const splice = (t: string, e: ChartEdit): string => t.slice(0, e.from) + e.insert + t.slice(e.to)
      const view = viewsShowing(note)[0]
      if (view) {
        const e = make(view.state.doc.toString())
        if (!e) return false
        // `formatEdit`: this is a deliberate rewrite, so the filters that mend colour and mark
        // tags as you type leave it alone.
        view.dispatch({ changes: e, annotations: formatEdit.of(true), userEvent: 'input.chart' })
        return true
      }
      const open = docsRef.current.get(note)
      if (open !== undefined) {
        const e = make(open)
        if (!e) return false
        const next = splice(open, e)
        docsRef.current.set(note, next)
        setVersions((v) => ({ ...v, [note]: (v[note] ?? 0) + 1 }))
        onDocChange(note, next)
        return true
      }
      await flush()
      const text = await window.api.readNote(note)
      const e = make(text)
      if (!e) return false
      const next = splice(text, e)
      await window.api.writeNote(note, next)
      if (contentCache.current.has(note)) contentCache.current.set(note, next)
      setTree((t) => withNoteSaved(t, note, notePreview(next), Date.now()))
      chartNoteChanged(note, next)
      return true
    },
    [flush, onDocChange, settledPath]
  )

  const chartBridge = useMemo(
    (): ChartBridge => ({
      // The loaded copy rather than an editor's: every keystroke keeps it current, and after a
      // change from outside it is ahead of the editor, which takes the new text a moment later.
      read: async (noteNow) => {
        const note = await settledPath(noteNow)
        return docsRef.current.get(note) ?? (await window.api.readNote(note))
      },
      edit: editNote,
      // The strip and column labels read a chart's name from outside React.
      named: () => setVersions((v) => ({ ...v }))
    }),
    [editNote, settledPath]
  )

  /** A chart card's Open: its own tab, or the one already open on it. The note's columns are
   *  left as they are: a split on screen is put aside whole, as going to any other tab does. */
  const openChart = useCallback(
    async (note: string, index: number): Promise<void> => {
      let text: string
      try {
        text = await chartBridge.read(() => note)
      } catch {
        flash('Couldn’t open that chart.')
        return
      }
      const charts = findCharts(text)
      if (!charts[index]) return
      const l = layoutRef.current
      const known = openTabFor(l.tabs, note, charts, index)
      const name = chartNames(charts, stripMd(nameOf(note)))[index]
      applyLayout(showTab(l, known ?? makeChartTab(note, charts, index, name)))
    },
    [chartBridge, applyLayout, flash]
  )

  /** Split: the chart beside its note, note on the left. */
  const chartBeside = useCallback(
    (tab: string): void => {
      const note = chartTabNote(tab)
      const next = chartBesideNote(layoutRef.current, note, tab)
      if (next === layoutRef.current) {
        flash('There’s no room for another column.')
        return
      }
      applyLayout(next)
      if (!docsRef.current.has(note)) void loadDoc(note)
    },
    [applyLayout, loadDoc, flash]
  )

  /** Single view: the chart takes the screen, and the notes beside it stay open as tabs. */
  const chartSingle = useCallback(
    (tab: string): void => {
      const l = layoutRef.current
      const at = l.panes.indexOf(tab)
      if (at !== -1) applyLayout(ungroupPanes({ ...l, focus: at }))
    },
    [applyLayout]
  )

  const linkHandlers = useMemo(
    (): LinkHandlers => ({
      open: (p, how, heading) => void openLink(p, how, heading),
      create: (dir, title, how) => void createFromLink(dir, title, how),
      jump: (heading) => requestHeading(activePath(layoutRef.current) ?? '', heading),
      moment: (file, t, how) => void openMoment(file, t, how),
      reveal: (folder) => void reveal(folder),
      inspect: (at) => setInspect(at as Inspect | null),
      dragStart: (p) => setDrag({ kind: 'tab', path: p }),
      dragEnd: () => setDrag(null),
      // The editor has no notice strip of its own, so it borrows this one —
      // the same line "Couldn't make that note" already appears on.
      notify: (message) => flash(message),
      // A note asking for a Settings page (the voice note's "More accurate transcription").
      openSettings: (section) => setSettingsJumpTo(section as SectionId),
      confirmMediaDelete: (req) => {
        // THE FILE ONLY EVER LEAVES WHEN THE LAST NOTE STOPS USING IT.
        //
        // Before this, deleting a picture from ANY note binned the file — which
        // with shared media is the accident waiting to happen: paste a picture
        // into a second note, change your mind, remove it there, and the note
        // you pasted it FROM silently loses its picture. Nothing warned you,
        // because the warning was on the dialog and the dialog was about the
        // note you were in.
        //
        // So while anything else still holds the file, this is not a delete at
        // all: the text goes, the file stays, and it says so. `req.restore()`
        // still puts the text back, so Undo needs nothing extra.
        // The same file a SECOND time in this very note: the other copy still
        // needs it. The usage index leaves this note out on purpose (above), so
        // deleting one of two copies binned the file and the other showed
        // "Recording not found" after a restart (bug scan 2026-10-27).
        const note = req.origin?.note
        const text = note ? docsRef.current.get(note) : undefined
        if (req.file && note && text && indexEmbeds(text).some((t) => resolveVaultPath(t, note) === req.file)) {
          showNotice({ text: 'Removed this copy. The file stays — this note still uses it.' })
          return
        }
        const others = otherNotesUsing(mediaUsageRef.current, req.file, req.origin?.note)
        if (req.file && others.length > 0) {
          showNotice({
            text:
              others.length === 1
                ? 'Removed from this note. The file stays — 1 other note still uses it.'
                : `Removed from this note. The file stays — ${others.length} other notes still use it.`,
            // The escape hatch, and the ONLY route to binning a file that other
            // notes are using. Deliberately a second, aimed action rather than
            // the default: the safe thing has already happened by the time this
            // is offered, so choosing it is an explicit decision to break the
            // other notes — which is exactly the moment the dialog's list of
            // them earns its place.
            action: {
              label: 'Delete the file anyway',
              run: () => {
                setKeepAsking(true)
                setConfirmClosing(false)
                setMediaConfirm(req)
              }
            }
          })
          return
        }
        // Read from the ref, not a captured value: this callback outlives the
        // render it was built in. Asked never to be asked, the file is binned
        // there and then and the notice carries the way back — that route
        // matters more now that the FILE goes, not just the text.
        if (!settingsRef.current.confirmMediaDelete) {
          deleteMediaNowRef.current(req)
          return
        }
        // Always ticked on open: the dialog is only here BECAUSE asking is on.
        setKeepAsking(true)
        setConfirmClosing(false)
        setMediaConfirm(req)
      },
      binPickedMedia: (req) => binPickedMediaRef.current(req),
      moveToNote: (from, to, text, putBack) => moveToNoteRef.current(from, to, text, putBack),
      readNote: async (p) => docsRef.current.get(p) ?? (await window.api.readNote(p)),
      openChart: (note, index) => void openChart(note, index),
      menu: (x, y, items, heading) =>
        setMenu({
          x,
          y,
          heading,
          items: items.map((it) => ({ label: it.label, onClick: it.run, hint: it.hint, checked: it.checked }))
        }),
      // Right-clicking a voice note's skip button. Read from the ref: this
      // callback outlives the render it was built in.
      setVoiceSkip: (side, seconds) =>
        void changeSettings({ voiceSkip: { ...settingsRef.current.voiceSkip, [side]: seconds } })
    }),
    [openLink, createFromLink, reveal, flash, showNotice, requestHeading, changeSettings, openMoment, openChart]
  )

  // Delete-then-confirm for a photo or video pulled out of a note. The editor
  // has ALREADY removed it by the time this opens, which is the point: you
  // confirm something you can see rather than predict. `restore` is the whole
  // of Cancel — it puts the exact text back at the exact offset, and the embed
  // renders again from it because the text is what it was.
  const [mediaConfirm, setMediaConfirm] = useState<MediaDelete | null>(null)
  /** "Show me this file on my computer", on a bin or recovery row.
   *
   *  Asked rather than done, because the folder it opens is a holding pen, not
   *  a place to work. Two things go wrong quietly if nobody says so: moving or
   *  renaming the file there leaves Restore with nothing to find, and editing
   *  the note it came out of erodes the text either side of where the picture
   *  sat — which is exactly what the restore aims at (see MediaOrigin). Neither
   *  is destructive and neither is blocked; both are worth a sentence first. */
  const [revealAsk, setRevealAsk] = useState<{ path: string; note: string | null } | null>(null)
  const askReveal = useCallback((path: string, note: string | null): void => {
    setRevealAsk({ path, note })
  }, [])
  // The exit animation needs the dialog to outlive the decision, so closing is a
  // state of its own and `animationend` is what actually unmounts — the same
  // pattern the settings genie uses for its close.
  const [confirmClosing, setConfirmClosing] = useState(false)
  /** The dialog's two ticks are one switch wearing two boxes, so what is held is
   *  the ANSWER rather than a boolean per box — they cannot drift into both-on
   *  or both-off, and "which is ticked" has exactly one source. */
  const [keepAsking, setKeepAsking] = useState(true)
  /** Read by the window-level shortcut handler further down, which listens in
   *  the CAPTURE phase and so fires no matter what has focus. Ctrl+Tab or Cmd+W
   *  with this dialog open would switch or close the note behind it, and Cancel
   *  restores by document OFFSET — it would put the photo into whatever note
   *  ended up on screen. A ref, not the state, because that handler is an effect
   *  with its own dependency list and must not be torn down and rebuilt every
   *  time a dialog opens. */
  const mediaConfirmRef = useRef(false)
  mediaConfirmRef.current = mediaConfirm !== null

  /** Put the file an embed pointed at into the bin, and hand back its bin id.
   *
   *  Taking a photo out of a note takes it out of the vault too — but into
   *  `.mdnotes/trash`, the same bin a deleted note goes to, with the same 7-day
   *  recovery net beneath it. Nothing here reaches the OS trash.
   *
   *  Null when the move didn't happen (trashEntries logs and skips a file it
   *  can't move). That is what tells an undo there is only text to put back —
   *  correctly, because in that case the file never left. */
  const binMedia = async (file: string, origin: MediaOrigin | null): Promise<string | null> => {
    const ws = await window.api.trashEntries([file], origin ? { [file]: origin } : undefined)
    setWorkspace(ws)
    await loadTree()
    // Newest first (trashEntries unshifts), so a file binned, restored and
    // binned again still finds the record this call just made.
    const id = ws.trash.find((t) => t.from === file)?.id ?? null
    // No row means main couldn't move it (it logs and skips — see workspace.ts's
    // trashEntries). The file is still sitting in the vault, and until this said
    // so the only symptom was a photo that left the note and turned up nowhere:
    // not in the bin, not in recovery, still in the folder. Exactly the silent
    // failure the notice channel exists for.
    if (!id) flash(`Couldn't move ${file.split('/').pop()} to the bin — it's still in your vault`)
    return id
  }

  /** The voice note editor's Save swapped a recording for its edit. The
   *  original goes to the bin under the rule a photo's file follows: only once
   *  nothing uses it — not another voice note in this note (`text` is the note
   *  after the save), not another note. "Put back" on the notice puts the
   *  original line and its recording back, and the new recordings Save made go
   *  to the bin in their place. */
  const binReplacedRecording = (file: string, note: string, text: string, made: string[], revert: () => boolean): void => {
    const putBack = (id: string | null): void => {
      if (!revert()) return void flash('Couldn’t put the original back — the note has changed since')
      if (id) unbinMedia(id, file)
      void window.api.trashEntries(made).then(async (ws) => {
        setWorkspace(ws)
        await loadTree()
      })
    }
    if (indexEmbeds(text).some((t) => resolveVaultPath(t, note) === file)) return
    if (otherNotesUsing(mediaUsageRef.current, file, note).length > 0) {
      showNotice({
        text: 'Saved. The original recording stays — another note still uses it.',
        action: { label: 'Put back', run: () => putBack(null) }
      })
      return
    }
    void binMedia(file, null).then((id) => {
      if (id) showNotice({ text: 'Saved. The original recording is in the bin.', action: { label: 'Put back', run: () => putBack(id) } })
    })
  }

  /** The Undo half of a silent delete: the TEXT is put back by the editor
   *  (`req.restore()`), this puts the file back. Split that way because the
   *  editor owns the document and only main can move a file.
   *
   *  A name taken since would land it somewhere else, leaving the restored
   *  markdown pointing at nothing. Seconds after the delete that is close to
   *  impossible — but silent if it happened, so it says so instead. */
  const unbinMedia = (id: string, from: string): void =>
    void run(async () => {
      const res = asRestoreResult(await window.api.restoreEntries([id]))
      if (!res) return void flash("Couldn't put the file back — restart the app and try again")
      setWorkspace(res.workspace)
      await loadTree()
      const at = res.landed[id]
      if (at && at !== from) flash(`Put the file back as ${at.split('/').pop()} — that name was taken`)
    })

  /** The no-dialog path, taken when the confirmation has been switched off.
   *
   *  Held in a ref because `linkHandlers` above is memoised and this is not —
   *  the same reason `settingsRef` sits beside it. The notice is not a courtesy:
   *  it is the only thing standing between a stray Backspace and a file leaving
   *  the note with nothing said about it. */
  /** Several picked blocks deleted together (blockPick.ts): the files of their voice notes,
   *  pictures and videos go to the bin in one move, under the same rule as one — a file another
   *  note, or this one, still uses stays. One notice; Undo puts the blocks and the files back
   *  (Reuben, 2026-11-07). No dialog: it would have to be one per file. */
  /** A block dropped on a note in the sidebar (LinkHandlers.moveToNote): it goes on the end of
   *  that note, after an empty line, and a notice offers Undo (Reuben, 2026-11-19). An OPEN note
   *  takes it through the typing path, so its editor shows it and the autosave writes it; a
   *  closed one is read and written here — writing disk under an open editor would be undone by
   *  that editor's next save (the same rule as `followRename`). */
  const moveToNoteRef = useRef<(from: string, to: string, text: string, putBack: () => boolean) => void>(() => {})
  moveToNoteRef.current = (from, to, block, putBack) => {
    const setText = async (path: string, next: string): Promise<void> => {
      if (docsRef.current.has(path)) {
        docsRef.current.set(path, next)
        setVersions((v) => ({ ...v, [path]: (v[path] ?? 0) + 1 }))
        onDocChange(path, next)
      } else await window.api.writeNote(path, next)
    }
    const readText = async (path: string): Promise<string> => docsRef.current.get(path) ?? (await window.api.readNote(path))
    void run(async () => {
      let before: string
      try {
        before = await readText(to)
      } catch (e) {
        // The note has gone (binned, renamed outside): the block goes back where it was.
        putBack()
        throw e
      }
      const after = appendBlock(before, block)
      try {
        await setText(to, after)
      } catch (e) {
        // Couldn't be written (a locked or read-only file): the block was already
        // taken out of the note it came from, so it goes back there — it used to
        // end up in neither note (bug scan 2026-11-19, item 6).
        putBack()
        throw e
      }
      void rescanLinks([to, from])
      showNotice({
        text: `Moved to “${titleOf(to)}”.`,
        action: {
          label: 'Undo',
          run: () =>
            void run(async () => {
              // All or nothing: only when neither note has been changed since.
              // Compared without line endings: a note saved with Windows ones is written
              // back with them, so it never matched and Undo was always refused (bug
              // scan 2026-11-19, item 23).
              const lf = (t: string): string => t.replace(/\r\n?/g, '\n')
              if (lf(await readText(to)) !== lf(after)) throw new Error(`“${titleOf(to)}” has changed since, so the move was left as it is.`)
              if (!putBack()) throw new Error(`“${titleOf(from)}” has changed since, so the move was left as it is.`)
              await setText(to, before)
              void rescanLinks([to, from])
            })
        }
      })
    })
  }
  const binPickedMediaRef = useRef<(req: PickedMediaDelete) => void>(() => {})
  binPickedMediaRef.current = (req) => {
    const text = docsRef.current.get(req.note)
    const seen = new Set<string>()
    const go = req.items.filter(({ file }) => {
      if (seen.has(file)) return false
      seen.add(file)
      if (text && indexEmbeds(text).some((t) => resolveVaultPath(t, req.note) === file)) return false
      return otherNotesUsing(mediaUsageRef.current, file, req.note).length === 0
    })
    if (!go.length) return
    void run(async () => {
      const ws = await window.api.trashEntries(
        go.map((g) => g.file),
        Object.fromEntries(go.map((g) => [g.file, g.origin]))
      )
      setWorkspace(ws)
      await loadTree()
      const moved = go.flatMap((g) => {
        const id = ws.trash.find((t) => t.from === g.file)?.id
        return id ? [{ id, file: g.file }] : []
      })
      if (moved.length < go.length) flash(`Couldn't move ${go.length - moved.length === 1 ? 'a file' : `${go.length - moved.length} files`} to the bin — still in your vault`)
      if (!moved.length) return
      showNotice({
        text: moved.length === 1 ? 'Moved its file to the bin.' : `Moved ${moved.length} files to the bin.`,
        action: {
          label: 'Undo',
          run: () => {
            if (!req.restore()) flash('Couldn’t put the blocks back — the note has changed since')
            for (const m of moved) unbinMedia(m.id, m.file)
          }
        }
      })
    })
  }

  const deleteMediaNowRef = useRef<(req: MediaDelete) => void>(() => {})
  deleteMediaNowRef.current = (req) => {
    void run(async () => {
      const id = req.file ? await binMedia(req.file, req.origin) : null
      showNotice({
        text: id ? 'Moved to the bin.' : 'Removed from the note.',
        action: {
          label: 'Undo',
          run: () => {
            req.restore()
            if (id && req.file) unbinMedia(id, req.file)
          }
        }
      })
    })
  }

  /** Commit the decision immediately (so a restored embed reappears behind the
   *  dialog rather than after it), then play the dialog out.
   *
   *  The ticks only bite on Delete. Cancel means "forget I did any of this", and
   *  quietly switching off a safety net while someone backs out of using it is
   *  exactly the kind of thing that safety net exists to prevent. */
  /** Go and look at a note that also holds this picture, from the dialog.
   *
   *  A plain click CANCELS first — the picture goes back where it was and the
   *  dialog closes, so nothing is left half-deleted while you are off reading
   *  something else. You come back and delete once you have seen enough.
   *
   *  Cmd/Ctrl-click opens it in a tab and leaves the dialog standing, which is
   *  what makes the modifier worth having: queue up two or three notes to
   *  inspect and still answer the dialog afterwards. */
  const goToUse = (note: string, newTab: boolean): void => {
    const file = mediaConfirm?.file
    if (!file) return
    setPendingEmbed({ path: note, file })
    if (newTab) {
      void openLink(note, 'tab')
      return
    }
    closeMediaConfirm(true)
    void openLink(note, 'replace')
  }

  const closeMediaConfirm = (restore: boolean): void => {
    if (confirmClosing) return
    const file = mediaConfirm?.file
    if (restore) mediaConfirm?.restore()
    else {
      if (!keepAsking) void changeSettings({ confirmMediaDelete: false })
      // No undo offered here — they were asked, and Cancel was the way out.
      const origin = mediaConfirm?.origin ?? null
      if (file) void run(async () => void (await binMedia(file, origin)))
    }
    setConfirmClosing(true)
  }
  useEffect(() => {
    if (!mediaConfirm || confirmClosing) return
    const onKey = (e: KeyboardEvent): void => {
      // Escape is Cancel, not dismiss: leaving the media deleted because
      // someone pressed Escape would be the dialog answering for them.
      //
      // Enter is deliberately NOT bound. It used to mean Delete, which put the
      // most destructive answer on the key people hit to make a dialog go away
      // — and it now bins a file, not just some text. Focus starts on Cancel
      // (below), so Enter still does something sensible; it just does the safe
      // thing, and Delete has to be aimed at.
      if (e.key === 'Escape') {
        e.preventDefault()
        closeMediaConfirm(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaConfirm, confirmClosing, keepAsking])

  /** The index as it stands now: what main read from disk, with the open buffers
   *  laid over it. `openLinkVersion` is what re-runs this — deliberately not
   *  every keystroke, only the ones that changed a link. */
  const linkIndex = useMemo(
    () => liveIndex(linkRows, new Map(docsRef.current)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linkRows, openLinkVersion, layout.tabs]
  )

  /** Which notes hold which photos, off the same scan — see media/usage.ts.
   *  This is the app KNOWING a picture is in a note, rather than trusting a
   *  breadcrumb written when one was deleted. */
  const mediaUsage_ = useMemo(() => mediaUsage(linkIndex), [linkIndex])
  /** Each note's tagged blocks, off the same index — what a `[[Note#^k3x9]]`
   *  shows after the note's name (shared/blocks.ts). */
  const linkBlocks = useMemo(() => new Map(linkIndex.map((r) => [r.path, r.blocks ?? []])), [linkIndex])
  /** …and their headings, for a heading link written as a path (shared/blocks.ts). */
  const linkHeadings = useMemo(() => new Map(linkIndex.map((r) => [r.path, r.headings ?? []])), [linkIndex])
  /** The same map, reachable from `linkHandlers` — which is memoised, so it
   *  cannot close over `mediaUsage_` and see anything but the first render's
   *  answer. Same reason `settingsRef` exists beside it. */
  const mediaUsageRef = useRef(mediaUsage_)
  mediaUsageRef.current = mediaUsage_
  /** Other notes that will lose their picture if this delete goes through.
   *  Plain, not memoised: a map lookup and a filter over at most a handful of
   *  paths, recomputed only while a dialog is actually open. */
  const alsoUsedBy = otherNotesUsing(mediaUsage_, mediaConfirm?.file ?? null, mediaConfirm?.origin?.note)


  /**
   * A note was renamed — point every `[[link]]` that meant it at its new name.
   *
   * Links resolve by TITLE, so renaming a note breaks every link to it while a
   * move between folders leaves them all working. That is why this only fires on
   * a real rename: rewriting on a move would edit the user's prose for no reason.
   *
   * The order matters and is the whole safety story:
   *   1. `flush()` first, so no note has unsaved text this could clobber.
   *   2. Only notes the index says actually link here — never a vault-wide
   *      text replace, and never a link that resolved somewhere else.
   *   3. An OPEN note is rewritten through `onDocChange`, so the normal autosave
   *      owns the write and the editor sees the change; a closed one is read and
   *      written directly. Writing disk under an open editor would be undone by
   *      that editor's next autosave.
   *   4. `rewriteLinks` returns null when nothing changed, so untouched notes
   *      are never rewritten.
   */
  const followRename = useCallback(
    async (from: string, to: string): Promise<void> => {
      // A move keeps title links working, but PATH links (`[[Physics/Waves]]`)
      // name the folder too, so they are followed as well — for a note, a folder
      // or a whole space (bug scan 2026-10-27).
      if (from === to) return
      await flush()
      // The note list as it was BEFORE the rename. The tree has already been
      // reloaded by the time we get here, so the note is in it under its NEW
      // name — and `[[Waves]]` resolved against that list finds nothing, which
      // is exactly the link we are trying to follow. Putting the old name back
      // is what makes the resolution answer "this one".
      const back = (p: string): string =>
        p === to ? from : p.startsWith(to + '/') ? from + p.slice(to.length) : p
      const notes = noteRefs(treeRef.current).map((n) =>
        n.path === to
          ? n.kind === 'dir'
            ? { ...n, path: from, title: titleOf(from) }
            : { path: from, title: titleOf(from), kind: 'note' as const }
          : back(n.path) !== n.path
            ? { ...n, path: back(n.path) }
            : n
      )
      // The LIVE index, not the last disk scan. A link you have just typed into
      // an open note is only in its buffer: the app's own saves are echo-guarded
      // so the watcher never re-scans them, and that note's row still says it
      // has no links at all — so the loop below skipped it and the link was
      // left pointing at a name nothing answers to. Write a link, rename the
      // note you linked to, and the rename quietly missed it (Reuben,
      // 2026-09-19). `liveIndex` lays the open buffers over the scan, which is
      // what the links block has always read.
      const rows = liveIndex(linkRowsRef.current, new Map(docsRef.current)).filter(
        (r) => r.path !== from
      )
      let changed = 0
      for (const row of rows) {
        if (!row.links.some((l) => l.target)) continue
        const openText = docsRef.current.get(row.path)
        let text: string
        try {
          text = openText ?? (await window.api.readNote(row.path))
        } catch {
          continue // gone since the scan — nothing to rewrite
        }
        const next = rewriteLinks(text, row.path, from, to, notes)
        if (next === null) continue
        changed++
        if (openText !== undefined) {
          // Through the normal typing path, so the editor re-seeds and the
          // autosave — not this function — does the writing.
          docsRef.current.set(row.path, next)
          setVersions((v) => ({ ...v, [row.path]: (v[row.path] ?? 0) + 1 }))
          onDocChange(row.path, next)
        } else {
          try {
            await window.api.writeNote(row.path, next)
            // "Search notes" keeps its own copy of each note, refreshed only by a
            // save here or a change outside — this write is neither, so a search
            // showed the link's old wording until that note changed again (as in
            // `flush`; 2026-11-20).
            if (contentCache.current.has(row.path)) contentCache.current.set(row.path, next)
          } catch (e) {
            flash(`Couldn't update links in ${titleOf(row.path)}: ${(e as Error).message}`)
          }
        }
      }
      if (changed) {
        flash(`Updated links in ${changed} ${changed === 1 ? 'note' : 'notes'}`)
        // Re-read the tree, because nothing else will: these rewrites are the
        // app's own writes, so the watcher's echo guard keeps them silent, and
        // the sidebar's second line would go on quoting the OLD name while the
        // file on disk already said the new one (found on the Windows pass,
        // 2026-09-20). `flush` first — an open note's rewrite is still sitting
        // in its buffer at this point, so reloading before it lands would read
        // the old text straight back.
        await flush()
        await loadTree()
        void rescanLinks()
      } else rescanMoved(from, to) // nothing linked to it: its own links still sit under the old name
    },
    [flush, onDocChange, flash, rescanLinks, rescanMoved, loadTree]
  )

  /**
   * A note — or a folder — moved or was renamed: keep every link to a photo, video
   * or document pointing at the file it meant.
   *
   * Those links are relative to the note, so they break from two directions:
   *
   *   - a note that MOVES to another folder is left aiming at where its files are
   *     not; the files stay (a photo two notes share must not be pulled from under
   *     the other) and the note's links are re-pointed — `pic.png` becomes
   *     `../Physics/pic.png` (`repointFileLinks`). Reuben, 2026-10-05: files stay,
   *     links follow. The same for every note inside a moved folder.
   *   - a FOLDER that moves or is renamed takes its files with it, so a note
   *     OUTSIDE it that linked to one of them is left aiming at the old place
   *     (2026-10-06, Reuben: "fix those bugs"). Main names the notes that might
   *     (`notesMentioning` — the folder's name has to appear in any path into it),
   *     and each is re-pointed at where its file went.
   *
   * Same safety story as `followRename`, and for the same reasons: `flush()`
   * first; an OPEN note is rewritten through `onDocChange` so autosave owns the
   * write, a closed one is read and written directly; and a note that needs
   * nothing is never rewritten. Call it AFTER `remapOpen`, which is what puts the
   * open buffers under their new paths. A note renamed in place cannot break a
   * relative link and returns at once.
   */
  const followMove = useCallback(
    async (from: string, to: string): Promise<void> => {
      if (from === to) return
      // Never throws: by now the move itself has happened, and a failure here must not
      // be reported as the move having failed.
      try {
        const parentChanged = parentOf(from) !== parentOf(to)
        await flush()
        const root = findNode(await window.api.listTree(), to)
        if (!root) return
        const isFolder = root.type === 'dir'
        // A document moved or renamed: the notes that link to it follow, whether it
        // changed folder or only its name (docs/plans/file-tabs.md).
        const isDoc = root.type === 'doc'
        if (!parentChanged && !isFolder && !isDoc) return
        // Where a FILE went: with the folder, if it was inside it.
        const moved = (f: string): string =>
          f === from ? to : f.startsWith(from + '/') ? to + f.slice(from.length) : f
        const inside = (p: string): boolean => p === to || p.startsWith(to + '/')
        // Each note to look at, under its NEW path, with where it lived BEFORE — the
        // place its relative links were written from. A note that did not move is
        // its own "before".
        const todo = new Map<string, string>()
        if (parentChanged && !isDoc) {
          const walk = (n: TreeNode): void => {
            if (n.type === 'dir') n.children?.forEach(walk)
            else if (/\.md$/i.test(n.path)) todo.set(n.path, from + n.path.slice(to.length))
          }
          walk(root)
        }
        if (isFolder || isDoc) {
          const name = nameOf(from)
          // `Photos/` — a path into a folder passes through its name AND the slash after
          // it, and that keeps ordinary prose that merely says "Photos" from being read.
          // A folder's name with the slash after it; a document's name as it is (its
          // extension keeps ordinary prose from matching).
          const needles = [...new Set([name, encodeURIComponent(name), encodeTarget(name)])].map((n) => (isDoc ? n : n + '/'))
          for (const p of await window.api.notesMentioning(needles)) {
            if (!todo.has(p)) todo.set(p, inside(p) ? from + p.slice(to.length) : p)
          }
        }
        let changed = 0
        for (const [path, was] of todo) {
          const openText = docsRef.current.get(path)
          let text: string
          try {
            text = openText ?? (await window.api.readNote(path))
          } catch {
            continue
          }
          const next = repointFileLinks(text, was, path, moved)
          if (next === text) continue
          changed++
          if (openText !== undefined) {
            docsRef.current.set(path, next)
            setVersions((v) => ({ ...v, [path]: (v[path] ?? 0) + 1 }))
            onDocChange(path, next)
          } else {
            try {
              await window.api.writeNote(path, next)
            } catch (e) {
              flash(`Couldn't keep the photo and file links in ${titleOf(path)}: ${(e as Error).message}`)
            }
          }
        }
        if (changed) {
          flash(`Kept the photo and file links working in ${changed} ${changed === 1 ? 'note' : 'notes'}`)
          await flush()
          void rescanLinks()
        }
      } catch (e) {
        flash(`Couldn't check the photo and file links after that move: ${(e as Error).message}`)
      }
    },
    [flush, onDocChange, flash, rescanLinks]
  )
  // Reachable from callbacks declared ABOVE this point (the space rename).
  followMoveRef.current = followMove
  followRenameRef.current = followRename

  // Anything that puts a note in a pane — a drop, a keyboard cycle, a restored
  // layout — goes through here for its content, so no path has to remember to
  // load it. Panes whose note is already loaded cost nothing.
  useEffect(() => {
    for (const p of layout.panes) if (!docsRef.current.has(p)) void loadDoc(p)
  }, [layout.panes, loadDoc])

  // Put back the tabs and the split the app was closed on. Checked against the
  // freshly loaded tree, so notes renamed or binned in the meantime are simply
  // dropped rather than reopened as dead paths (`restoreLayout`).
  const sessionReady = useRef(false)
  const restoreSession = useCallback(
    (t: TreeNode[], s: AppSettings): void => {
      if (s.startup === 'last') {
        // Only the notes that belong to the space being restored INTO. A saved
        // session can carry tabs from a space you left, and reopening them here
        // would put a note in the strip that the sidebar beside it doesn't show
        // — the same confusion switching spaces now avoids. A note loose at the
        // vault root belongs to no space and comes back in any of them.
        const home = s.activeSpaceFolder
        const mine = (p: string): boolean => {
          const owner = p.includes('/') ? p.slice(0, p.indexOf('/')) : ''
          // A loose note shows in every space but not in the archive (it isn't
          // in its sidebar either). A note IN the archive belongs to the
          // archive, not to "no space": without the archive check below it came
          // back into whichever space you were in, as a tab the sidebar beside
          // it doesn't show.
          if (!owner) return home !== s.archive.folder
          return owner === home || (owner !== s.archive.folder && !s.spaces.some((sp) => sp.folder === owner))
        }
        // A chart's tab comes back with its note.
        applyLayout(restoreLayout(s.session, (p) => mine(p) && !!findNode(t, chartTabNote(p))), true)
      }
      // From here the layout is the user's, and worth saving. Until it is, an
      // empty layout must NOT be written back — that would wipe the session
      // that this very boot is in the middle of restoring.
      sessionReady.current = true
    },
    [applyLayout]
  )

  // The vault's settings.json couldn't be read (loadSettings): say so once, and read it again
  // every couple of seconds. Once it reads, the real looks are on screen, the spaces are bound to
  // their folders as a launch would, and — if nothing has been opened meanwhile — the last
  // session's tabs come back (bug scan 2026-12-07, item 3).
  useEffect(() => {
    if (!settingsHeldFor) return
    flash("Your settings file is busy — another program, like OneDrive, has it open. Your spaces' looks come back as soon as it can be read.")
    const forVault = settingsHeldFor
    let busy = false // one read at a time, however slow
    const t = setInterval(() => {
      if (busy || vaultNow.current !== forVault) return
      busy = true
      void (async () => {
        try {
          const s = await loadSettings(forVault)
          if (settingsHeldRef.current) return
          clearInterval(t)
          // The read above ends this effect (settingsHeldFor goes back to null); what follows
          // still runs, for this vault only.
          if (vaultNow.current !== forVault) return
          const tree = await loadTree()
          await syncSpaces(tree, s)
          if (layoutRef.current.tabs.length === 0) restoreSession(tree, s) // as the launch does
        } finally {
          busy = false
        }
      })()
    }, 2000)
    return () => clearInterval(t)
  }, [settingsHeldFor, flash, loadSettings, loadTree, syncSpaces, restoreSession])

  // initial load: open the saved vault, or fall through to the picker.
  useEffect(() => {
    void (async () => {
      const [v, onboarded, resumeStep] = await Promise.all([
        window.api.getVault(),
        window.api.getOnboarded(),
        window.api.getOnboardingStep()
      ])
      setVault(v)
      setHasOnboarded(onboarded)
      // Eagerly, not waiting for the re-render the setState above schedules:
      // syncSpaces is called further down IN THIS SAME PASS and reads the ref,
      // so leaving it at `null` until React re-renders would make the very
      // first sync of an already-onboarded vault skip the "no real spaces —
      // make one" fallback it exists for.
      hasOnboardedRef.current = onboarded
      // Validated against the current STEPS list rather than trusted as-is —
      // a step name from a build that no longer has it (e.g. the removed
      // 'walkthrough') would otherwise render nothing at all.
      if (resumeStep && (STEPS as readonly string[]).includes(resumeStep)) {
        setOnboardingResumeStep(resumeStep as StepId)
      }
      // Three independent reads (tree walk, workspace.json, settings.json) —
      // run concurrently rather than summing their latencies, which matters on
      // a large or slow-syncing vault (see MAX_MS in StartupSplash.tsx).
      let loadedTree: TreeNode[] = []
      let s: AppSettings
      // The vault that is open — `v`, unless its folder turns out not to be readable.
      let open = v
      if (v) {
        const [t, , loadedSettings] = await Promise.all([
          // The folder is there but can't be listed: its permissions changed, or the
          // computer refused the app access to it. Left to reject, this stopped the
          // boot before `setReady` — the window sat on "Loading…" for good, on every
          // launch, with no way to choose another folder (app check 2026-11-09).
          loadTree().catch(() => null),
          loadWorkspace(),
          loadSettings(v)
        ])
        s = loadedSettings
        if (t) loadedTree = t
        else {
          // Treated like a folder that has gone: the plain "Choose folder…" screen
          // below. Nothing is synced or restored against a tree that never arrived —
          // an empty one would drop every space and every saved tab.
          open = null
          setVault(null)
          setVaultUnreadable(true)
        }
      } else {
        s = await loadSettings(null)
      }
      // Only now, not before the settings read above: Onboarding (which reads
      // `ready`) also reads `space.theme` for its Welcome-screen clip, and
      // rendering that off DEFAULT_SETTINGS's optimistic default rather than
      // the real loaded value picked the wrong clip once during testing —
      // same class of bug the comment below already guards for splashActive.
      setReady(true)
      // Gated on the just-loaded REAL settings, not the optimistic default —
      // triggering off the default and correcting a moment later flashed the
      // splash on and yanked it off mid-clip for anyone who'd turned it off.
      // Also gated on onboarding already being done: Onboarding's Welcome
      // screen plays this same clip itself, so the ambient one stays off
      // until that flow has actually finished.
      if (open && s.playStartupAnimation && onboarded) setSplashActive(true)
      if (open) await syncSpaces(loadedTree, s)
      if (open) restoreSession(loadedTree, s)
      if (open) await loadPresets()
      if (open) await rescanLinks() // one walk of the vault; incremental after this
      // Last, once the tabs are back: it can move notes that are open.
      if (open) await adoptOldArchiveRef.current()
    })()
  }, [loadTree, loadWorkspace, loadSettings, restoreSession, syncSpaces, rescanLinks, loadPresets])

  // Remember the whole layout — which notes are open, how they're split, which
  // pane you were in — regardless of the current startup preference, so turning
  // "Reopen your tabs" on later picks up naturally instead of being stuck on
  // whatever was open when the toggle was flipped. Debounced, because clicking
  // between panes changes `focus` and that shouldn't be a file write each time.
  // Bypasses changeSettings: this shouldn't re-run applySettings on every click.
  useEffect(() => {
    if (!vault || !sessionReady.current) return
    const t = setTimeout(() => {
      void window.api.setSettings({
        // `sizes` is written straight through, undefined and all: an even split
        // carries none, so a layout nobody has dragged persists exactly as it
        // did before this feature existed.
        session: {
          tabs: layout.tabs,
          panes: layout.panes,
          focus: layout.focus,
          sizes: layout.sizes,
          // Splits you've stepped out of come back after a restart too. Absent
          // when there are none, like `sizes`.
          parked: layout.parked
        }
      })
    }, 400)
    return () => clearTimeout(t)
  }, [layout, vault])

  // A space's folder can be made, renamed or deleted outside the app, so the
  // saved spaces re-sync whenever the tree does — not only at startup.
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  // Every colour picker's recent and starred colours (color/memory.ts). The
  // store holds them so the pickers deep in the editor need no props; settings
  // is where they are saved, app-wide rather than per space.
  useEffect(() => {
    bindColorMemory({ recent: settings.recentColors, saved: settings.savedColors }, (m) => {
      changeSettings({ recentColors: m.recent, savedColors: m.saved }).catch(() => {
        // no vault open yet — the picker still remembers until the window closes
      })
    })
  }, [settings.recentColors, settings.savedColors, changeSettings])

  // Any space left on 'system' (the default for a brand-new one — see
  // DEFAULT_SPACE) should re-skin live if the OS is switched while the app is
  // open, not just at next launch. `applySettings` re-resolves 'system' itself
  // and is a no-op paint for a space pinned to a fixed theme, so this can fire
  // unconditionally rather than checking the active space's theme first.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => applySettings(settingsRef.current)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])

  // A pack's font that isn't on this computer — ticked while offline, or its download dropped —
  // is fetched when the pack's space opens (at launch, or a switch to it). Before, the pack stayed
  // on in the fallback font for good, with nothing to say so (Windows pass 2026-12-18). Up to five
  // tries a few seconds apart (a PC that drops connections to the font site was measured failing
  // 3 in 5), once per font per launch; a tick in Settings still downloads its font there, as before.
  const packFontsTried = useRef(new Set<string>())
  useEffect(() => {
    const sp = activeSpace(settingsRef.current)
    const pack = sp.pack ? findPack(sp.pack.id, settingsRef.current.userPacks) : undefined
    if (!pack) return
    const todo = packFontsToFetch(pack).filter(
      (id) => (id === sp.font || id === sp.dyslexiaFont) && !packFontsTried.current.has(id)
    )
    if (!todo.length) return
    for (const id of todo) packFontsTried.current.add(id)
    void (async () => {
      const have = new Set((await window.api.listInstalledFonts()).map((f) => f.id))
      for (const id of todo) {
        if (have.has(id)) continue
        for (let tries = 0; tries < 5; tries++) {
          if (tries) await new Promise((r) => setTimeout(r, 2000 * tries))
          const res = await window.api.downloadFont(id)
          if (!res.ok) continue
          await loadInstalledFont(res.font)
          applySettings(settingsRef.current)
          break
        }
      }
    })().catch(() => {})
  }, [space.folder])

  /** Show the space an import just wrote into.
   *
   *  An importer's writes all go through the vault's echo-guard (`markWrite`),
   *  so the watcher stays silent about them by design — which means a whole new
   *  space can appear on disk with nothing telling the sidebar it exists. The
   *  notes were there and invisible until a relaunch. Hence the explicit
   *  reload; and `syncSpaces` has to run BEFORE the switch, because the new
   *  folder only becomes a *space* once reconcile has recorded it, and
   *  switching to a folder that isn't one yet silently does nothing. */
  openSpaceRef.current = async (folder: string): Promise<void> => {
    try {
      const t = await loadTree()
      await syncSpaces(t, settingsRef.current)
      // The import stamped the new space with today (main/ipc.ts), which the
      // "?" on its old notes reads.
      setWorkspace(await window.api.getWorkspace())
      await switchSpace(folder)
    } catch (e) {
      flash(`Couldn't open "${folder}": ${(e as Error).message}`)
    }
  }

  // --- the saved-preset library (shared/presets.ts) ---------------------------
  // Two halves. The effect MIRRORS every space into the library — that is why
  // there is no "save preset" button and no way to end up with a stale one. The
  // actions below are the other direction: pouring a saved look back onto a
  // space, which is what makes the library worth keeping across a folder switch.
  //
  // It lives in App rather than in the settings window because the mirror has to
  // run whether or not that window is open.

  /** What was last mirrored. Without it every settings write would rewrite the
   *  whole library, and `session` alone is written on each click between panes —
   *  on a vault inside OneDrive that is real sync churn for no change at all. */
  const mirroredRef = useRef('')

  useEffect(() => {
    // Not `if (!vault)`: mid-switch, `vault` is already the new folder while
    // `settings` is still the old one's, and mirroring then would save the old
    // vault's spaces under the new vault's name. Wait for the two to agree.
    if (!vault || settingsVault.current !== vault) return
    const origin = vaultFolderName(vault)
    // An unbound space (`folder: ''`) stands for the whole vault and has no
    // name, so there is nothing to call its preset — it isn't mirrored.
    const drafts = settings.spaces.filter((s) => s.folder).map((s) => presetFromSpace(s, origin, 0))
    if (drafts.length === 0) return
    // `origin` is part of the key so switching vault always counts as a change,
    // even between two vaults whose spaces happen to look identical.
    // Stringified rather than concatenated with a separator: no character is
    // illegal in a folder name, and a raw control character as the delimiter is
    // what already makes this file read as binary to grep (CLAUDE.md).
    const key = JSON.stringify([origin, drafts.map((d) => [d.name, lookKey(d.look)])])
    if (key === mirroredRef.current) return
    const t = setTimeout(() => {
      mirroredRef.current = key
      const at = Date.now()
      void window.api
        .syncPresets(drafts.map((d) => ({ ...d, savedAt: at })))
        .then(setPresets)
        .catch(() => {
          mirroredRef.current = '' // let the next change try again
        })
    }, 800)
    return () => clearTimeout(t)
  }, [vault, settings.spaces])

  // Save as you record (voiceRecorder.ts, main/vault.ts): a recording a crash
  // left unfinished is put back — saved beside its note by main, added to the
  // note here — a moment after the vault opens.
  useEffect(() => {
    if (!vault || typeof window.api.recordingsLeft !== 'function') return
    let stale = false
    const t = setTimeout(() => {
      void window.api
        .recordingsLeft()
        .then((list) => {
          if (stale || !list.length) return
          addRecovered(list, flash)
          void loadTree()
        })
        .catch(() => {})
    }, 1500)
    return () => {
      stale = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault])

  /** Make a space out of a saved look: a folder named after the preset, with
   *  that look already on it. The one thing the drag cannot express — there is
   *  no tab to drop onto when the space doesn't exist yet — and what rebuilds a
   *  setup in a folder that has never seen it. */
  const newSpaceFromPreset = async (preset: SpacePreset): Promise<void> => {
    if (settingsRef.current.spaces.filter((s) => s.folder).length >= SPACE_CAP) {
      flash(`You can have up to ${SPACE_CAP} spaces`)
      return
    }
    try {
      // Created with its final name, never created-then-renamed: `syncSpaces`
      // runs on every tree load and would register a temporary "New folder" as
      // a real space in between.
      const folder = await window.api.createFolder('', preset.name)
      await loadTree()
      const current = settingsRef.current
      const created = withNewSpace(current, folder)
      // ONE settings write. Registering the space and then patching its look
      // would paint the app twice — default theme for a frame, then the
      // preset's.
      const merged = { ...current, ...created }
      await changeSettingsAndSpace({ ...created, ...withSpacePatch(merged, folder, preset.look) })
      flash(
        folder === preset.name
          ? `Created "${folder}" from your saved look`
          : `Created "${folder}" from your saved look (name adjusted for cross-platform safety)`
      )
    } catch (e) {
      flash(`Couldn't create a space from "${preset.name}": ${(e as Error).message}`)
    }
  }

  /** `newSpaceFromPreset` is a plain const, rebuilt every render; the memo below
   *  must not depend on it or the actions would rebuild each time. Same ref
   *  idiom `onColorExistingFolders` uses, and for the same reason. */
  const newSpaceFromPresetRef = useRef(newSpaceFromPreset)
  newSpaceFromPresetRef.current = newSpaceFromPreset

  const presetActions: PresetActions = useMemo(
    () => ({
      // The folder and everything in it are untouched — only the ticked parts of
      // the look move. `withSpacePatch` re-pins `folder` last for exactly this
      // reason, and `pickLook` is what makes "leave my format buttons alone"
      // mean it.
      onApply: (preset, folder, parts) => {
        const patch = pickLook(preset.look, parts)
        const current = settingsRef.current
        if (folder === ALL_SPACES) {
          // Deliberately one write across every space rather than a loop of
          // them: each `setSettings` is a full read-modify-write of
          // settings.json, so a loop would rewrite the file once per space and
          // repaint the app in between.
          void changeSettings({ spaces: current.spaces.map((sp) => ({ ...sp, ...patch, folder: sp.folder })) })
          flash(`"${preset.name}" applied to every space`)
          return
        }
        void changeSettings(withSpacePatch(current, folder, patch))
        flash(`"${preset.name}" applied to ${folder}`)
      },
      onNewSpace: (preset) => void newSpaceFromPresetRef.current(preset),
      onDelete: (id) => {
        void window.api.deletePreset(id).then(setPresets)
      },
      onExport: (ids) => {
        void window.api
          .exportPresets(ids)
          .then((written) => {
            // null means the save dialog was cancelled, which needs no report.
            if (written) flash(`Saved to ${written.split(/[\\/]/).pop()}`)
          })
          .catch((e: Error) => flash(`Couldn't export: ${e.message}`))
      },
      onImport: (text) => {
        void window.api
          .importPresets(text)
          .then(({ added, found, cancelled, presets: list }) => {
            setPresets(list)
            if (cancelled) return // closed the picker; nothing to report
            // Three outcomes, three sentences. Saying "no presets in that file"
            // when the file was fine and the library was full sends you to look
            // at the wrong thing.
            flash(
              added > 0
                ? `Imported ${added} ${added === 1 ? 'preset' : 'presets'}`
                : found > 0
                  ? `Your preset library is full (${PRESET_CAP}) — delete some first`
                  : 'No presets in that file'
            )
          })
          .catch((e: Error) => flash(`Couldn't import: ${e.message}`))
      }
    }),
    [changeSettings, flash]
  )

  // external changes → refresh the tree, and every open tab that changed (not
  // just the focused one: a note edited on disk while it sits in the other half
  // of a split has to update there too)
  useEffect(() => {
    return window.api.onVaultChanged(async ({ paths }) => {
      // Search's copy of the notes that changed on disk — only those, not every
      // note's (searchCache.ts).
      forgetChanged(contentCache.current, paths)
      // Only what changed gets re-read for links — the watcher already tells us
      // exactly which notes those are, and it already debounces by 100ms.
      void rescanLinks(paths.filter((p) => p.toLowerCase().endsWith('.md')))
      const t = await loadTree()
      await syncSpaces(t, settingsRef.current)
      // The order, pins and colours the other computer saved come with its notes: a note made
      // there sat at the bottom here until the next pin, drag or bin (bug scan 2026-12-07, item
      // 22). Its order file can land a moment after the note, so a second look follows.
      void refreshWorkspace().catch(() => {})
      setTimeout(() => void refreshWorkspace().catch(() => {}), 3000)
      const onDisk = new Set(flattenNotes(t).map((n) => n.path))
      const docsOnDisk = new Set(flattenDocs(t).map((n) => n.path))
      // A note with unsaved typing whose FOLDER was renamed or moved outside the
      // app (Finder, a sync from another computer): follow it to its new place
      // when exactly one note of that name has just appeared, so the typing is
      // saved there instead of failing on every save and being lost on quit
      // (bug scan 2026-10-27).
      for (const p of [...dirtyRef.current.keys()]) {
        if (onDisk.has(p) || renamingRef.current.has(p)) continue
        const name = p.slice(p.lastIndexOf('/') + 1)
        const open = new Set(layoutRef.current.tabs)
        const arrived = (q: string): boolean => paths.some((x) => q === x || q.startsWith(x + '/'))
        const found = [...onDisk].filter((q) => q !== p && !open.has(q) && (q === name || q.endsWith('/' + name)) && arrived(q))
        if (found.length === 1) {
          remapOpen(p, found[0])
          void flush()
        }
      }
      // Tabs kept for spaces that aren't on screen are not in the layout above, so
      // a note moved or deleted outside the app while you were elsewhere would
      // come back as an empty tab (and typing would recreate it). Drop them now.
      for (const [folder, stashed] of spaceTabs.current) {
        let next = stashed
        for (const tab of stashed.tabs) {
          // The blank "Select a note" column has no file to have gone (bug scan 2026-12-07, item 24).
          if (tab === BLANK) continue
          // A chart's tab stands or falls with its note.
          const q = chartTabNote(tab)
          if (!onDisk.has(q) && !docsOnDisk.has(q) && !dirtyRef.current.has(q)) next = closeTab(next, tab)
        }
        if (next !== stashed) spaceTabs.current.set(folder, next)
      }
      // A refused change whose file just changed or went: try it now. That try looks
      // at the file first, so another program's own save is never written over.
      for (const p of docEditsOwed()) {
        if (paths.includes(p) || !docsOnDisk.has(p)) void saveDocEdit(p)
      }
      for (const p of layoutRef.current.tabs) {
        if (!paths.includes(p)) continue
        if (isListedDoc(p)) {
          // A document changed outside: its tab reads it again (the version is what
          // DocView reloads on) — or closes, if it has gone.
          if (docsOnDisk.has(p)) setVersions((v) => ({ ...v, [p]: (v[p] ?? 0) + 1 }))
          else applyLayout(closeTab(layoutRef.current, p))
          continue
        }
        if (dirtyRef.current.has(p) || savingRef.current.has(p)) continue // don't clobber unsaved edits
        try {
          const text = await window.api.readNote(p)
          // Typing (or a save) that started while the file was being read wins, as above.
          if (dirtyRef.current.has(p) || savingRef.current.has(p)) continue
          docsRef.current.set(p, text)
          countNow(p, text)
          setVersions((v) => ({ ...v, [p]: (v[p] ?? 0) + 1 }))
        } catch {
          docsRef.current.delete(p) // gone from disk — close its tab
          applyLayout(closeTab(layoutRef.current, p))
        }
      }
      // Chart tabs: gone with their note, and told when it changed outside the app.
      for (const p of layoutRef.current.tabs) {
        if (!isChartTab(p)) continue
        const n = chartTabNote(p)
        if (!onDisk.has(n) && !dirtyRef.current.has(n)) applyLayout(closeTab(layoutRef.current, p))
      }
      for (const p of paths) chartNoteChanged(p, docsRef.current.get(p))
    })
  }, [loadTree, refreshWorkspace, syncSpaces, applyLayout, rescanLinks, remapOpen, flush])

  // Back to this window: whatever the other computer arranged meanwhile shows (item 22, as above).
  useEffect(() => {
    const back = (): void => void refreshWorkspace().catch(() => {}) // no folder open yet
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [refreshWorkspace])

  // A change that couldn't go into its file went into a note: show that note in the
  // sidebar, say where it is, and let the tab show what the file holds now.
  useEffect(
    () =>
      onDocEditKept((path, why) => {
        flash(
          why === 'gone'
            ? `${nameOf(path)} was moved or deleted, so your change is in a new “Recovered” note.`
            : `${nameOf(path)} was changed in another program, so your change is in a new “Recovered” note.`
        )
        void loadTree()
        setVersions((v) => ({ ...v, [path]: (v[path] ?? 0) + 1 }))
      }),
    [flash, loadTree]
  )

  /** Save what belongs to this folder before another opens; false (and said) when something couldn't be. */
  const saveBeforeSwitch = async (): Promise<boolean> => {
    // A recording, or a voice note waiting for its note, is saved into THIS
    // folder before another can open — the same save a quit does. Main switches
    // the moment a folder is picked, so a recording stopped by the switch went
    // into the NEW folder, into a note there with the same name (bug scan
    // 2026-11-19, item 1). If it still can't be saved, the switch waits.
    if (recordingsPending()) {
      await Promise.allSettled([flush(), flushRecordings().then(flush)])
      // (A line whose note has gone stays waiting — dropped at the switch, as at a quit.)
      const still = recorderStatus()
      if (still && still.phase !== 'ready') {
        flash('Couldn’t save the recording — save it before switching folder.')
        return false
      }
    }
    // A text or CSV file's change the same way: main switches the moment a folder
    // is picked, and it would be lost, or land on a same-named file in the new one.
    await flushDocEdits()
    if (docEditsOwed().length) {
      flash('Couldn’t save a change to a file. Close it in the other program before switching folder.')
      return false
    }
    return true
  }
  // Settings → More's two reloads ask the same first (vaultSwitch.ts) — and typing too, which a reload
  // would otherwise save after main has already moved to the test folder.
  setVaultSwitchGuard(async () => {
    if (!(await saveBeforeSwitch())) return false
    await flush()
    if (dirtyRef.current.size) {
      flash('Couldn’t save a note — fix that before switching folder.')
      return false
    }
    return true
  })

  const pick = async (): Promise<void> => {
    // Captured before the await: true only for the very first "Choose folder…"
    // pick, never for "Switch folder" in Settings, which only exists once a
    // vault is already open. That's what keeps the splash a startup moment
    // rather than something a mid-session vault switch retriggers.
    const firstRun = !vault
    if (!(await saveBeforeSwitch())) return
    const v = await window.api.pickVault()
    if (v) {
      forgetAllDocEdits()
      forgetWaitingRecordings()
      setVault(v)
      // A different vault means different files: drop every tab and its buffer.
      sessionReady.current = false
      applyLayout(EMPTY_LAYOUT, true)
      docsRef.current.clear()
      dirtyRef.current.clear()
      // Back, Forward and Reopen Closed Note name notes by vault-relative path too: kept, they opened
      // the new folder's same-named note (bug scan 2026-12-11, item 16).
      navRef.current = EMPTY_NAV
      navLast.current = null
      closedRef.current = []
      // A different vault's links are a different graph — keeping the old rows
      // would show backlinks from notes that aren't here.
      setLinkRows([])
      openTargetsRef.current.clear()
      // Search's copies are keyed by vault-RELATIVE path too: the other vault's
      // "Inbox.md" is another note. (Until an outside change stopped clearing
      // everything, the first one after a switch hid that this was never done.)
      contentCache.current.clear()
      spaceTabs.current.clear() // a different vault's spaces are different spaces
      spaceBeforeArchive.current = ''
      // Image AND video blobs are keyed by vault-RELATIVE path, so the same
      // "Import/photo.png" names a different file in a different vault — a kept
      // cache would show the previous vault's picture. Also frees the blobs.
      // One call for both: this used to clear only the images, so a switch
      // between two vaults sharing a relative path played the old vault's video.
      clearAssetCaches()
      // Three independent reads, run concurrently rather than summed — see the
      // identical pattern (and why) in the boot effect above.
      const [t, , s] = await Promise.all([
        loadTree().catch((err: unknown) => {
          // Onboarding has its own folder step, left as it was.
          if (!hasOnboardedRef.current) throw err
          return null
        }),
        loadWorkspace(),
        loadSettings(v)
      ])
      // A folder that can't be read: back to "Choose folder…", which says why — as at
      // launch. Nothing is synced or restored against a tree that never arrived (an
      // empty one would drop every space; see the boot above).
      if (!t) {
        setVault(null)
        setVaultUnreadable(true)
        return
      }
      setVaultUnreadable(false)
      // Via the ref, not the render closure: this line runs after an await, and
      // the last onboarding step's vault pick lands right beside the settings
      // write that flips the flag — reading a value captured before the await
      // could show or hide the splash on the losing side of that race.
      if (firstRun && s.playStartupAnimation && hasOnboardedRef.current) setSplashActive(true)
      // The watcher only reports CHANGES from here on (ignoreInitial: true), so
      // a vault's pre-existing top-level folders never self-announce as spaces
      // otherwise — nothing would reconcile them until some later fs event.
      await syncSpaces(t, s)
      // Each vault remembers its own tabs, so switching to one reopens what you
      // were doing there — the same restore as a cold start.
      restoreSession(t, s)
      // Nothing about the library changes on a switch — it is in the app, not in
      // either folder. This re-read only exists so a preset written while
      // another vault was open shows up in the list straight away.
      await loadPresets()
      await adoptOldArchiveRef.current()
    }
  }

  /** Runs once, ever, when onboarding finishes — called as Onboarding.tsx's
   *  `onFinished`, and awaited BEFORE it plays its own closing fade (see that
   *  file's `closing`/onDismissed split, added 2026-08-21). That ordering is
   *  why this does NOT flip `hasOnboarded` itself any more: the app shell
   *  underneath is already mounted the whole time onboarding is up, so doing
   *  all the real work here — while the overlay is still fully visible —
   *  means the shell has already updated (welcome note open, sidebar
   *  populated) by the time the fade reveals it. Flipping `hasOnboarded` here
   *  instead would unmount the overlay immediately, before that fade ever
   *  gets to play, and reveal a still-blank pane a beat before the note pops
   *  in. `onDismissed` (wired below, alongside `hasOnboardedRef`'s eager
   *  update) is what actually flips it, once the fade has finished.
   *
   *  Two jobs otherwise: seed the curated welcome notes into whatever space
   *  is active right now (the "main" space Spaces created — imports always
   *  land in their OWN space, so the two never clash), then decide which
   *  note the real workspace opens on.
   *
   *  `importNotePath` is set only when a real import ran during onboarding
   *  (Onboarding.tsx's ImportStep) — its "how this import is organised" note
   *  lives in the imported space, which by now is very likely no longer
   *  active (SpacesStep switches to the first space it creates). That one
   *  takes priority: switch back to it and open it, the same "a note takes
   *  you to its own space" rule `openLink` follows for any other cross-space
   *  note. Nothing imported (or Import was skipped) means importNotePath is
   *  null, and the welcome note just seeded is what opens instead — this
   *  used to be a plain empty landing, and before that, a "Three things worth
   *  knowing" screen (Walkthrough, cut 2026-08-20) whose links (Tutorials,
   *  Report a bug, Request a feature) now live in that note's own text. */
  const finishOnboarding = async (
    importNotePath: string | null,
    opts?: { established?: boolean; welcomeNotes?: boolean; writtenNotePath?: string | null }
  ): Promise<void> => {
    const homeSpaceFolder = settingsRef.current.activeSpaceFolder
    let welcomeNotePath: string | null = null
    // `established` means the Vault step recognised an existing setup and skipped
    // the rest of the flow — there is a real vault behind this overlay already,
    // with its own notes, so seeding the curated welcome notes on top would be
    // litter. `welcomeNotes: false` is the Write step's toggle turned off — the
    // same outcome by choice rather than by inference, and the note that flow
    // wrote is what opens instead of a blank pane (see the tail of this
    // function; `welcomeNotePath` is "what to land on", however it was chosen).
    if (!opts?.established && opts?.welcomeNotes === false) {
      welcomeNotePath = opts.writtenNotePath ?? null
    } else if (!opts?.established) {
      try {
        welcomeNotePath = await seedWelcomeNotes(homeSpaceFolder)
        // seedWelcomeNotes writes a sidebar order (demo folder first, then
        // "Start here") straight to workspace.json — pull it into state now so
        // the sidebar the hand-off reveals is already in that order, not the
        // alphabetical one it would show from an unreloaded workspace.
        await Promise.all([loadTree(), loadWorkspace()])
      } catch (e) {
        // A first-run nicety, not a load-bearing feature — a failure here must
        // not strand the user mid-onboarding with no way into their own app.
        flash(`Couldn't set up the welcome notes: ${(e as Error).message}`)
      }
    }
    await window.api.setOnboarded(true)
    await window.api.setOnboardingStep(null)
    if (importNotePath) {
      // enterSpace, not switchSpace: if the imported folder isn't a registered
      // space yet, switching to it would leave the note opening into a pane
      // with no layout behind it. Staying put and opening the note is the
      // honest fallback — same rule openLink follows.
      await enterSpace(spaceOf(importNotePath))
      await openNote(importNotePath)
    } else if (welcomeNotePath) {
      await openNote(welcomeNotePath)
    }
  }

  /** Onboarding's Fonts step, applied to EVERY space rather than just the
   *  active one. Picking a font before you've really met the idea of spaces is
   *  an answer to "how should this app look", not "how should this one folder
   *  look" — the whole-app scope Customisation offers later, reached from a
   *  screen that hasn't introduced the per-space one yet. One write across all
   *  of them, not a loop: each setSettings is a full read-modify-write of
   *  settings.json (same reasoning as the preset ALL_SPACES path above). */
  // The archive takes onboarding's picks too: they are the app's starting look,
  // and an archive that opened in the stock font and colour would read as broken.
  const pickOnboardingFont = (id: string): void => {
    const current = settingsRef.current
    void changeSettings({
      spaces: current.spaces.map((sp) => ({ ...sp, font: id })),
      archive: { ...current.archive, font: id }
    })
  }

  /** Same reasoning as pickOnboardingFont, for the accent swatch added to
   *  onboarding's Fonts step 2026-08-20 — applied to every space, not just
   *  the active one. */
  const pickOnboardingAccent = (id: string): void => {
    const current = settingsRef.current
    void changeSettings({
      spaces: current.spaces.map((sp) => ({ ...sp, accent: id })),
      archive: { ...current.archive, accent: id }
    })
  }

  /** The Fonts step's "Colour the text / Tint the whole page" — the Space's
   *  own `accentMode`, on every space for the same reason as the two above. */
  const pickOnboardingAccentMode = (mode: AccentMode): void => {
    const current = settingsRef.current
    void changeSettings({
      spaces: current.spaces.map((sp) => ({ ...sp, accentMode: mode })),
      archive: { ...current.archive, accentMode: mode }
    })
  }

  /** Every organise action goes through here — rename, move, delete, restore,
   *  recolour, and the rest. When one fails, say so on the notice strip like
   *  everything else in the app does.
   *
   *  It used to be `window.alert`, which meant a failed rename stopped the
   *  renderer behind an OS dialog reading *"Error invoking remote method
   *  'vault:renameEntry': Error: That name is too long…"* — main's own sentence
   *  is written for people, the framing in front of it is not (Reuben,
   *  2026-09-20, on the Windows verification pass). `cleanIpcError` takes the
   *  framing off; the strip is the same channel `Save failed:` already uses.
   *
   *  No `<what> — ` half: `run` wraps 19 different actions and is handed only a
   *  function, so it cannot know which one it is holding. Main's messages read
   *  as whole sentences, so the `<why>` stands alone — see `notifyError`, the
   *  editor's counterpart, which CAN name the attempt and therefore does. */
  const run = async (fn: () => Promise<void>): Promise<void> => {
    try {
      await fn()
    } catch (e) {
      // `cleanIpcError` answers '' when the message was nothing but framing.
      // Saying something vague still beats a strip with no words in it, which
      // reads as the action having quietly worked.
      showNotice({ text: cleanIpcError(e) || "That didn't work.", linger: true })
    }
  }

  // --- the tab island --------------------------------------------------------
  // The collapsible group at the left of the tab strip (`tabs/Island.tsx`), one
  // per space. Everything about WHAT is in it is derived here and written to
  // workspace.json; the component owns only the gestures.

  /** This space's island. Filtered against the live tree so a note deleted
   *  outside the app stops being a chip — its rank stays in workspace.json, so
   *  the file coming back restores its place (`island.ts`). */
  const islandPaths = useMemo(() => {
    const live = new Set(vaultNotes.filter((r) => r.kind === 'note').map((r) => r.path))
    return islandNotes(workspace.entries, space.folder, live)
  }, [workspace.entries, space.folder, vaultNotes])
  const islandName = space.islandName || ISLAND_NAME_DEFAULT

  /** Renumber the island to `next`. One `updateEntry` per note that actually
   *  moved — `rankWrites` keeps that to the few positions a gesture disturbed,
   *  and each reply is the whole workspace, so the LAST one is the truth. */
  const writeIsland = (next: string[]): void => {
    const writes = rankWrites(islandPaths, next)
    if (!writes.length) return
    void run(async () => {
      let ws: Workspace | null = null
      for (const w of writes) ws = await window.api.updateEntry(w.path, { island: w.island })
      if (ws) setWorkspace(ws)
    })
  }

  /** Only notes that live in THIS space can join its island. A note from
   *  anywhere else (a loose note at the vault root, a search hit from another
   *  space) would get a rank written and then never appear, because the island
   *  it belongs to is its own space's — a gesture that visibly does nothing
   *  (stress test T12). Refused out loud instead. */
  const addToIsland = (paths: string[], before: string | null, fromStrip = false): void => {
    const here = paths.filter((p) => belongsToSpace(p, space.folder))
    if (here.length < paths.length) flash(`Only notes in this space can go in ${islandName}`)
    if (!here.length) return
    writeIsland(withAdded(islandPaths, here, before))
    // A tab pulled off the strip MOVES into the island. For an ordinary tab the
    // strip already stops drawing it (`stripTabs`), but a column of a split
    // stays drawn — the group shows what is on screen — so the drop landed and
    // nothing visibly moved (Reuben, 2026-09-25: "you should be able to drag
    // the 3rd tab into the island"). Its column closes instead. Only for a tab
    // off the strip: adding a note on screen from the sidebar or the menu
    // leaves the split alone.
    // (A parked split's piece comes out of that split the same way.)
    if (fromStrip) {
      let l = layoutRef.current
      for (const p of here) l = takeOutOfSplit(l, p)
      applyLayout(l)
    }
  }

  const removeFromIsland = (path: string): void => writeIsland(withRemoved(islandPaths, path))

  /** Rename the island. Per space, like its emoji — see `Space.islandName`. */
  const renameIsland = (name: string): void =>
    void changeSettings(withSpacePatch(settingsRef.current, space.folder, { islandName: name }))

  /** A chip click. The note opens as an ORDINARY tab — the island is a shortcut
   *  to the tab strip, not a second kind of open note — and the island folds up
   *  behind you (Reuben's call). */
  const openFromIsland = (path: string): void => {
    setIslandOpen(false)
    void openNote(path)
  }

  /** Dropped on the TAB STRIP (a gap, or the middle of a tab): the note now
   *  lives in the strip, so it leaves the island rather than being in both.
   *  Dropping on a PANE only shows it and changes nothing about where it lives
   *  — reading an island note in a split does not evict it. */
  const leaveIsland = (path: string): void => {
    if (islandPaths.includes(path)) removeFromIsland(path)
  }

  /** What the tab strip is given: the open tabs MINUS the island's notes. A
   *  note in the island lives there, and drawing it a second time as a tab was
   *  the duplicate Reuben saw ("there is another copy that stays in the top
   *  bar", 2026-09-19). You can still be reading it — its chip is highlighted,
   *  and the folded bookmark lights up — it just has one home on the strip.
   *
   *  **Except inside a split.** A group pill is the screen's arrangement drawn
   *  left to right; hiding one of its columns would show a split that is not
   *  the one in front of you, and a split made entirely of island notes would
   *  vanish from the strip altogether (`stripGroups` places a group at its
   *  first member IN `tabs`). */
  const stripTabs = useMemo(() => {
    // Island switched off in this space: its notes are ordinary tabs again, or
    // one you were reading would have no home on the strip at all.
    if (!space.showIsland) return layout.tabs
    const kept = new Set(islandPaths)
    // Parked splits too: each is drawn as one joined tab, and a member missing
    // from `tabs` would draw it short.
    const grouped = new Set([
      ...(layout.panes.length > 1 ? layout.panes : []),
      ...(layout.parked ?? []).flatMap((g) => g.panes)
    ])
    return layout.tabs.filter((t) => !kept.has(t) || grouped.has(t))
  }, [layout.tabs, layout.panes, layout.parked, islandPaths, space.showIsland])

  // Taking the LAST note out folds the island (Reuben, 2026-09-19: "when there
  // is nothing in it don't keep it expanded"). On the change only, not while it
  // is empty: holding it shut would have made the bookmark unclickable on an
  // empty island, which is the opposite of what a click there should do
  // (2026-09-20). Opening an empty one by hand is now an ordinary open, and it
  // stays open until clicked again.
  const wasFilled = useRef(false)
  useEffect(() => {
    const filled = islandPaths.length > 0
    if (wasFilled.current && !filled) setIslandOpen(false)
    wasFilled.current = filled
  }, [islandPaths.length])

  // A note picked up in the SIDEBAR (a tree row or a search hit) or out of the
  // ISLAND becomes the same drag an open tab already is. That one line is what
  // lights up the tab strip's gaps, the middle of each tab (split with it), and
  // each pane's left / right / centre — all of which were built for tabs and
  // already open a note that is not open yet (`splitAt`, `showInPane` add it).
  // Before this they ignored a sidebar drag entirely (Reuben, 2026-09-19: drag
  // "a note from the sidebar into the commonly accessed area, the tab area, the
  // tab area to enable split view and onto the left and right hand side of the
  // screen").
  //
  // Listened for on the document because the three sources are three different
  // components and none of them should have to know App exists. `dragstart` is
  // the one moment the payload is readable before the drop (see
  // `tabs/island.ts`), and React's own handler has run by then, so the row's
  // setData is already done. One note only: a multi-select has no single
  // column to become — it can still be dropped into the island, which takes a
  // list.
  const draggingFromOutside = useRef(false)
  useEffect(() => {
    const start = (e: DragEvent): void => {
      const dt = e.dataTransfer
      if (!dt) return
      const raw = dt.getData(DRAG_NOTE) || dt.getData(DRAG_SEARCH) || dt.getData(DRAG_CHIP)
      if (!raw) return
      const notes = raw.split('\n').filter((p) => p.toLowerCase().endsWith('.md'))
      if (notes.length !== 1) return
      draggingFromOutside.current = true
      setDrag({ kind: 'tab', path: notes[0] })
    }
    const end = (): void => {
      if (!draggingFromOutside.current) return
      draggingFromOutside.current = false
      setDrag(null)
    }
    // A drag is over the moment something is dropped, and again the next time a
    // button goes down anywhere. `dragend` alone is not enough: it fires on the
    // element the drag STARTED from, and a sidebar row that the drop's own tree
    // reload has already re-rendered away is not there to receive it. `drag`
    // then stayed set for good — and NotePane's drop overlay is a full-pane,
    // invisible layer, so it went on swallowing every click: the cursor could
    // not be put back in the note and typing did nothing until the app was
    // reloaded (Reuben, 2026-09-19, dragging notes into a split).
    //
    // Unguarded by `draggingFromOutside` on purpose — a tab, a column and a
    // link chip each set `drag` through their own handlers, and the same lost
    // `dragend` strands any of them. A pointerdown cannot arrive mid-drag (a
    // native drag consumes the press), so it only ever means a new gesture is
    // starting; `setDrag(null)` when it is already null re-renders nothing.
    const over = (): void => {
      draggingFromOutside.current = false
      setDrag(null)
    }
    document.addEventListener('dragstart', start)
    document.addEventListener('dragend', end)
    document.addEventListener('drop', over)
    window.addEventListener('pointerdown', over, true)
    return () => {
      document.removeEventListener('dragstart', start)
      document.removeEventListener('dragend', end)
      document.removeEventListener('drop', over)
      window.removeEventListener('pointerdown', over, true)
    }
  }, [])

  // --- organise actions ------------------------------------------------------

  /** Move entries into `toDir`, optionally positioned around `anchor`. The files
   *  really move (renameEntry); the sibling order is then recorded in the
   *  sidecar, since the filesystem alone is only alphabetical.
   *
   *  A move that crosses from one space's subtree into a different one is
   *  blind from the destination's point of view — the user was looking at the
   *  space they dragged FROM, not the tree they dropped into (whether that's
   *  a space tab or a subfolder reached by hovering one open), so an `anchor`
   *  position, alphabetical order, or free-arrange mixing would bury it. Those
   *  land at the very front instead, stamped `movedAt` so the sidebar can hold
   *  them under a small "Moved" divider (`organise/model.ts`'s `splitMoved`)
   *  until the user files them properly. An ordinary same-space move — a
   *  reorder, or dragging one of those moved items into its final spot —
   *  clears the flag: that action IS "sorting it into what's next". */
  const move = (paths: string[], toDir: string, anchor: string | null, after: boolean, unpin = false): void =>
    void run(async () => {
      // The archive is a place of its own here: dragging something out of it
      // onto a space's tab is a crossing like any other.
      const places = [...settings.spaces, settings.archive]
      const toSpace = spaceFolderOf(toDir, places)
      // An edited text or CSV file's waiting change is saved where it is before it moves.
      await flushDocEdits()
      await flush() // typing waiting or on its way is written under the old name first, or a save still out recreates it there (bug scan 2026-12-11, item 4)

      const landed: string[] = []
      // What went into ANOTHER folder, and how each one was filed before — what the notice's
      // Undo puts back (Reuben, 2026-11-19). A reorder inside one folder isn't in it.
      const wsBefore = await window.api.getWorkspace()
      const shifted: { from: string; to: string }[] = []
      // Which of the landed entries genuinely arrived from ANOTHER space,
      // tracked per item rather than as one flag for the whole batch. A mixed
      // multi-select — one note already living in the destination folder,
      // dragged alongside one really coming from elsewhere — used to mark the
      // whole batch cross-space, so the resident note was stamped `movedAt` and
      // turned up under the sidebar's "Moved" divider without having moved
      // anywhere.
      const arrived: string[] = []
      // All or nothing when a name is already taken there. The loop below stops at
      // the first clash, so "Plan" moved, "Ideas" didn't, and the sidebar still
      // showed Plan in its old place — clicking it opened an empty note and typing
      // made a second copy (bug scan 2026-10-27). Checked against the folder as it
      // is on disk, before anything moves.
      {
        const now = await window.api.listTree()
        const inDest = (toDir === '' ? now : (findNode(now, toDir)?.children ?? [])).map((n) => n.path.toLowerCase())
        const moving = new Set(paths.map((p) => p.toLowerCase()))
        const clash = paths.find((from) => {
          const dest = joinPath(toDir, nameOf(from)).toLowerCase()
          return dest !== from.toLowerCase() && inDest.includes(dest) && !moving.has(dest)
        })
        if (clash) {
          throw new Error(`"${stripMd(nameOf(clash))}" is already in that folder, so nothing was moved.`)
        }
      }
      // Dragged out of the place you're looking at — onto another space's tab,
      // or out of the archive — its row shrinks away like Move to bin's
      // (Reuben, 2026-10-09: "when anything enters or leaves the sidebar do
      // that animation"). A move within the place is not a leaving.
      markDeleted(
        paths.filter(
          (p) =>
            !(toDir === p || toDir.startsWith(p + '/')) &&
            joinPath(toDir, nameOf(p)) !== p &&
            spaceFolderOf(p, places) !== toSpace
        )
      )
      // A drop inside this place: its old spot shrinks shut once it has moved
      // (TreeView), and it bounces in at the new one (marked created below).
      markDropped(paths.filter((p) => spaceFolderOf(p, places) === toSpace))
      for (const from of paths) {
        if (toDir === from || toDir.startsWith(from + '/')) continue // into self/descendant
        const crossed = spaceFolderOf(from, places) !== toSpace
        const dest = joinPath(toDir, nameOf(from))
        if (dest === from) {
          landed.push(from) // already in this folder — a pure reorder, never crossed
          continue
        }
        const actual = await window.api.renameEntry(from, dest)
        // ...and one arriving in the place you're looking at (a loose note
        // dragged into a folder of this space) grows in.
        if (crossed && toSpace === settingsRef.current.activeSpaceFolder) markCreated(actual)
        remapOpen(from, actual)
        await followMove(from, actual)
        await followRename(from, actual) // `[[Folder/Note]]` links follow it too
        landed.push(actual)
        shifted.push({ from, to: actual })
        if (crossed) arrived.push(actual)
      }
      // The blind-drop positioning below is still decided for the drag as a
      // whole: if any of it crossed a space boundary, the destination isn't the
      // list the user was looking at, and the group belongs together at the
      // front. Only the `movedAt` stamp is per item.
      const crossSpace = arrived.length > 0
      // Dragged into ANOTHER space, an open note belongs to that space now and its
      // tab leaves the strip of the space it left, as archiving and Put back already
      // do (Reuben, 2026-11-20: "close it like archiving a tab, since it's left that
      // space"). `closeTabsUnder` reaches every space's strip, the one stashed by the
      // drop's own switch to the new space included; the new space never had it
      // open. One that lands loose at the vault's top stays — it shows in every space.
      {
        const away = arrived.filter((p) => spaceOf(p) !== '')
        if (away.length) closeTabsUnder(away)
      }
      const fresh = await window.api.listTree()
      setTree(fresh)

      // Re-sequence the destination folder: take its children in display order,
      // pull out the ones that moved, and splice them back at the anchor — or,
      // for a cross-space arrival, at the very front, ignoring the anchor.
      const siblings =
        toDir === '' ? fresh : (findNode(fresh, toDir)?.children ?? [])
      const ws = await window.api.getWorkspace()
      // In the order the sidebar SHOWS it — the destination space's own "Mix notes
      // and folders freely". Always folders-first here pushed every folder above the
      // notes on each drop in a mixed list, so a note dragged to the top landed
      // under them (Reuben, 2026-11-18).
      const mixed = places.find((s) => s.folder === toSpace)?.freeArrange ?? false
      const ordered = sortSiblings(siblings, ws, mixed).map((n) => n.path)
      const moved = new Set(landed)
      const rest = ordered.filter((p) => !moved.has(p))
      let at = rest.length
      if (crossSpace) {
        at = 0
      } else if (anchor) {
        const i = rest.indexOf(anchor)
        if (i >= 0) at = after ? i + 1 : i
        // The line was on a row being dragged (let go over itself): it stays put,
        // instead of going to the bottom of the list.
        else if (moved.has(anchor)) at = ordered.slice(0, ordered.indexOf(anchor)).filter((p) => !moved.has(p)).length
      }
      const next = [...rest.slice(0, at), ...landed.filter((p) => ordered.includes(p)), ...rest.slice(at)]
      // New to this folder (dragged in from another): fitted into the other mode's memory too.
      const cameIn = shifted.filter((s) => parentOf(s.from) !== toDir).map((s) => s.to)
      let nextWs = await saveLevel(siblings, ws, mixed, next, cameIn)

      if (arrived.length) {
        nextWs = await window.api.updateEntries(arrived, { movedAt: Date.now() })
      }
      // Everything else in the batch is an ordinary move within this space,
      // which CLEARS a stale flag — that action IS the user filing it. Both
      // halves run for a mixed drag, which is the whole point of splitting them.
      // Merging an explicit `undefined` drops the field (see `setColor` below)
      // — the same way un-archiving clears `archivedAt`.
      const settled = landed.filter(
        (p) => !arrived.includes(p) && ws.entries[p]?.movedAt !== undefined
      )
      if (settled.length) nextWs = await window.api.updateEntries(settled, { movedAt: undefined })
      // Dragged out of the archive (onto a space's tab): it is no longer
      // archived, so it forgets where it was archived from.
      const left = landed.filter((p) => !inArchiveFolder(p) && ws.entries[p]?.archivedFrom !== undefined)
      if (left.length) nextWs = await window.api.updateEntries(left, { archivedFrom: undefined, archivedAt: undefined })
      // Dragged out of Pinned into the main list: it leaves Pinned and shows at
      // the line it was dropped on (Reuben, 2026-11-19) — it used to stay up in
      // Pinned, so the drop seemed to do nothing.
      const unpinned = unpin ? landed.filter((p) => nextWs.entries[p]?.pinned) : []
      if (unpinned.length) nextWs = await window.api.updateEntries(unpinned, { pinned: false })
      // Bounce in at the new spot — only what really moved (a drop back onto its
      // own spot stays still). Marked now, just before the render that puts it there.
      for (const p of landed) {
        if (arrived.includes(p)) continue // already marked, crossing in
        if (!paths.includes(p) || ordered.indexOf(p) !== next.indexOf(p) || unpinned.includes(p)) markCreated(p)
      }
      setWorkspace(nextWs)
      if (!shifted.length) return
      const one = shifted.length === 1 ? shifted[0] : null
      const where = toDir ? nameOf(toDir) : 'your vault'
      showNotice({
        text: one ? `Moved “${stripMd(nameOf(one.to))}” to ${where}.` : `Moved ${shifted.length} items to ${where}.`,
        action: { label: 'Undo', run: () => undoMove(shifted, wsBefore) }
      })
    })

  /** The Undo on "Moved … to …": each thing goes back into the folder it came from, and back
   *  where it sat there — its place in the list, pinned or not, "Moved" or not, as it was before
   *  the drag. Links follow it back the way they followed it there. */
  const undoMove = (shifted: { from: string; to: string }[], wsBefore: Workspace): void =>
    void run(async () => {
      const places = [...settingsRef.current.spaces, settingsRef.current.archive]
      const here = settingsRef.current.activeSpaceFolder
      // All or nothing, as the move was: if a name has been taken back there since, nothing moves.
      {
        const now = noteRefs(await window.api.listTree()).map((n) => n.path.toLowerCase())
        const going = new Set(shifted.map((m) => m.to.toLowerCase()))
        const taken = shifted.find((m) => now.includes(m.from.toLowerCase()) && !going.has(m.from.toLowerCase()))
        if (taken) throw new Error(`Something called “${stripMd(nameOf(taken.from))}” is back in that folder, so nothing was moved back.`)
      }
      await flush() // typing waiting or on its way is written under the old name first, or a save still out recreates it there (bug scan 2026-12-11, item 4)
      const back: { from: string; actual: string }[] = []
      // Leaving the place you're looking at shrinks away; arriving grows in — as the move did.
      markDeleted(shifted.filter((m) => spaceFolderOf(m.to, places) !== spaceFolderOf(m.from, places)).map((m) => m.to))
      for (const { from, to } of [...shifted].reverse()) {
        const actual = await window.api.renameEntry(to, from)
        remapOpen(to, actual)
        await followMove(to, actual)
        await followRename(to, actual)
        back.push({ from, actual })
      }
      let ws = await window.api.getWorkspace()
      for (const { from, actual } of back) {
        const was = wsBefore.entries[from]
        ws = await window.api.updateEntry(actual, {
          order: was?.order,
          sortedOrder: was?.sortedOrder, // its Mix-off place too (Reuben, 2026-12-18)
          pinned: was?.pinned,
          movedAt: was?.movedAt,
          archivedFrom: was?.archivedFrom,
          archivedAt: was?.archivedAt
        })
        if (spaceFolderOf(actual, places) === here || !spaceFolderOf(actual, places)) markCreated(actual)
      }
      setTree(await window.api.listTree())
      setWorkspace(ws)
    })

  /** Files dragged in from Finder or Explorer and let go on the sidebar list (TreeView): copied
   *  into `toDir` (Reuben, 2026-11-19). A Markdown file becomes a note there, at the line; a
   *  picture, video, recording or document is copied in beside the notes, as a paste would. The
   *  originals are left where they were. Pictures a Markdown file points at don't come with it —
   *  that is what Import is for. */
  const dropFiles = (files: File[], toDir: string, anchor: string | null, after: boolean, folders: string[] = []): void =>
    void run(async () => {
      const made: string[] = []
      // What came in, by the name it has now, for the notice.
      const names: string[] = []
      const left: string[] = []
      for (const file of files) {
        const name = file.name
        if (/\.(md|markdown)$/i.test(name)) {
          // One line ending and no byte-order mark, the way the app writes a note it made.
          const text = (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
          const path = await window.api.createNote(toDir, name.replace(/\.(md|markdown)$/i, ''))
          await window.api.writeNote(path, text)
          made.push(path)
          names.push(stripMd(nameOf(path)))
        } else if (kindForFilename(name) || isDocFilename(name)) {
          const path = await window.api.writeAsset(toDir, name, new Uint8Array(await file.arrayBuffer()))
          names.push(nameOf(path))
        } else left.push(name)
      }
      const fresh = await window.api.listTree()
      setTree(fresh)
      if (made.length) {
        // At the line, the way a dragged note lands (`move`).
        const places = [...settingsRef.current.spaces, settingsRef.current.archive]
        const mixed = places.find((sp) => sp.folder === spaceFolderOf(toDir, places))?.freeArrange ?? false
        const siblings = toDir === '' ? fresh : (findNode(fresh, toDir)?.children ?? [])
        const ws = await window.api.getWorkspace()
        const rest = sortSiblings(siblings, ws, mixed).map((n) => n.path).filter((p) => !made.includes(p))
        let at = rest.length
        if (anchor) {
          const i = rest.indexOf(anchor)
          if (i >= 0) at = after ? i + 1 : i
        }
        for (const p of made) markCreated(p)
        setWorkspace(await saveLevel(siblings, ws, mixed, [...rest.slice(0, at), ...made, ...rest.slice(at)], made))
        void rescanLinks(made)
      }
      const where = toDir ? nameOf(toDir) : 'your vault'
      const done =
        names.length === 0 ? '' : names.length === 1 ? `Copied “${names[0]}” into ${where}.` : `Copied ${names.length} files into ${where}.`
      const skipped = left.length
        ? left.length === 1
          ? `“${left[0]}” isn't a note, picture, video, recording or document, so it was left out.`
          : `${left.length} files aren't notes, pictures, videos, recordings or documents, so they were left out.`
        : ''
      const folder = folders.length
        ? `${folders.length === 1 ? `“${folders[0]}” is a folder` : `${folders.length} of those are folders`} — File → Import notes… brings in a whole folder.`
        : ''
      const text = [done, skipped, folder].filter(Boolean).join(' ')
      if (text) showNotice({ text, linger: !!(skipped || folder) })
    })

  const togglePin = (paths: string[], pinned: boolean): void =>
    void run(async () =>
      setWorkspace(
        await window.api.updateEntries(paths, {
          pinned,
          // Same reasoning as `setArchived` just below: pinning a just-arrived
          // item is a decision about it, so it doesn't resurface under
          // "Moved" with a stale timestamp if it's later unpinned.
          ...(pinned ? { movedAt: undefined } : {}),
          // Unpinned, it forgets its place in Pinned: pinned again, it joins at the bottom.
          ...(pinned ? {} : { pinOrder: undefined, sortedPinOrder: undefined })
        })
      )
    )

  /** Pinned dragged into a new order (Reuben, 2026-12-15). `order` is the whole section top
   *  to bottom; each entry gets its place, and anything carried in from the notes list is
   *  pinned there. One write per entry that changed, like the island's `writeIsland`. */
  const pinInOrder = (order: string[], mixedShown?: string[]): void =>
    void run(async () => {
      let ws: Workspace | null = null
      if (!space.freeArrange) {
        // Mix off: the order is kept as the Mix-off memory, and the mixed one (`pinOrder`)
        // stays for when Mix is turned back on (Reuben, 2026-12-18). Anything newly pinned
        // here is fitted into the mixed one just after the pin above it. The mixed order is the
        // one Mix on SHOWS (TreeView hands it over): sorting by `pinOrder` alone kept the Mix-off
        // order for pins never dragged, which have none (Windows pass 2026-12-18).
        const mixedNow = mixedShown
          ? mixedShown.filter((p) => workspace.entries[p]?.pinned)
          : order
              .filter((p) => workspace.entries[p]?.pinned)
              .sort((a, b) => (workspace.entries[a]?.pinOrder ?? Infinity) - (workspace.entries[b]?.pinOrder ?? Infinity))
        const mixedNext = [...mixedNow]
        for (const [i, p] of order.entries()) {
          if (workspace.entries[p]?.pinned) continue
          const above = order.slice(0, i).reverse().find((q) => mixedNext.includes(q))
          mixedNext.splice(above === undefined ? 0 : mixedNext.indexOf(above) + 1, 0, p)
        }
        for (const [i, p] of order.entries()) {
          const meta = workspace.entries[p]
          const pinOrder = mixedNext.indexOf(p)
          if (meta?.pinned && meta.sortedPinOrder === i && meta.pinOrder === pinOrder) continue
          ws = await window.api.updateEntry(p, {
            pinned: true,
            sortedPinOrder: i,
            pinOrder,
            ...(meta?.pinned ? {} : { movedAt: undefined })
          })
        }
        if (ws) setWorkspace(ws)
        return
      }
      for (const [i, p] of order.entries()) {
        const meta = workspace.entries[p]
        if (meta?.pinned && meta.pinOrder === i) continue
        ws = await window.api.updateEntry(p, { pinned: true, pinOrder: i, ...(meta?.pinned ? {} : { movedAt: undefined }) })
      }
      if (ws) setWorkspace(ws)
    })

  // --- the archive -----------------------------------------------------------
  // Since 2026-10-08 the archive is a real folder (`settings.archive.folder`,
  // "Archive"), and archiving MOVES a note or folder into it — before, it was a
  // flag and the file never moved. Where it came from is remembered on the
  // entry (`EntryMeta.archivedFrom`) so Put back can take it home.

  const inArchiveFolder = (p: string): boolean => {
    const arch = settingsRef.current.archive.folder
    return p === arch || p.startsWith(arch + '/')
  }

  /** "Revision › Physics" for "Revision/Physics"; the vault itself for ''. */
  const placeName = (dir: string): string => (dir ? dir.split('/').join(' › ') : 'your vault')

  /** Close the tabs of entries that have just left the place you're looking at
   *  — here and in every other space's stashed tabs. A note put away in the
   *  archive is not left open in the space it left (the same rule switching
   *  space follows: the strip only shows notes the sidebar beside it can). Any
   *  unsaved typing is written first, under the new path — `remapOpen` moved
   *  the buffer, and `applyLayout` writes whatever leaves the strip. */
  const closeTabsUnder = (roots: string[]): void => {
    applyLayout(closeUnder(layoutRef.current, roots))
    for (const [folder, stashed] of spaceTabs.current) spaceTabs.current.set(folder, closeUnder(stashed, roots))
  }

  /** Where Put back takes an entry: the folder it was archived from, when that
   *  is known, isn't itself in the archive now, and its space still exists
   *  (a missing folder INSIDE the space is made again, as the bin does). Anything
   *  else — no record, an entry that only came along inside an archived folder,
   *  a space that has gone — lands at the top of the space you came into the
   *  archive from, and the message says where. Recreating a gone space would
   *  quietly make a new space, so it is never done. */
  const putBackDir = (path: string, entries: Workspace['entries']): { dir: string; known: boolean } => {
    const s = settingsRef.current
    const from = entries[path]?.archivedFrom
    if (from && !inArchiveFolder(from)) {
      const dir = parentOf(from)
      if (dir === '') return { dir, known: true } // a loose note goes back to the vault's top
      const top = dir.split('/')[0]
      if (s.spaces.some((sp) => sp.folder === top)) return { dir, known: true }
    }
    const before = spaceBeforeArchive.current
    const fallback = !!before && s.spaces.some((sp) => sp.folder === before)
      ? before
      : (s.spaces.find((sp) => sp.folder)?.folder ?? '')
    return { dir: fallback, known: false }
  }

  /** Put entries in the archive. Each MOVES into the archive's folder (made if
   *  it isn't there yet), keeping its name — " (2)" if the archive already has
   *  one — and remembers where it came from. Newest go to the top of the
   *  archive's own order. A folder carries everything inside it. */
  const archiveEntries = (paths: string[], quiet = false, reopen = false): Promise<string[]> =>
    new Promise((done) => {
      const landed: { from: string; to: string }[] = []
      void run(async () => {
        await flushDocEdits()
        await flush() // typing waiting or on its way is written under the old name first, or a save still out recreates it there (bug scan 2026-12-11, item 4)
        const arch = settingsRef.current.archive.folder
        // Already in the archive, or inside something else being archived: skip.
        const tops = paths.filter(
          (p) => p && !inArchiveFolder(p) && !paths.some((q) => q !== p && p.startsWith(q + '/'))
        )
        if (!tops.length) return
        // Their rows shrink out of the sidebar like Move to bin's (Reuben,
        // 2026-10-09: "when anything enters or leaves the sidebar do that
        // animation"). Not the quiet move-in of old flags: those rows were
        // never showing.
        if (!quiet) markDeleted(tops)
        const before = await window.api.getWorkspace()
        for (const from of tops) {
          const to = await window.api.moveEntryInto(from, arch)
          remapOpen(from, to)
          await followMove(from, to)
          rescanMoved(from, to)
          landed.push({ from, to })
        }
        closeTabsUnder(landed.map((l) => l.to))
        const now = Date.now()
        let ws = await window.api.getWorkspace()
        for (const { from, to } of landed) {
          ws = await window.api.updateEntry(to, {
            // An entry archived by an older build keeps the date it went in.
            archivedAt: quiet ? (before.entries[from]?.archivedAt ?? now) : now,
            archivedFrom: from,
            archived: undefined,
            // Archiving is itself a decision about a just-arrived item — the
            // same "sorted into what's next" signal an ordinary move clears
            // (see `move`'s comment) — so it doesn't come back under "Moved".
            movedAt: undefined
          })
        }
        // Newest first in the archive's own order ("Your order"), the rest as
        // they were.
        const fresh = await window.api.listTree()
        const kids = findNode(fresh, arch)?.children ?? []
        const arrived = new Set(landed.map((l) => l.to))
        const rest = sortSiblings(kids, ws, true)
          .map((n) => n.path)
          .filter((p) => !arrived.has(p))
        ws = await window.api.reorderEntries([...landed.map((l) => l.to).reverse(), ...rest])
        setWorkspace(ws)
        setTree(fresh)
        if (quiet) return
        const one = landed.length === 1 ? landed[0] : null
        showNotice({
          text: one ? `Archived “${stripMd(nameOf(one.to))}”.` : `Archived ${landed.length} items.`,
          // Undo puts each one back in its old place in its folder's list, too.
          action: {
            label: 'Undo',
            run: () =>
              void putBack(
                landed.map((l) => l.to),
                undefined,
                new Map(landed.map((l) => [l.to, before.entries[l.from]?.order])),
                reopen ? reopenHere : undefined
              )
          }
        })
      }).finally(() => done(landed.map((l) => l.to)))
    })

  /** Undo after archiving the note you were in: it comes back to the sidebar
   *  AND to the screen, where you were reading it — unless it went back to
   *  another space than the one you're in now. */
  const reopenHere = (paths: string[]): void => {
    const here = settingsRef.current.activeSpaceFolder
    for (const p of paths) {
      if (spaceOf(p) !== '' && spaceOf(p) !== here) continue
      applyLayout(showTab(layoutRef.current, p))
      if (!docsRef.current.has(p)) void loadDoc(p)
    }
  }

  /** Archive the note you're in — its tab's right-click menu, or Cmd/Ctrl+Shift+A
   *  (File → Move to Archive). The sidebar's Move to archive, from where you are
   *  reading (Reuben, 2026-10-26). */
  /** Save as… / Print… for a note (print/SaveAs.tsx). The format and look last
   *  chosen open next time, for as long as the app is open. */
  const [saveAs, setSaveAs] = useState<{ path: string; mode: SaveAsMode; plan?: FolderPlan } | null>(null)
  const saveChoice = useRef<{ format: 'pdf' | 'html' | 'docx'; look: PrintMode; paper: PaperChoice }>({
    format: 'pdf',
    look: 'plain',
    // A4 or Letter starts as the computer's region; the ticks start off, so a page
    // nobody changed saves as it always has.
    paper: { letter: usesLetter(), numbers: false, header: false }
  })
  const openSaveAs = (p: string | null, mode: SaveAsMode): void => {
    if (!p || !/\.md$/i.test(p)) {
      flash('Open a note first.')
      return
    }
    setSaveAs({ path: p, mode })
  }
  // The open copy first: a note typed into a moment ago is not on disk yet.
  const saveAsPath = saveAs?.path ?? null
  const readSaveAsText = useCallback(
    async (): Promise<string> => (saveAsPath ? (docsRef.current.get(saveAsPath) ?? (await window.api.readNote(saveAsPath))) : ''),
    [saveAsPath]
  )
  /** A whole folder, from its sidebar right-click: every note in it as one page, in the
   *  order the sidebar shows them (print/folder.ts). Folders inside it come too. */
  const openSaveAsFolder = (node: TreeNode, mode: SaveAsMode): void => {
    // From the whole tree: the row's own copy has its pinned notes lifted out into Pinned.
    const plan = folderPlan(findNode(tree, node.path) ?? node, workspace, space.freeArrange, true)
    if (!plan.notes.length) {
      flash(mode === 'print' ? 'There are no notes in this folder to print.' : 'There are no notes in this folder to save.')
      return
    }
    setSaveAs({ path: node.path, mode, plan })
  }
  const saveAsPlan = saveAs?.plan
  const prepareSaveAsFolder = useMemo(
    () =>
      saveAsPath && saveAsPlan
        ? () =>
            prepareFolder(
              saveAsPath,
              saveAsPlan,
              async (p) => docsRef.current.get(p) ?? (await window.api.readNote(p)),
              vaultNotesKept.current
            )
        : undefined,
    [saveAsPath, saveAsPlan]
  )

  const archiveOpenNote = (p: string | null): void => {
    if (!p || isChartTab(p)) return
    if (inArchiveFolder(p)) {
      flash('That note is already in the archive.')
      return
    }
    void archiveEntries([p], false, true)
  }

  /** "Want to archive?" — the pop-up under an old note's "?" (its six-dot
   *  handle; organise/model.ts `asksToArchive`). Reuben, 2026-10-26: say how long
   *  it has gone unedited, then "Yes" or "Never ask me this again". The second
   *  is for THIS note, kept on its entry, with Undo in case it was a slip. */
  const askArchive = (path: string, x: number, y: number): void => {
    const s = settingsRef.current
    const node = findNode(tree, path)
    const when = formatDate(node?.updatedAt, s.dateFormat === 'relative' ? 'full' : s.dateFormat, s.timezone)
    const name = `“${stripMd(nameOf(path))}”`
    setMenu({
      x,
      y,
      heading: 'Want to archive?',
      note: when
        ? `You haven’t edited ${name} since ${when} — over ${ARCHIVE_ASK_MONTHS} months.`
        : `You haven’t edited ${name} in over ${ARCHIVE_ASK_MONTHS} months.`,
      items: [
        { label: 'Yes', onClick: () => void archiveEntries([path]) },
        {
          label: 'Never ask me this again',
          onClick: () =>
            void run(async () => {
              setWorkspace(await window.api.updateEntry(path, { keepOutOfArchive: true }))
              showNotice({
                text: `${name} won’t ask again.`,
                action: {
                  label: 'Undo',
                  run: () =>
                    void run(async () => {
                      setWorkspace(await window.api.updateEntry(path, { keepOutOfArchive: undefined }))
                    })
                }
              })
            })
        }
      ]
    })
  }

  /** "Archive this space" — the space switcher's right-click (Reuben,
   *  2026-10-26). The space's folder goes into the archive whole, like any
   *  folder; first it stops being a space, its look kept for Put back
   *  (`withSpaceArchived`), and if you're in it you move to its neighbour the
   *  way deleting a space moves you. Your only space can't go: a vault always
   *  has one (AppSettings). */
  archiveSpaceRef.current = async (folder: string): Promise<void> => {
    const s = settingsRef.current
    const idx = s.spaces.findIndex((x) => x.folder === folder)
    if (!folder || idx === -1) return
    if (s.spaces.filter((x) => x.folder).length < 2) {
      flash("Your only space can't go into the archive.")
      return
    }
    if (s.activeSpaceFolder === folder) await switchSpace((s.spaces[idx - 1] ?? s.spaces[idx + 1]).folder)
    const asked = `${s.archive.folder}/${folder}`
    const before = await window.api.getSettings() // as saved, after the switch
    const cur = await changeSettings(withSpaceArchived(before, folder, asked))
    const [to] = await archiveEntries([folder])
    if (!to) {
      // It didn't move (the message says why), so it is still a space.
      await changeSettings({ spaces: before.spaces, archivedSpaces: before.archivedSpaces })
      return
    }
    if (to !== asked) await changeSettings(withArchivedSpaceMoved(cur, asked, to))
  }

  /** Take entries back out of the archive, each to where it came from (see
   *  `putBackDir`). The message says where they went and offers to go there.
   *
   *  `into` is a space picked from Put back's menu (`putBackMenu`) instead:
   *  everything goes to the top of that space, at the BOTTOM of its list, to be
   *  filed from there (Reuben, 2026-10-09: "put it back into any space, don't
   *  worry about categorising subfolders and that, they can do that themselves
   *  when they see it at the bottom of the sidebar in that space"). */
  const putBack = (
    paths: string[],
    into?: string,
    wasOrder?: Map<string, number | undefined>,
    onLanded?: (landed: string[]) => void
  ): Promise<void> =>
    run(async () => {
      await flush() // typing waiting or on its way is written under the old name first, or a save still out recreates it there (bug scan 2026-12-11, item 4)
      const ws = await window.api.getWorkspace()
      const homeOf = (p: string): { dir: string; known: boolean } =>
        into !== undefined ? { dir: into, known: true } : putBackDir(p, ws.entries)
      // A folder landing at the very top of the vault IS a space — an archived
      // space going back as its own (Reuben, 2026-10-26). Over the cap there is
      // no room for it, so it stays in the archive and the message says why.
      const asSpace = (p: string): boolean => homeOf(p).dir === '' && findNode(treeRef.current, p)?.type === 'dir'
      let room = SPACE_CAP - settingsRef.current.spaces.filter((x) => x.folder).length
      let full = 0
      const tops = paths.filter((p) => {
        if (!inArchiveFolder(p) || p === settingsRef.current.archive.folder) return false
        if (paths.some((q) => q !== p && p.startsWith(q + '/'))) return false
        if (!asSpace(p)) return true
        if (room > 0) {
          room--
          return true
        }
        full++
        return false
      })
      if (full && !tops.length) {
        showNotice({ text: `You have ${SPACE_CAP} spaces, the most there can be. Delete or archive one first.`, linger: true })
        return
      }
      if (!tops.length) return
      // Their rows shrink out of the list they leave and grow into the one they
      // land in, like Move to bin and New note (Reuben, 2026-10-09: "when
      // anything enters or leaves the sidebar do that animation").
      markDeleted(tops)
      const landed: string[] = []
      const order: Array<[string, number]> = []
      let guessed = 0
      let spacesBack = 0
      let cur = settingsRef.current
      for (const p of tops) {
        const home = homeOf(p)
        const space = asSpace(p)
        const to = await window.api.moveEntryInto(p, home.dir)
        // Its look comes back with it; and a space put INTO another space is a
        // folder now, so its kept look is let go.
        if (space || cur.archivedSpaces.some((r) => r.path === p)) {
          cur = await changeSettings(withSpaceBack(cur, p, to))
          if (space) spacesBack++
        }
        markCreated(to)
        remapOpen(p, to)
        await followMove(p, to)
        rescanMoved(p, to)
        landed.push(to)
        const was = wasOrder?.get(p)
        if (was !== undefined) order.push([to, was])
        if (!home.known) guessed++
      }
      // Seen from the archive, they have left; seen from a space (Undo, straight
      // after archiving), their tabs were already closed on the way in.
      if (isInArchive(settingsRef.current)) closeTabsUnder(landed)
      else {
        // Put back from the line over an archived note open in a space: if it
        // landed in ANOTHER space it belongs to that one now, and leaves this
        // strip like any note that moves away. A loose note stays — it shows
        // in every space.
        const here = settingsRef.current.activeSpaceFolder
        const away = landed.filter((p) => spaceOf(p) !== '' && spaceOf(p) !== here)
        if (away.length) closeTabsUnder(away)
      }
      // Its place in the archive's list means nothing where it lands: it goes
      // back to the place it had (Undo knows it), or else takes its place by
      // name, after anything arranged by hand. Without this, the archive's
      // "newest first" number put it at the top of its old folder.
      let next = await window.api.updateEntries(landed, {
        archivedFrom: undefined,
        archivedAt: undefined,
        archived: undefined,
        order: undefined
      })
      for (const [to, n] of order) next = await window.api.updateEntry(to, { order: n })
      const fresh = await loadTree()
      if (into !== undefined) {
        const kids = into === '' ? fresh : (findNode(fresh, into)?.children ?? [])
        const arrived = new Set(landed)
        // As the sidebar shows it (see `move`): folders-first here re-sorted a mixed list.
        const mixed =
          settingsRef.current.spaces.find((s) => s.folder === spaceFolderOf(into, settingsRef.current.spaces))
            ?.freeArrange ?? false
        const rest = sortSiblings(kids, next, mixed)
          .map((n) => n.path)
          .filter((p) => !arrived.has(p))
        next = await saveLevel(kids, next, mixed, [...rest, ...landed], landed)
      }
      setWorkspace(next)
      const dirs = [...new Set(landed.map(parentOf))]
      const where = dirs.length === 1 ? placeName(dirs[0]) : 'where they came from'
      const what = landed.length === 1 ? `“${stripMd(nameOf(landed[0]))}”` : `${landed.length} items`
      const stayed = full ? ` ${full} more stayed in the archive: you have ${SPACE_CAP} spaces, the most there can be.` : ''
      // A whole space back as its own: "Show" goes to it.
      const oneSpace = landed.length === 1 && spacesBack === 1 ? landed[0] : null
      showNotice({
        text: oneSpace
          ? `Put back ${what} as a space.${stayed}`
          : guessed && landed.length === 1
            ? `Put ${what} in ${where} — where it came from isn't known.`
            : `Put back ${what} in ${where}.${stayed}`,
        // Only when it can say which folder: "Show" for two places would have
        // to pick one, and the vault's own top has no folder to open.
        action: oneSpace
          ? { label: 'Show', run: () => void switchSpace(oneSpace) }
          : dirs.length === 1 && dirs[0]
            ? { label: 'Show', run: () => void reveal(dirs[0]) }
            : undefined,
        linger: !!full
      })
      onLanded?.(landed)
    })

  /** Put back's own menu, opened where it was asked for (the row's Put back
   *  button, or Put back… on the right-click menu): back where it came from,
   *  or the top of any space (Reuben, 2026-10-09: "make sure it has a selector
   *  so you can put it back into any space"). Undo after archiving doesn't ask
   *  — it goes straight back. */
  const putBackMenu = (paths: string[], x: number, y: number): void => {
    const s = settingsRef.current
    const tops = paths.filter((p) => inArchiveFolder(p) && p !== s.archive.folder)
    if (!tops.length) return
    const homes = tops.map((p) => putBackDir(p, workspace.entries))
    const known = homes.every((h) => h.known)
    const dirs = [...new Set(homes.map((h) => h.dir))]
    const one = known && dirs.length === 1 ? dirs[0] : null
    const cameFrom = tops.length === 1 ? 'where it came from' : 'where they came from'
    const items: MenuItem[] = []
    // A folder inside a space (or the vault's own top, for a loose note) gets
    // its own line. A space's top is already in the list below, so it is
    // marked there instead of appearing twice.
    // A whole space that was archived (its folder came from the very top of the
    // vault) goes back as a space again (Reuben, 2026-10-26).
    const wholeSpaces = one === '' && tops.every((p) => findNode(tree, p)?.type === 'dir')
    if (known && !(one !== null && s.spaces.some((sp) => sp.folder === one))) {
      items.push(
        wholeSpaces
          ? {
              label: tops.length === 1 ? 'As its own space' : 'As their own spaces',
              hint: cameFrom,
              onClick: () => void putBack(tops)
            }
          : one !== null
            ? { label: placeName(one), hint: cameFrom, onClick: () => void putBack(tops) }
            : { label: 'Each where it came from', onClick: () => void putBack(tops) }
      )
    }
    for (const sp of s.spaces) {
      const name = sp.folder || 'Your vault'
      items.push({
        label: sp.emoji ? `${shownEmoji(sp.emoji, s.emojiStyle)} ${name}` : name,
        hint: sp.folder === one ? cameFrom : undefined,
        onClick: () => void putBack(tops, sp.folder)
      })
    }
    setMenu({ x, y, items, heading: tops.length === 1 ? 'Put back in' : `Put back ${tops.length} items in` })
  }

  /** MIGRATION (2026-10-08). The archive used to be a flag on an entry that
   *  stayed where it was. Anything still flagged — archived before this build,
   *  or by an older build on another computer sharing the vault — is moved into
   *  the archive folder, quietly, keeping the date it was archived. Every flag
   *  is then cleared, including on anything that couldn't be moved: a flag
   *  HIDES its entry, and an entry that isn't in the archive must not stay
   *  hidden. Runs once a vault has opened (boot and Switch folder). */
  adoptOldArchiveRef.current = async () => {
    if (adoptingRef.current) return
    adoptingRef.current = true
    try {
      const flagged = archivedRoots(await window.api.getWorkspace())
      if (!flagged.length) return
      const t = await window.api.listTree()
      const moved = await archiveEntries(
        flagged.filter((p) => !!findNode(t, p)),
        true
      )
      const left = Object.entries((await window.api.getWorkspace()).entries)
        .filter(([, m]) => m.archived)
        .map(([p]) => p)
      if (left.length) setWorkspace(await window.api.updateEntries(left, { archived: undefined }))
      if (moved.length) {
        flash(`Moved ${moved.length} archived ${moved.length === 1 ? 'item' : 'items'} into the Archive folder.`)
      }
    } catch {
      // Nothing here may stop a vault opening; the flags stay and it tries again
      // next time.
    } finally {
      adoptingRef.current = false
    }
  }

  /** Go into the archive. Its folder is made first if this vault has none yet,
   *  so a note or folder made in there has somewhere to go. */
  const openArchive = (): Promise<void> =>
    run(async () => {
      // One trip at a time: a second click while the first is still on its way
      // would file the archive's tabs under the space being left.
      if (archiveTrip.current) return
      archiveTrip.current = true
      try {
        await goIntoArchive()
      } finally {
        archiveTrip.current = false
      }
    })
  const goIntoArchive = async (): Promise<void> => {
    const t = await window.api.listTree()
    const has = t.some((n) => n.type === 'dir' && isArchiveName(n.name))
    if (!has) await window.api.createFolder('', settingsRef.current.archive.folder)
    // Reconcile against what is really there — it may be spelt "archive".
    if (!has || !t.some((n) => n.type === 'dir' && n.path === settingsRef.current.archive.folder)) {
      await syncSpaces(await loadTree(), settingsRef.current)
    }
    await switchSpace(settingsRef.current.archive.folder)
  }

  openArchiveRef.current = openArchive

  /** Back to the space you went into the archive from (or the first space). */
  const leaveArchive = (): Promise<void> =>
    run(async () => {
      if (archiveTrip.current) return
      archiveTrip.current = true
      try {
        const s = settingsRef.current
        const back = spaceBeforeArchive.current
        const to = back && s.spaces.some((sp) => sp.folder === back) ? back : (s.spaces[0]?.folder ?? '')
        await switchSpace(to)
      } finally {
        archiveTrip.current = false
      }
    })

  const trash = (paths: string[]): void =>
    void run(async () => {
      if (!paths.length) return
      await flushDocEdits()
      await flush() // typing waiting or on its way is written under the old name first, or a save still out recreates it there (bug scan 2026-12-11, item 4)
      markDeleted(paths)
      setWorkspace(await window.api.trashEntries(paths))
      const t = await loadTree()
      // Only what really left. A move the computer refused (a file another
      // program or a sync app has open — mostly Windows) used to close its tab
      // and drop its unsaved typing anyway, with no message, while the note
      // stayed in the sidebar (bug scan 2026-10-27).
      const still = new Set([...flattenNotes(t).map((n) => n.path), ...flattenDocs(t).map((n) => n.path), ...folderPaths(t)])
      const stayed = paths.filter((p) => still.has(p))
      forgetIfInside(paths.filter((p) => !still.has(p)))
      if (stayed.length) {
        showNotice({
          text:
            stayed.length === 1
              ? `Couldn't move "${stripMd(nameOf(stayed[0]))}" to the bin — something else has it open. Try again in a moment.`
              : `Couldn't move ${stayed.length} of them to the bin — something else has them open. Try again in a moment.`,
          linger: true
        })
      }
    })

  /** Put a restored photo's markdown back into the note it came out of.
   *
   *  Reports which of three things happened, because the notice has to say it.
   *  Someone who restores a picture and then can't find it in the note is worse
   *  off than someone who is told where it went — and the note is allowed to
   *  have changed completely in the seven days this can sit in recovery.
   *
   *  Aims at the exact line and column it was cut from, and re-inserts the exact
   *  text, so a photo that sat mid-sentence goes back mid-sentence. If the note
   *  has shrunk past that point the text goes on the end instead, which is the
   *  one place it is certain not to land inside something else. */
  const putMediaBack = async (
    m: MediaOrigin,
    /** where the file REALLY came back to — see RestoreResult.landed */
    landed: string
  ): Promise<MediaLanding | 'missing'> => {
    // Unsaved keystrokes have to reach disk first: this reads the note and
    // writes it back, so anything still sitting in the buffer would be erased.
    await flush()
    let doc: string
    try {
      doc = await window.api.readNote(m.note)
    } catch {
      return 'missing'
    }
    const { doc: next, how } = spliceMediaBack(doc, { ...m, text: retarget(m, landed) })
    await window.api.writeNote(m.note, next)
    // Re-seed whichever pane is showing it; a no-op when it isn't open.
    await loadDoc(m.note)
    return how
  }

  /** Point a restored embed at the file that now exists.
   *
   *  `from` is a promise restore can't always keep: if something has taken that
   *  name since, main suffixes rather than overwrites. Putting the original text
   *  back then gives the note a picture pointing at a file that isn't there —
   *  the failure looks like "restore is broken" and says nothing. Same encoding
   *  as attachInput writes, from the same function, so the two can't disagree. */
  const retarget = (m: MediaOrigin, landed: string): string => {
    const promised = m.text
    const dir = m.note.includes('/') ? m.note.slice(0, m.note.lastIndexOf('/')) : ''
    const rel = dir && landed.startsWith(dir + '/') ? landed.slice(dir.length + 1) : landed
    const target = encodeTarget(rel)
    return promised
      .replace(/(!\[[^\]\n]*\]\()(?:[^()\n]|\([^()\n]*\))*(\))/, (_w, a: string, z: string) => a + target + z)
      .replace(/(\bsrc=)(?:"[^"]*"|'[^']*')/i, (_w, a: string) => `${a}"${target}"`)
  }

  /** Go and look at something that has just come back. A note opens; a folder is
   *  revealed in the sidebar; a photo opens the NOTE it went back into, which is
   *  the only place looking at it means anything. */
  const navigateToRestored = (item: TrashItem | RecoveryItem): void => {
    if (item.media) void openLink(item.media.note, 'replace')
    else if (item.type === 'dir') void reveal(item.from)
    else if (item.from.toLowerCase().endsWith('.md')) void openLink(item.from, 'replace')
    else void reveal(item.from.includes('/') ? item.from.slice(0, item.from.lastIndexOf('/')) : '')
  }

  /** Shared by the bin's Restore and Settings → Recovery's, because "where did
   *  that go?" is the same question at both stages. The items are read BEFORE
   *  the restore, since the call is what removes them from the list. */
  const afterRestore = async (
    items: (TrashItem | RecoveryItem)[],
    landed: Record<string, string>
  ): Promise<void> => {
    // Newest deletion first — see `mediaRestoreOrder`. Restoring two photos that
    // were cut from the same part of a note in the other order puts the first
    // one on the end, because its anchors describe a note that still contained
    // the second.
    const back = mediaRestoreOrder(items.filter(Boolean))
    if (!back.length) return
    // Every photo goes back into its note, but the strip describes — and
    // navigates to — ONE of them. The same one, deliberately: a bulk restore
    // that reads out the last item and then jumps to the first is a small lie
    // that costs someone a hunt through the wrong note.
    let said: { text: string; item: TrashItem | RecoveryItem } | null = null
    for (const item of back) {
      if (!item.media) continue
      const how = await putMediaBack(item.media, landed[item.id] ?? item.from)
      if (said) continue
      const title = titleOf(item.media.note)
      said = {
        item,
        // Each of these is a claim about where a picture now is, and someone
        // reads it INSTEAD of going to look. "Where it was" used to be printed
        // for every landing including a stale-coordinate guess, which is how a
        // photo ended up above the note's heading under a notice saying it
        // hadn't moved. Only `anchored` earns that sentence now.
        text:
          how === 'missing'
            ? `${title} no longer exists, so only the file came back`
            : how === 'appended'
              ? `Added to the end of ${title} — the note changed too much to place it`
              : how === 'aimed'
                ? `Back in ${title}, near where it was — the note changed since`
                : `Back in ${title}, where it was`
      }
    }
    const target = said?.item ?? back[0]
    showNotice({
      text:
        said?.text ??
        (back.length > 1 ? `${back.length} items restored` : `${back[0].name} restored`),
      // Not a question in a box: restoring isn't destructive and a modal after
      // every single one — including a bulk restore — would wear thin fast.
      action: { label: 'Navigate', run: () => navigateToRestored(target) }
    })
  }

  const restoreFromBin = (ids: string[]): void =>
    void run(async () => {
      const items = ids.map((id) => workspace.trash.find((t) => t.id === id)).filter((t): t is TrashItem => !!t)
      const res = asRestoreResult(await window.api.restoreEntries(ids))
      if (!res) return void flash("Couldn't put that back — restart the app and try again")
      // Back out of the bin is the reverse of going in: the rows grow back.
      Object.values(res.landed).forEach(markCreated)
      setWorkspace(res.workspace)
      await loadTree()
      await afterRestore(items, res.landed)
    })

  const purge = (ids?: string[]): void =>
    void run(async () => setWorkspace(await window.api.purgeEntries(ids)))

  // The 7-day safety net items purging the bin now land in, Settings-only
  // (see shared/workspace.ts's RecoveryItem / RECOVERY_TTL_MS).
  const restoreRecovery = (ids: string[]): void =>
    void run(async () => {
      const items = ids
        .map((id) => workspace.recovery.find((r) => r.id === id))
        .filter((r): r is RecoveryItem => !!r)
      const res = asRestoreResult(await window.api.restoreRecoveryEntries(ids))
      if (!res) return void flash("Couldn't put that back — restart the app and try again")
      Object.values(res.landed).forEach(markCreated)
      setWorkspace(res.workspace)
      await loadTree()
      await afterRestore(items, res.landed)
    })

  const purgeRecovery = (ids?: string[]): void =>
    void run(async () => setWorkspace(await window.api.purgeRecoveryEntries(ids)))

  // No naming prompt — a click should just create the thing. Main names it with
  // the vault's next "Untitled N" (one count for notes, folders and voice notes —
  // shared/untitled.ts), so no two share a name. Rename afterwards if wanted.
  // "" means "the top of what I'm looking at", which is the active space's
  // folder — not the vault root. Making a note in the Revision space must not
  // drop it beside the spaces; that's the whole point of the hierarchy.
  const inSpace = (dir: string): string => (dir === '' ? space.folder : dir)

  /** Drop a just-created note or folder at the top of its level (the space's
   *  "New notes and folders go at the top", on by default — Pinned is its own
   *  section above the list, so the top is just under it) or at the bottom,
   *  then leave it draggable anywhere. The filesystem alone is only alphabetical,
   *  so a new "Aardvark" would otherwise jump to the top of a folder that had
   *  never been arranged. Re-sequencing the WHOLE level (not just stamping the
   *  newcomer) is what makes it land where asked: those siblings had no saved
   *  order at all, so there was no number to beat. That freezes the level's
   *  current on-screen order into the sidecar — the same trade `move()` makes
   *  for a cross-space drop. With "Mix notes and folders freely" off, folders
   *  still sit above notes, so a new note's top is the top of the notes.
   *  Only the explicit New note / New folder actions call this; a note created by
   *  following an unwritten [[link]] is left where it lands. */
  /** Save one level after it changed, in both memories — the Mix-on order and the Mix-off one
   *  (organise/model.ts `levelOrders`; Reuben, 2026-12-18). `next` is the whole level as it
   *  should now show; `arrived` are the entries new to it. */
  const saveLevel = async (
    kids: TreeNode[],
    ws: Workspace,
    mixed: boolean,
    next: string[],
    arrived: string[]
  ): Promise<Workspace> => {
    const o = levelOrders(kids, ws, mixed, next, arrived)
    let out = ws
    if (o.order) out = await window.api.reorderEntries(o.order)
    if (o.sortedOrder) out = await window.api.reorderEntries(o.sortedOrder, true)
    return out
  }

  const placeNew = (rel: string): Promise<void> => {
    const turn = placeChain.current.then(() => placeNewNow(rel))
    placeChain.current = turn.catch(() => undefined)
    return turn
  }
  const placeNewNow = async (rel: string): Promise<void> => {
    const dir = parentOf(rel)
    const fresh = await window.api.listTree()
    const siblings = dir === '' ? fresh : (findNode(fresh, dir)?.children ?? [])
    if (siblings.length < 2) return // nothing to sit above or below
    const owner =
      settingsRef.current.spaces.find(
        (s) => s.folder === spaceFolderOf(dir, settingsRef.current.spaces)
      ) ?? space
    const ws = await window.api.getWorkspace()
    const ordered = sortSiblings(siblings, ws, owner.freeArrange)
      .map((n) => n.path)
      .filter((p) => p !== rel)
    // With Mix off the list shows folders, then notes: a new one goes at the top (or the
    // bottom) of its own kind, and in the Mix-on memory just under the folders, so turning
    // Mix on never jumps it above them (bug scan 2026-12-07, item 20; Reuben, 2026-12-18).
    let at = owner.newAtTop ? 0 : ordered.length
    if (!owner.freeArrange) {
      const dirs = new Set(siblings.filter((n) => n.type === 'dir').map((n) => n.path))
      const folders = ordered.filter((p) => dirs.has(p)).length
      at = dirs.has(rel) ? (owner.newAtTop ? 0 : folders) : owner.newAtTop ? folders : ordered.length
    }
    const next = [...ordered.slice(0, at), rel, ...ordered.slice(at)]
    setWorkspace(await saveLevel(siblings, ws, owner.freeArrange, next, [rel]))
  }

  const newNote = (dir: string): Promise<void> =>
    run(async () => {
      const rel = await window.api.createNote(inSpace(dir))
      markCreated(rel)
      await placeNew(rel)
      await loadTree()
      await openNote(rel)
    })

  /** Right-click a note → Make a copy. "Name copy" beside it (main adds " (2)"
   *  if that's taken), with everything it says — unsaved typing included — and
   *  opened in a new tab. It sits straight under the note it came from. Pictures
   *  and recordings are shared, not duplicated: both notes point at the same
   *  files, the way two notes linking one picture always have (deleting one in a
   *  note already asks about the other notes using it). */
  const copyNote = (p: string): Promise<void> =>
    run(async () => {
      const text = docsRef.current.get(p) ?? (await window.api.readNote(p))
      const rel = await window.api.createNote(parentOf(p), `${stripMd(nameOf(p))} copy`)
      try {
        await window.api.writeNote(rel, text)
      } catch (e) {
        // The empty note made a moment ago is not a copy of anything: it goes to
        // the bin (not deleted outright — nothing of yours is ever deleted
        // outright), and the error notice says why the copy failed.
        await window.api.trashEntries([rel]).then(setWorkspace, () => {})
        await loadTree()
        throw e
      }
      markCreated(rel)
      const dir = parentOf(rel)
      const fresh = await window.api.listTree()
      const siblings = dir === '' ? fresh : (findNode(fresh, dir)?.children ?? [])
      const owner =
        settingsRef.current.spaces.find((s) => s.folder === spaceFolderOf(dir, settingsRef.current.spaces)) ?? space
      const ws = await window.api.getWorkspace()
      const ordered = sortSiblings(siblings, ws, owner.freeArrange)
        .map((n) => n.path)
        .filter((x) => x !== rel)
      const at = ordered.indexOf(p)
      if (at !== -1)
        setWorkspace(await saveLevel(siblings, ws, owner.freeArrange, [...ordered.slice(0, at + 1), rel, ...ordered.slice(at + 1)], [rel]))
      await loadTree()
      await openNote(rel, true)
    })

  /** Right-click a note → Copy link to note: `[[Name]]` on the clipboard, named
   *  the way the `[[` picker would name it (the path only when another note
   *  shares the name), ready to paste into any note. */
  const copyNoteLink = (p: string): void => {
    const name = copyLinkName(vaultNotes, { path: p, title: titleOf(p), kind: 'note' })
    if (name === null) return flash('A link can’t reach this note while its name has [[ or ]] in it. Rename it to link to it.')
    void copyText(`[[${name}]]`).then((ok) => flash(ok ? 'Link copied — paste it into any note' : "Couldn't copy the link"))
  }

  /** Settings → Help → Tutorials → Try it. Puts a card's starting text in a note
   *  called "Tutorial practice" in the space you're in, opens it in a new tab with
   *  the cursor at the end, and leaves you to do the thing the card describes.
   *
   *  One note, started afresh each press — it says so at the top. It is only ever
   *  reused while it still opens with its own first line (`PRACTICE_HEAD`): a note of
   *  yours that merely has the name is never written over, the next free name
   *  ("Tutorial practice 2") is taken instead. If it is already open its text is
   *  replaced the way an outside change is (loaded copy + version bump), and the
   *  autosave that would write the old text back is dropped first; a plain disk
   *  write alone would leave the open note showing the old text, because the app's
   *  own writes are not echoed back to it. */
  const tryIt = (text: string): void => {
    void run(async () => {
      const dir = inSpace('')
      const level = (t: TreeNode[]): TreeNode[] => (dir === '' ? t : (findNode(t, dir)?.children ?? []))
      const taken = new Set(level(await loadTree()).map((n) => n.path.toLowerCase()))
      let rel = ''
      for (let n = 1; !rel && n < 50; n++) {
        const name = n === 1 ? PRACTICE_TITLE : `${PRACTICE_TITLE} ${n}`
        const at = dir === '' ? `${name}.md` : `${dir}/${name}.md`
        if (!taken.has(at.toLowerCase())) {
          rel = await window.api.createNote(dir, name)
          markCreated(rel)
        } else if ((await window.api.readNote(at)).startsWith(PRACTICE_HEAD)) {
          rel = at
        }
      }
      if (!rel) return
      await window.api.writeNote(rel, text)
      dirtyRef.current.delete(rel)
      docsRef.current.set(rel, text)
      countNow(rel, text)
      setVersions((v) => ({ ...v, [rel]: (v[rel] ?? 0) + 1 }))
      await loadTree()
      await openNote(rel, true)
      focusNoteEnd(rel, text)
    })
  }

  const newFolder = (dir: string): Promise<void> =>
    run(async () => {
      const rel = await window.api.createFolder(inSpace(dir))
      markCreated(rel)
      await placeNew(rel)
      await loadTree()
      // Auto-colour, if the space asks for it: a new folder comes out a colour
      // its siblings aren't already using, so a sidebar of folders reads as
      // distinct without anyone assigning anything. Notes are deliberately left
      // alone — they inherit this folder's colour, and colouring each one
      // individually would make the sidebar louder rather than clearer.
      if (!space.colorAuto) return
      // Read the sidecar back rather than closing over `workspace`: the state in
      // this closure is from the render that made the button, and what matters
      // is which colours the siblings hold NOW.
      const ws = await window.api.getWorkspace()
      const hex = pickAutoColor(space.colorPalette, siblingColors(ws, parentOf(rel)))
      if (hex) setWorkspace(await window.api.updateEntry(rel, { color: hex }))
    })

  /** Write (or clear) the colour on some rows. `null` removes it — the merge in
   *  main drops an undefined field, the same way un-archiving clears
   *  `archivedAt`, so there is no separate "delete" channel to keep in step. */
  const setColor = (paths: string[], hex: string | null): void =>
    void run(async () =>
      setWorkspace(await window.api.updateEntries(paths, { color: hex ?? undefined }))
    )

  const pickColor = (paths: string[], at: Anchor): void => {
    if (paths.length) setColorFor({ paths, at })
  }

  /** Colour the folders that already exist in `spaceFolders`, from each space's
   *  own palette. Called when auto-colour is switched on — see
   *  `SpaceActions.onColorExistingFolders`. Groups the writes by colour so a
   *  vault of 200 folders is a handful of round trips, not 200. */
  const colorExistingFolders = (spaceFolders: string[]): void =>
    void run(async () => {
      const fresh = await window.api.listTree()
      let ws = await window.api.getWorkspace()
      for (const folder of spaceFolders) {
        const sp =
          folder && folder === settings.archive.folder
            ? settings.archive
            : settings.spaces.find((s) => s.folder === folder)
        if (!sp?.colorPalette.length) continue
        // '' is the whole-vault space, whose folders are the tree's own roots.
        const roots = folder === '' ? fresh : (findNode(fresh, folder)?.children ?? [])
        const plan = autoColorPlan(roots, ws, sp.colorPalette, folder)
        const byColor = new Map<string, string[]>()
        for (const [path, hex] of Object.entries(plan)) {
          const list = byColor.get(hex)
          if (list) list.push(path)
          else byColor.set(hex, [path])
        }
        for (const [hex, paths] of byColor) {
          ws = await window.api.updateEntries(paths, { color: hex })
        }
      }
      setWorkspace(ws)
    })
  colorExistingRef.current = colorExistingFolders

  const rename = (node: TreeNode): Promise<void> =>
    run(async () => {
      // A NOTE is named without its `.md`, and gets it back below. The box used
      // to show "Groceries.md" — so typing a new name over it left a file with
      // no extension, which the sidebar doesn't list at all: the note simply
      // vanished from the app, still on disk, with nothing said (Reuben,
      // 2026-09-19). A folder has no extension and is shown as it is.
      const isNote = node.type === 'file'
      // A document is named without its extension too, and gets it back — the same
      // vanishing-file trap: "Handout" for "Handout.pdf" left a file the sidebar
      // doesn't list.
      const isDoc = node.type === 'doc'
      const ext = isDoc ? docExt(node.name) : ''
      const shown = isNote ? stripMd(nameOf(node.path)) : isDoc && ext ? nameOf(node.path).slice(0, -ext.length) : nameOf(node.path)
      const next = await ask('Rename', shown)
      if (next == null || !next.trim() || next.trim() === shown) return
      await flushDocEdits() // an edit waiting to be saved goes to the file's old name first
      await flush() // typing waiting or on its way is written under the old name first, or a save still out recreates it there (bug scan 2026-12-11, item 4)
      const typed = next.trim()
      // Sanitised HERE as well as in main, because this is where the name is
      // joined onto a path: a `/` typed in the box would otherwise read as a
      // folder ("Meeting 9/10?" → rename into a "Meeting 9" folder that does
      // not exist), and the rename failed with a raw ENOENT instead of simply
      // replacing the character (Reuben, 2026-09-19). Main still sanitises what
      // it is sent — this only decides what a typed name MEANS.
      const safe = sanitizeFilename(typed).name
      const to = joinPath(
        parentOf(node.path),
        isNote && !safe.toLowerCase().endsWith('.md')
          ? `${safe}.md`
          : isDoc && ext && !safe.toLowerCase().endsWith(ext.toLowerCase())
            ? `${safe}${ext}`
            : safe
      )
      const actualRel = await window.api.renameEntry(node.path, to)
      await loadTree()
      await loadWorkspace()
      remapOpen(node.path, actualRel)
      // A folder has no title for a `[[link]]` to name, and its notes keep theirs, so
      // those still resolve — but the PHOTO and FILE links that pass through its name
      // do not (`followMove`).
      if (isNote) await followRename(node.path, actualRel)
      else if (isDoc) await followMove(node.path, actualRel)
      else {
        await followMove(node.path, actualRel)
        await followRename(node.path, actualRel) // `[[Folder/Note]]` links into it
      }
      const actualName = nameOf(actualRel)
      if (isDoc) {
        const want = typed.toLowerCase().endsWith(ext.toLowerCase()) ? typed : typed + ext
        if (actualName !== want) flash(nameChangedNotice(want, actualName))
      } else if (stripMd(actualName) !== stripMd(typed)) flash(nameChangedNotice(typed, actualName))
    })

  const openMenu = (e: React.MouseEvent, node: TreeNode | null, targets?: string[]): void => {
    e.preventDefault()
    e.stopPropagation()
    const dir = node == null ? '' : node.type === 'dir' ? node.path : parentOf(node.path)
    // "New note" / "New folder" are BACKGROUND actions and now appear only on
    // the sidebar's empty space. Right-clicking a note and being offered to
    // make a different one read as a mis-hit — the menu is about the thing you
    // pointed at (tester feedback, 2026-09-05). Making one inside a folder is
    // still on the folder row's own hover buttons, which is where it belongs.
    const items: MenuItem[] = node
      ? [
          // A document: the app the computer opens it with is one click away here
          // as well as on its tab (docs/plans/file-tabs.md).
          ...(node.type === 'doc'
            ? [{ label: 'Open in its own app', onClick: () => void window.api.openVaultFile(node.path) }]
            : []),
          { label: 'Rename', onClick: () => void rename(node) },
          // A note (not a folder, not a document): a copy beside it, or a link
          // to it on the clipboard. Not in the archive — a copy of an archived
          // note would be born archived.
          ...(node.type === 'file' && /\.md$/i.test(node.path) && !inArchive
            ? [
                { label: 'Make a copy', onClick: () => void copyNote(node.path) },
                { label: 'Copy link to note', onClick: () => copyNoteLink(node.path) }
              ]
            : []),
          // Since 2026-09-05 this is the ONLY way in besides the selection
          // bar: the row's hover swatch is gone (see TreeView's
          // ROW_ACTIONS). The menu has no anchor element to measure, so it
          // points at the click — which is where you are looking anyway.
          {
            // `targets` when the row is part of a selection, so "select three,
            // right-click one, colour them" still works now that the hover
            // swatch (which had the same rule) is gone. Sidebar decides.
            label: targets && targets.length > 1 ? `Colour ${targets.length} items…` : 'Colour…',
            onClick: () =>
              pickColor(targets ?? [node.path], {
                left: e.clientX,
                top: e.clientY,
                bottom: e.clientY
              })
          },
          // Notes only: a folder in the island would be a chip that cannot open.
          // Takes the whole selection when the row you clicked is part of one,
          // the same rule as Colour above — Sidebar decides what `targets` is.
          ...(node.type === 'file' && space.showIsland && belongsToSpace(node.path, space.folder)
            ? [
                islandPaths.includes(node.path)
                  ? {
                      label: `Remove from ${islandName}`,
                      onClick: () => removeFromIsland(node.path)
                    }
                  : {
                      label: `Add to ${islandName}`,
                      onClick: () => addToIsland((targets ?? [node.path]).filter((p) => p.toLowerCase().endsWith('.md')), null)
                    }
              ]
            : []),
          // The archive, from the same menu as the bin: put away from a space,
          // put back from the archive. The whole selection when the row you
          // clicked is part of one, like Colour above.
          inArchive
            ? {
                label: targets && targets.length > 1 ? `Put back ${targets.length} items…` : 'Put back…',
                // Its own menu, where you right-clicked (`putBackMenu`). Opened
                // once this one has shut — choosing an item closes the menu it
                // is in, which would close the new one too.
                onClick: () => {
                  const at = { x: e.clientX, y: e.clientY }
                  setTimeout(() => putBackMenu(targets ?? [node.path], at.x, at.y), 0)
                }
              }
            : {
                label: targets && targets.length > 1 ? `Archive ${targets.length} items` : 'Move to archive',
                onClick: () => void archiveEntries(targets ?? [node.path])
              },
          // A note only (a folder has nothing to print, or to look back on).
          ...(node.type === 'file' && /\.md$/i.test(node.path)
            ? [
                { label: 'Earlier versions…', onClick: () => setHistoryFor(node.path) },
                { label: 'Save as…', onClick: () => openSaveAs(node.path, 'save') },
                { label: 'Print…', onClick: () => openSaveAs(node.path, 'print') }
              ]
            : []),
          // A folder: all its notes as one file (print/folder.ts).
          ...(node.type === 'dir'
            ? [
                { label: 'Save as…', onClick: () => openSaveAsFolder(node, 'save') },
                { label: 'Print…', onClick: () => openSaveAsFolder(node, 'print') }
              ]
            : []),
          { label: 'Move to bin', danger: true, onClick: () => trash([node.path]) }
        ]
      : [
          { label: 'New note', onClick: () => void newNote(dir) },
          { label: 'New folder', onClick: () => void newFolder(dir) }
        ]
    setMenu({ x: e.clientX, y: e.clientY, items })
  }

  // Set to jump Settings straight to a section (currently just File > Import
  // notes…), bypassing the gear. Sidebar/SettingsButton clear it once opened.
  const [settingsJumpTo, setSettingsJumpTo] = useState<SectionId | null>(null)

  // Go to a note (Cmd/Ctrl+P, File menu). Every note in every space, except the
  // archive (it has its own search) — a name is the same wherever it lives, and
  // opening one from another space switches you there first, as a Search result does.
  const [jumpOpen, setJumpOpen] = useState(false)
  // Playing its way out (JumpToNote's `closing`); `jumpKey` gives each opening a
  // fresh pop-up, so one asked for mid-close starts empty rather than reviving it.
  const [jumpClosing, setJumpClosing] = useState(false)
  const [jumpKey, setJumpKey] = useState(0)
  const closeJump = useCallback(() => setJumpClosing(true), [])
  const jumpClosed = useCallback(() => {
    setJumpOpen(false)
    setJumpClosing(false)
  }, [])

  // Earlier versions of a note (right-click a tab or a note). The box is
  // history/EarlierVersions.tsx; the plan docs/plans/note-versions.md.
  const [historyFor, setHistoryFor] = useState<string | null>(null)
  /** The note's text as it is now: the open tab's, unsaved typing included. */
  const readHistoryNow = useCallback(async (): Promise<string> => {
    if (!historyFor) return ''
    return docsRef.current.get(historyFor) ?? window.api.readNote(historyFor)
  }, [historyFor])
  /** Restore or Put back. The note is saved and kept as a version FIRST, so the
   *  change can itself be taken back from the same box; if either fails, nothing
   *  is changed. An open note takes the new text the way a link fix does —
   *  through the typing path, so the autosave writes it. */
  const replaceNoteText = useCallback(
    async (p: string, next: string): Promise<boolean> => {
      try {
        await flush()
        if (dirtyRef.current.has(p)) throw new Error('the note could not be saved first.')
        await window.api.keepVersionNow(p)
      } catch (e) {
        flash(`Nothing was changed: ${(e as Error).message}`)
        return false
      }
      if (docsRef.current.has(p)) {
        docsRef.current.set(p, next)
        setVersions((v) => ({ ...v, [p]: (v[p] ?? 0) + 1 }))
        onDocChange(p, next)
      } else {
        try {
          await window.api.writeNote(p, next)
          if (contentCache.current.has(p)) contentCache.current.set(p, next)
        } catch (e) {
          flash(`Save failed: ${(e as Error).message}`)
          return false
        }
      }
      return true
    },
    [flush, flash, onDocChange]
  )
  /** The note view's link context for the copy being shown — links and pictures
   *  resolve from the note's own folder, as in its tab. */
  const historyEnv = useMemo(
    (): LinkEnv => ({ ...linkEnvBase, path: historyFor ?? '' }),
    [linkEnvBase, historyFor]
  )
  // Go to a heading (Go menu, Cmd/Ctrl+Shift+O; HeadingJump.tsx): the headings of
  // the note you're in, read once when it opens. `n` gives each opening a fresh box.
  const [headingPop, setHeadingPop] = useState<{
    path: string
    title: string
    rows: HeadingRow[]
    closing: boolean
    n: number
  } | null>(null)
  const headingPopRef = useRef(headingPop)
  headingPopRef.current = headingPop
  const closeHeadingPop = useCallback(() => setHeadingPop((h) => (h ? { ...h, closing: true } : h)), [])
  const headingPopClosed = useCallback(() => setHeadingPop(null), [])
  const openHeadingPop = (): void => {
    const p = activePath(layoutRef.current)
    if (!navWorthy(p) || !/\.md$/i.test(p)) {
      flash('Open a note to see its headings.')
      return
    }
    const text = docsRef.current.get(p) ?? ''
    setHeadingPop({ path: p, title: stripMd(nameOf(p)), rows: headingsOf(text), closing: false, n: Date.now() })
  }

  // Keyboard shortcuts (Help menu, Cmd/Ctrl+Shift+/; Shortcuts.tsx).
  const [keysPop, setKeysPop] = useState<{ closing: boolean; n: number } | null>(null)
  const keysPopRef = useRef(keysPop)
  keysPopRef.current = keysPop
  const closeKeysPop = useCallback(() => setKeysPop((k) => (k ? { ...k, closing: true } : k)), [])
  const keysPopClosed = useCallback(() => setKeysPop(null), [])

  const jumpOpenRef = useRef(false)
  jumpOpenRef.current = jumpOpen && !jumpClosing
  const jumpNotesRef = useRef<JumpNote[]>([])
  // Route application-menu commands (New Note / New Folder) to the current
  // handlers via a ref, so the subscription mounts once but never goes stale.
  const menuHandler = useRef<(cmd: string) => void>(() => {})
  menuHandler.current = (cmd: string): void => {
    if (!vault || splashActive) return
    // The voice note editor open: every menu shortcut is its own — Cmd/Ctrl+S
    // saves the clip, the rest do nothing behind it (Reuben, 2026-11-05).
    if (clipEditorTakesCommand(cmd)) return
    // Nothing may move the note out from under a delete waiting to be
    // confirmed — the same guard the tab keyboard below applies, and it has to
    // be here too now that two layout commands arrive through the menu.
    if (mediaConfirmRef.current) return
    // Nor behind Settings or another window over the notes (bug scan 2026-10-27):
    // a note made, split or archived there happens where you can't see it.
    // Go to a note: a second press of the key puts it away again.
    if (cmd === 'quick-open' && jumpOpenRef.current) {
      closeJump()
      return
    }
    // The same for Go to a heading and Keyboard shortcuts: their key again puts them away.
    if (cmd === 'go-heading' && headingPopRef.current && !headingPopRef.current.closing) {
      closeHeadingPop()
      return
    }
    if (cmd === 'shortcuts' && keysPopRef.current && !keysPopRef.current.closing) {
      closeKeysPop()
      return
    }
    const covered = !!document.querySelector('[aria-modal="true"]')
    if (
      covered &&
      [
        'new-note',
        'new-folder',
        'split-pane',
        'archive-note',
        'quick-open',
        'save-as',
        'print-note',
        'go-back',
        'go-forward',
        'reopen-closed',
        'go-heading',
        'shortcuts'
      ].includes(cmd)
    )
      return
    if (cmd === 'go-back' || cmd === 'go-forward') void goStep(cmd === 'go-back' ? -1 : 1)
    else if (cmd === 'reopen-closed') void reopenClosed()
    else if (cmd === 'go-heading') openHeadingPop()
    else if (cmd === 'shortcuts') setKeysPop({ closing: false, n: Date.now() })
    if (cmd === 'new-note') void newNote('')
    else if (cmd === 'new-folder') void newFolder('')
    else if (cmd === 'import-notes') setSettingsJumpTo('import')
    else if (cmd === 'toggle-sidebar') collapseSidebarRef.current?.()
    else if (cmd === 'split-pane') applyLayout(splitBlank(layoutRef.current))
    else if (cmd === 'archive-note') archiveOpenNote(activePath(layoutRef.current) || null)
    else if (cmd === 'save-as' || cmd === 'print-note') {
      openSaveAs(activePath(layoutRef.current) || null, cmd === 'save-as' ? 'save' : 'print')
    }
    else if (cmd === 'quick-open' && hasOnboardedRef.current) {
      setJumpKey((k) => k + 1)
      setJumpClosing(false)
      setJumpOpen(true)
    }
  }
  useEffect(() => window.api.onMenuCommand((cmd) => menuHandler.current(cmd)), [])

  // --- tab keyboard ----------------------------------------------------------
  // Ctrl+Tab cycles on BOTH platforms — Cmd+Tab is the macOS app switcher and
  // never reaches us. Cmd/Ctrl+W closes a tab, which is only free because
  // main/menu.ts moves "Close Window" to Shift+Cmd+W (VS Code's arrangement);
  // without that the macOS Window menu would eat the key and shut the window.
  // Capture phase, so a keystroke is decided here before CodeMirror sees it.
  //
  // Cmd/Ctrl+\ (split) and Cmd/Ctrl+S (sidebar) are NOT here: they are View
  // menu items, which is what makes them findable, and a menu accelerator is
  // consumed before this listener ever runs. See main/menu.ts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Nothing may move the note out from under a delete that is waiting to be
      // confirmed — see mediaConfirmRef.
      if (splashActiveRef.current || mediaConfirmRef.current) return
      // Nor may it act on tabs you can't see: with Settings, a delete prompt or
      // onboarding over the window, Cmd+W closed the NOTE hidden behind it and
      // Cmd+1…9 / Ctrl+Tab switched tabs behind it (bug scan 2026-10-27). The
      // same test the space shortcuts use.
      if (!hasOnboardedRef.current || document.querySelector('[aria-modal="true"]')) return
      // Back / Forward on Windows and Linux: Alt+← / Alt+→. They are menu items (Go
      // menu), but off a Mac the PAGE gets a key first and the menu only acts on
      // keys the page left alone — and inside a note the editor takes Alt+← for a
      // cursor move of its own, so the menu never saw it (measured 2026-12-10 with
      // real keys). So it is answered here, before the editor, and preventDefault
      // stops the menu answering it a second time. Not while typing in a box (a
      // rename, a search). On a Mac the menu's Ctrl+Cmd+←/→ always wins on its own.
      if (
        !IS_MAC_APP &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        e.preventDefault()
        // In a box the key does nothing — but left alone, the menu answered it and went Back
        // mid-rename (bug scan 2026-12-11, item 19). A text box has no Alt+arrow of its own off a Mac.
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
        e.stopPropagation()
        if (!e.repeat) void goStep(e.key === 'ArrowLeft' ? -1 : 1)
        return
      }
      const mod = e.metaKey || e.ctrlKey
      if (e.key === 'Tab' && e.ctrlKey) {
        e.preventDefault()
        applyLayout(cycle(layoutRef.current, e.shiftKey ? -1 : 1))
        return
      }
      if (!mod || e.repeat) return
      if (e.altKey && e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        // The tab shortcut plus Shift = spaces instead of tabs.
        e.preventDefault()
        void stepSpace(e.key === 'ArrowRight' ? 1 : -1)
      } else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault()
        applyLayout(cycle(layoutRef.current, e.key === 'ArrowRight' ? 1 : -1))
      } else if (e.key === 'w' || e.key === 'W') {
        const p = activePath(layoutRef.current)
        if (p == null) return // '' is a blank tab, and closing that is the point
        e.preventDefault()
        closeNote(p)
      } else if (!e.altKey && /^[1-9]$/.test(e.key)) {
        e.preventDefault()
        applyLayout(selectTab(layoutRef.current, Number(e.key) - 1))
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [closeNote, applyLayout, stepSpace, goStep])

  // The mouse's own Back and Forward buttons (the two on its side) — the same as
  // Go → Back / Forward. Standing down under the same covers as the tab keyboard.
  // `preventDefault` so the window itself never tries to go "back" a page.
  useEffect(() => {
    const onUp = (e: MouseEvent): void => {
      if (e.button !== 3 && e.button !== 4) return
      e.preventDefault()
      if (splashActiveRef.current || mediaConfirmRef.current || !hasOnboardedRef.current) return
      if (document.querySelector('[aria-modal="true"]')) return
      void goStep(e.button === 3 ? -1 : 1)
    }
    window.addEventListener('mouseup', onUp)
    return () => window.removeEventListener('mouseup', onUp)
  }, [goStep])

  // Dev only, and once: does the process behind this window understand it? See
  // boot.ts — this is the check that would have named the blank-window bug in
  // one glance instead of two rounds of debugging.
  useEffect(() => {
    void checkMainIsCurrent(flash)
  }, [flash])

  // Update state: seed once, then follow the pushes from main.
  useEffect(() => {
    void window.api.getUpdateState().then((s) => {
      setUpdate(s.status)
      setSelfInstall(s.selfInstall)
    })
    return window.api.onUpdateStatus(setUpdate)
  }, [])

  // The corner toast is dismissed per SESSION, not persisted: "later" must not
  // become "never tell me again", so the next launch's check shows it afresh
  // while the install is still behind. Keyed by version so a NEWER release
  // during a long session gets its own announcement rather than inheriting the
  // dismissal of the one before it.
  const [updateDismissed, setUpdateDismissed] = useState<string | null>(null)
  const toastVersion = update.version ?? ''
  const showUpdateToast = updateDismissed !== toastVersion

  // MAC_UNSIGNED_WORKAROUND — the whole block. When a macOS download finishes,
  // offer the Gatekeeper walkthrough: the .dmg that just landed is a fresh
  // unsigned binary, so the new copy triggers the same "Apple could not verify"
  // block the first install did, and the steps are not obvious enough to expect
  // anyone to remember them from last time.
  //
  // Fires on the TRANSITION into a manual `ready`, tracked by version in a ref
  // rather than off the render, because `status` is re-pushed on every
  // subscriber and re-read by getUpdateState whenever Settings mounts — keying
  // off the value alone would re-open this dialog on a status replay that
  // reported nothing new. Deliberately not persisted to config.json: a genuine
  // second download of the same version (the file was deleted, or the user
  // clicked again) is a real event that deserves the offer again.
  const [verifyPrompt, setVerifyPrompt] = useState<string | null>(null)
  const promptedFor = useRef<string | null>(null)
  useEffect(() => {
    if (update.state !== 'ready' || !update.manual) return
    const v = update.version ?? ''
    if (promptedFor.current === v) return
    promptedFor.current = v
    setVerifyPrompt(v)
    // And retire the toast for this version as the dialog opens. The two would
    // otherwise say the same thing at the same time, one on top of the other.
    // Nothing is lost by it: `ready` is exactly the state the sidebar strip
    // still covers, so after the dialog is answered there is a quiet
    // "0.11.0 downloaded · Show me" in the footer to come back to.
    setUpdateDismissed(v)
  }, [update.state, update.manual, update.version])

  // flush unsaved edits when the window loses focus and just before the app quits
  useEffect(() => {
    const onBlur = (): void => {
      void flush()
      void flushDocEdits()
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [flush])
  useEffect(() => {
    return window.api.onBeforeQuit(() => {
      // An edited text or CSV file's last change too (docs/DocView.tsx). If its file is
      // still held by another program it goes into a "Recovered" note. The wait is
      // capped: a quit only holds so long (1.5 s on a Mac), and a refused save spends
      // about a second retrying.
      const docsTried = Promise.race([
        flushDocEdits(),
        new Promise((done) => setTimeout(done, 1200))
      ]).then(keepUnsavedDocCopies)
      void Promise.allSettled([flush(), flushRecordings().then(flush), docsTried])
        .then(async () => {
          // Typing whose save still fails (its folder vanished, a locked file)
          // would otherwise die with the window: write each to a "Recovered"
          // note at the top of the vault instead (bug scan 2026-10-27).
          for (const [path, text] of dirtyRef.current) {
            const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
            await window.api.writeNote(`Recovered - ${name} ${Date.now()}.md`, text).catch(() => {})
          }
          // Earlier versions. "When you close the note": quitting closes every open
          // note, so each is kept as it is now. "When you close the app": every
          // note typed in since the app opened, open or not. After the "Recovered"
          // notes above, which matter more — the quit only waits so long — and
          // never for a note whose save failed (that typing is in its Recovered
          // note). A note since renamed or binned is refused, and skipped.
          const every = settingsRef.current.versionEvery
          if (every === 'close' || every === 'quit') {
            const keep = new Set(docsRef.current.keys())
            if (every === 'quit') for (const p of changedRef.current) keep.add(p)
            for (const p of keep) {
              if (!dirtyRef.current.has(p)) await window.api.keepVersionNow(p).catch(() => {})
            }
          }
        })
        .finally(() => window.api.notifyFlushed())
    })
  }, [flush])
  // Closing the WINDOW while a voice note records — the red button on a Mac, or
  // Windows' ×, which is how the app quits there — must not lose it: until it
  // is saved it exists only in memory. So that close waits while it is stopped
  // and saved and its note written, then goes ahead (2026-10-14: without this
  // nothing of the recording survived the close). A quit is let straight
  // through, because the flush above has already done the same.
  useEffect(() => {
    let quitting = false
    let saving = false
    let letGo = false
    const offQuit = window.api.onBeforeQuit(() => {
      quitting = true
    })
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      if (quitting || letGo || !recordingsPending()) return
      e.preventDefault()
      e.returnValue = false // Electron's way to hold a close; no dialog is shown
      if (saving) return
      saving = true
      void Promise.allSettled([flush(), flushRecordings().then(flush)]).finally(() => {
        letGo = true
        window.close()
      })
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      offQuit()
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [flush])

  // --- search ---------------------------------------------------------------
  // Every note the search can currently reach, flattened and tagged with
  // whether it's archived and which space owns it. By default that's what the
  // sidebar covers — the active space, plus the loose notes shown alongside it
  // — since the sidebar can't show or highlight a result from elsewhere. The
  // `allSpaces` toggle widens the walk to the whole vault; `spaceOf` (used
  // elsewhere for link-following) says which space each hit lands back in.
  const allNotes = useMemo<SearchHit[]>(() => {
    const out: SearchHit[] = []
    const walk = (nodes: TreeNode[]): void => {
      for (const n of nodes) {
        if (n.type === 'file') {
          out.push({
            path: n.path,
            title: stripMd(nameOf(n.path)),
            archived: isArchived(workspace, n.path),
            spaceFolder: spaceOf(n.path)
          })
        } else if (n.children) walk(n.children)
      }
    }
    if (allSpaces) {
      // Every space — never the archive, which has its own search.
      walk(tree.filter((n) => n.path !== archiveFolder))
    } else {
      walk(spaceTree)
      walk(looseNotes)
    }
    return out
  }, [allSpaces, tree, spaceTree, looseNotes, workspace, archiveFolder])

  /** Read the notes whose text isn't cached yet, into the cache. True when there
   *  was anything to read. Shared by the sidebar search and Go to a note. */
  const readMissing = async (notes: { path: string }[]): Promise<boolean> => {
    const missing = notes.filter((n) => !contentCache.current.has(n.path))
    if (missing.length === 0) return false
    await Promise.all(
      missing.map(async (n) => {
        try {
          contentCache.current.set(n.path, await window.api.readNote(n.path))
        } catch {
          /* unreadable note — skip it */
        }
      })
    )
    return true
  }

  // Deep search reads every note's contents once (lazily, cached), then bumps a
  // version so the hit list recomputes. Titles are always searched instantly.
  useEffect(() => {
    if (!deep || !query.trim()) return
    let cancelled = false
    void (async () => {
      if ((await readMissing(allNotes)) && !cancelled) setCacheVersion((v) => v + 1)
    })()
    return () => {
      cancelled = true
    }
  }, [deep, query, allNotes])

  const searchHits = useMemo<SearchHit[] | null>(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
    void cacheVersion // recompute when the content cache fills
    const hits: SearchHit[] = []
    for (const n of allNotes) {
      if (n.archived) continue
      if (n.title.toLowerCase().includes(q)) {
        hits.push(n)
        continue
      }
      if (deep) {
        const c = contentCache.current.get(n.path)
        const snippet = c ? contentSnippet(c, q, (raw) => plainFor(n.path, raw)) : null
        if (snippet === null) continue
        hits.push({ ...n, snippet })
      }
    }
    // No open note means no "where you're working" to be close to — leave the
    // default (tree) order alone. Otherwise a stable sort nudges hits that
    // share a folder with the open note ahead of ones that don't, without
    // hiding anything the plain substring match already found.
    if (openNotePath) {
      const home = parentOf(openNotePath)
      hits.sort((a, b) => folderDistance(parentOf(a.path), home) - folderDistance(parentOf(b.path), home))
    }
    // Tag hits that live outside the active space — only meaningful once
    // search has actually widened past it. Builds fresh objects rather than
    // mutating `n` in place, since title-match hits above are `allNotes`
    // entries by reference and those are cached across renders.
    if (!allSpaces) return hits
    return hits.map((h) => {
      if (h.spaceFolder === space.folder) return h
      const sp = settings.spaces.find((s) => s.folder === h.spaceFolder)
      return {
        ...h,
        spaceTag: h.spaceFolder || 'Loose notes',
        spaceEmoji: h.spaceFolder && sp?.emoji ? shownEmoji(sp.emoji, settings.emojiStyle) : undefined
      }
    })
  }, [query, deep, allNotes, cacheVersion, openNotePath, allSpaces, space.folder, settings.spaces, settings.emojiStyle])

  // Shown in the results header so the reordering isn't invisible — only when
  // it actually did something (an open note outside the space root).
  const searchContextLabel = openNotePath ? nameOf(parentOf(openNotePath)) || null : null

  // The notes the sidebar Search can reach with its current "this space / every
  // space" toggle (`allNotes`), less the archived ones — and, with its "contents"
  // toggle on, their text as a reader sees it, for whichever have been read.
  const jumpNotes = useMemo<JumpNote[]>(() => {
    if (!jumpOpen) return []
    void cacheVersion // recompute when the content cache fills
    const out: JumpNote[] = []
    for (const n of allNotes) {
      if (n.archived) continue
      const owner = n.spaceFolder ?? ''
      const sp = settings.spaces.find((x) => x.folder === owner)
      // Folders between the space and the note: "Physics › Waves".
      const within = (sp ? n.path.slice(owner.length + 1) : n.path).split('/').slice(0, -1)
      // A note loose at the root shows in every space's sidebar, so it is "here" in all of them.
      const here = owner === space.folder || owner === ''
      const raw = deep ? contentCache.current.get(n.path) : undefined
      out.push({
        path: n.path,
        title: n.title,
        where: within.join(' › '),
        spaceFolder: owner,
        here,
        text: raw === undefined ? undefined : searchableText(raw),
        // Same as a Search result: the space is named only when it isn't the one you're in.
        ...(here
          ? {}
          : {
              spaceTag: owner || 'Loose notes',
              spaceEmoji: owner && sp?.emoji ? shownEmoji(sp.emoji, settings.emojiStyle) : undefined
            })
      })
    }
    return out
  }, [jumpOpen, allNotes, deep, cacheVersion, settings.spaces, settings.emojiStyle, space.folder])
  jumpNotesRef.current = jumpNotes
  const wantJumpText = useCallback(() => {
    void readMissing(jumpNotesRef.current).then((read) => {
      if (read) setCacheVersion((v) => v + 1)
    })
  }, [])
  const openJumpNote = (n: JumpNote, newTab: boolean, words: string): void => {
    closeJump()
    void (async () => {
      const owner = n.spaceFolder
      if (owner && owner !== space.folder && settings.spaces.some((s) => s.folder === owner)) {
        await switchSpace(owner)
      }
      await openNote(n.path, newTab)
      // A match in the note's text: go to the words, as a Search result does.
      if (words) {
        setPendingText(null)
        requestAnimationFrame(() => setPendingText({ path: n.path, text: words }))
      }
    })()
  }

  // --- the archive's search ------------------------------------------------
  // Everything in the archive, notes and folders, with the folders each sits
  // in and where it was archived from (organise/archiveSearch.ts). The text is
  // read lazily into the same cache the main search uses, and only once there
  // is something typed in the archive's box.
  const archiveDocs = useMemo<ArchiveDoc[]>(() => {
    const out: ArchiveDoc[] = []
    const pathName = (dir: string): string =>
      dir.slice(archiveFolder.length + 1).split('/').filter(Boolean).join(' › ')
    const walk = (nodes: TreeNode[], from: string | undefined): void => {
      for (const n of nodes) {
        const meta = workspace.entries[n.path]
        const own = meta?.archivedFrom
        // what came in inside an archived folder says where THAT came from
        const came = own ? placeName(parentOf(own)) : from
        if (n.type === 'dir') {
          out.push({ path: n.path, type: 'dir', title: n.name, where: pathName(parentOf(n.path)), from: came, archivedAt: meta?.archivedAt })
          walk(n.children ?? [], came)
        } else if (/\.md$/i.test(n.path)) {
          const raw = contentCache.current.get(n.path)
          out.push({
            path: n.path,
            type: 'file',
            title: stripMd(n.name),
            where: pathName(parentOf(n.path)),
            from: came,
            text: raw === undefined ? undefined : searchableText(raw),
            archivedAt: meta?.archivedAt
          })
        }
      }
    }
    walk(archiveTree, undefined)
    return out
    // `cacheVersion` re-reads the text once the lazy load below has filled it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archiveTree, workspace, archiveFolder, cacheVersion])
  const archivePrepared = useMemo(() => archiveDocs.map(prepare), [archiveDocs])

  useEffect(() => {
    if (!archiveQuery.trim()) return
    let cancelled = false
    void (async () => {
      const missing = archiveDocs.filter((d) => d.type === 'file' && !contentCache.current.has(d.path))
      if (missing.length === 0) return
      await Promise.all(
        missing.map(async (d) => {
          try {
            contentCache.current.set(d.path, await window.api.readNote(d.path))
          } catch {
            /* unreadable note — skip it */
          }
        })
      )
      if (!cancelled) setCacheVersion((v) => v + 1)
    })()
    return () => {
      cancelled = true
    }
  }, [archiveQuery, archiveDocs])

  const archiveHits = useMemo<ArchiveHit[] | null>(
    () => (archiveQuery.trim() ? searchArchive(archivePrepared, archiveQuery) : null),
    [archiveQuery, archivePrepared]
  )

  // The sidebar's own search never shows what is in the archive, but it says
  // when the archive has matches too, and one click carries the words across.
  // Names and folders only — the archive's text isn't read for the main search.
  const archiveNamesOnly = useMemo(
    () => archiveDocs.map((d) => prepare({ ...d, text: undefined })),
    [archiveDocs]
  )
  const archiveAlso = useMemo(() => {
    const q = query.trim()
    if (!q || inArchive) return 0
    return searchArchive(archiveNamesOnly, q).length
  }, [query, inArchive, archiveNamesOnly])

  // The new column arrives empty and asks what goes in it, so the only thing
  // that can stop it is the cap — no second note required.
  const canSplit = layout.panes.length < MAX_PANES
  // One fraction per pane, always — `paneSizes` is the only reader of `sizes`
  // and hands back equal columns for anything it can't trust (invariant 4).
  const paneWidths = paneSizes(layout)

  // Both go through `layoutRef.current` rather than `layout`: a drag commits on
  // release and a nudge repeats on key-repeat, and either can fire again before
  // React has re-rendered with the previous result.
  const onPaneResize = useCallback(
    (at: number, left: number, right: number): void => {
      applyLayout(resizePanes(layoutRef.current, at, left, right))
    },
    [applyLayout]
  )
  const onPaneResetSizes = useCallback((): void => {
    applyLayout(equalisePanes(layoutRef.current))
  }, [applyLayout])

  const openSearchResult = (h: SearchHit, newTab = false): void => {
    // A match in the note's TEXT (it has a snippet): go to the words, opening a
    // toggle they're inside (Reuben, 2026-10-29). A title match just opens.
    const words = h.snippet ? query.trim() : ''
    void (async () => {
      // An all-spaces hit from elsewhere: land in its space first (same
      // ordering as following a cross-space `[[link]]`, see `openLink`) so the
      // note opens into a layout the sidebar is actually showing.
      const owner = h.spaceFolder
      if (owner && owner !== space.folder && settings.spaces.some((s) => s.folder === owner)) {
        await switchSpace(owner)
      }
      await openNote(h.path, newTab)
      if (words) {
        setPendingText(null)
        requestAnimationFrame(() => setPendingText({ path: h.path, text: words }))
      }
    })()
    setQuery('')
  }

  // A pane's editable title header renames the file, reusing the same
  // sanitise/flash path as every other rename. Resolves to the name the file
  // actually got, so the pane can show that rather than what was typed.
  const renameOpen = async (path: string, title: string): Promise<string | null> => {
    try {
      // Same as the sidebar's Rename: the typed title is ONE name, never a path.
      const safeTitle = sanitizeFilename(title).name
      const fname = safeTitle.toLowerCase().endsWith('.md') ? safeTitle : `${safeTitle}.md`
      await flush() // typing waiting or on its way is written under the old name first, or a save still out recreates it there (bug scan 2026-12-11, item 4)
      renamingRef.current.add(path)
      let actualRel: string
      try {
        actualRel = await window.api.renameEntry(path, joinPath(parentOf(path), fname))
        // Re-key held typing to the new name straight away — before the tree
        // reloads — so nothing typed meanwhile can be written under the old one.
        remapOpen(path, actualRel)
        if (actualRel !== path) movedToRef.current.set(path, actualRel)
      } finally {
        renamingRef.current.delete(path)
      }
      if (dirtyRef.current.has(actualRel)) void flush()
      await loadTree()
      await loadWorkspace()
      await followRename(path, actualRel)
      const actualName = stripMd(nameOf(actualRel))
      if (actualName !== title) flash(nameChangedNotice(title, actualName))
      return actualName
    } catch (e) {
      flash((e as Error).message)
      return null
    }
  }

  if (!ready || hasOnboarded === null) return <div className="center muted">Loading…</div>

  // A vault-less, already-onboarded install means the saved folder went
  // missing (moved/deleted) — the plain recovery picker, not the full flow
  // again. A vault-less, not-yet-onboarded install falls through to
  // Onboarding below instead, which owns its own vault-picking screen.
  if (!vault && hasOnboarded) {
    return (
      <div className="center picker">
        <h1>Notes</h1>
        <p className="muted">
          {vaultUnreadable
            ? UNREADABLE_VAULT
            : 'Choose a folder to use as your vault. Your notes stay as plain .md files inside it.'}
        </p>
        <button className="primary" onClick={() => void pick()}>
          Choose folder…
        </button>
      </div>
    )
  }

  /** '' when nothing is sliding. Shared by the sidebar's list and <main>, so
   *  both halves of the space move as one surface rather than as two panels
   *  that happen to animate at the same time. */
  const spaceSlideClass = spaceSlide
    ? `space-slide-${spaceSlide.phase}-${spaceSlide.dir > 0 ? 'next' : 'prev'}`
    : ''

  return (
    <>
      {!hasOnboarded && (
        <Onboarding
          vault={vault}
          activeSpaceFolder={space.folder}
          theme={resolveTheme(space.theme)}
          animationsEnabled={settings.animationsEnabled}
          noteFont={space.font}
          accent={space.accent}
          accentMode={space.accentMode}
          initialStep={onboardingResumeStep}
          onPickVault={pick}
          onOpenSpace={(folder) => openSpaceRef.current(folder)}
          onPickNoteFont={pickOnboardingFont}
          onPickAccent={pickOnboardingAccent}
          onPickAccentMode={pickOnboardingAccentMode}
          onFinished={(path, opts) => finishOnboarding(path, opts)}
          onDismissed={() => {
            setHasOnboarded(true)
            hasOnboardedRef.current = true // same eager update as the boot effect's
          }}
        />
      )}
      {splashActive && (
        <StartupSplash theme={resolveTheme(space.theme)} onFinished={() => setSplashActive(false)} />
      )}
      {vault && (
      // Settings → Sidebar → "Left or right": on the right, the row simply runs the other way.
      <div className={'flex h-full w-full' + (space.sidebarSide === 'right' ? ' flex-row-reverse' : '')}>
      <Sidebar
        collapseRef={collapseSidebarRef}
        spaceSlideClass={spaceSlideClass}
        vaultName={baseName(vault)}
        vaultPath={vault}
        tree={spaceTree}
        spaceUnreadable={spaceUnreadable}
        looseNotes={looseNotes}
        spaces={settings.spaces}
        activeSpaceFolder={space.folder}
        onSwitchSpace={(folder) => void switchSpace(folder)}
        inArchive={inArchive}
        archiveTop={archiveTree}
        onToggleArchive={() => void (inArchive ? leaveArchive() : openArchive())}
        archiveQuery={archiveQuery}
        onArchiveQuery={setArchiveQuery}
        archiveHits={archiveHits}
        archiveAlso={archiveAlso}
        onSearchArchive={(q) => {
          // The words move across: the archive's box takes them and the
          // sidebar's empties, so coming back out doesn't find a search
          // still standing over your notes.
          setArchiveQuery(q)
          setQuery('')
          void openArchive()
        }}
        spaceActions={spaceActions}
        workspace={workspace}
        openPath={openNotePath}
        settings={settings}
        onChangeSettings={(p) =>
          // A refused save says why (Windows pass 2026-12-11, check 1: a held settings file
          // dropped the look change with nothing on screen). A folder switch mid-save is not
          // the user's problem — the next folder's settings are already on their way.
          void changeSettingsAndSpace(p).catch((e) => {
            const why = cleanIpcError(e)
            if (!why.startsWith('vault changed')) flash(why || "Couldn't save that setting.")
          })
        }
        presets={presets}
        presetActions={presetActions}
        settingsJumpToSection={settingsJumpTo}
        onSettingsJumpHandled={() => setSettingsJumpTo(null)}
        query={query}
        onQuery={setQuery}
        deep={deep}
        onToggleDeep={() => setDeep((d) => !d)}
        allSpaces={allSpaces}
        onToggleAllSpaces={() => setAllSpaces((a) => !a)}
        searchHits={searchHits}
        searchContextLabel={searchContextLabel}
        onOpenSearchHit={openSearchResult}
        revealRef={revealRef}
        update={update}
        notesOnScreen={layout.panes}
        onGoToRecording={(note, rel) => void goToRecording(note, rel)}
        onRestoreRecovery={restoreRecovery}
        onPurgeRecovery={purgeRecovery}
        onTransferChanged={() => void loadPresets()}
        onTryIt={tryIt}
        actions={{
          onOpen: (p, newTab) => void openNote(p, newTab),
          onContext: openMenu,
          onMove: move,
          onDropFiles: dropFiles,
          onTogglePin: togglePin,
          onPinAt: pinInOrder,
          onTrash: trash,
          onRestore: (paths) => void putBack(paths),
          onNewNoteIn: (dir) => void newNote(dir),
          onNewFolderIn: (dir) => void newFolder(dir),
          onRename: (node) => void rename(node),
          onPickColor: pickColor,
          onNewNote: () => void newNote(''),
          onNewFolder: () => void newFolder(''),
          onArchive: (paths) => void archiveEntries(paths),
          onPutBack: (paths, at) => (at ? putBackMenu(paths, at.x, at.y) : void putBack(paths)),
          onAskArchive: (path, at) => askArchive(path, at.x, at.y),
          onRestoreFromBin: restoreFromBin,
          onRevealHeld: askReveal,
          onPurge: purge,
          onPickVault: () => void pick()
        }}
      />

      <main className={'space-vt-main flex min-w-0 flex-1 flex-col overflow-hidden ' + spaceSlideClass}>
        {/* The strip and the command row are ALWAYS on screen, empty or not.
            They're the app's fixed chrome: rows that appear when you open a
            second note would shove the text down mid-work, and the whole reason
            to reserve the space is that filling it moves nothing. */}
        <TabStrip
          tabs={stripTabs}
          panes={layout.panes}
          parked={layout.parked}
          active={openPath}
          // GO to the tab, which never closes another one — not `openNote`'s
          // sidebar rule, which replaces (and closes) the note you were on.
          onSelect={(p) => {
            applyLayout(showTab(layoutRef.current, p))
            if (p && !docsRef.current.has(p)) void loadDoc(p)
          }}
          onClose={closeNote}
          onReorder={(p, before) => {
            // A note that is not open yet (dragged from the sidebar, a search
            // hit, or a chip) opens first, then lands at the gap it was dropped
            // in. `moveTab` alone refuses anything that isn't already a tab.
            const l = layoutRef.current
            applyLayout(moveTab(l.tabs.includes(p) ? l : addTab(l, p), p, before))
            leaveIsland(p)
          }}
          // A tab dropped on the MIDDLE of another tab. The strip only offers
          // the gesture where the model can honour it, so this is never a
          // silent no-op — see TabStrip's `canSplitOnto`.
          onSplitWith={(target, dragged) => {
            applyLayout(splitWith(layoutRef.current, target, dragged))
            leaveIsland(dragged)
          }}
          // Notes sharing the screen share one tab (tabs/model.ts's
          // `stripGroups`). These three are what you can do to that tab.
          onMoveGroup={(before, members) => applyLayout(moveGroup(layoutRef.current, before, members))}
          // One piece of a joined tab dropped on another piece of the SAME one,
          // and the right-click "Move … left / right" on a piece.
          onMoveWithinSplit={(dragged, target) => applyLayout(moveWithinSplit(layoutRef.current, dragged, target))}
          onNudge={(p, dir) => applyLayout(nudgePane(layoutRef.current, p, dir))}
          onTakeOutOfSplit={(p) => applyLayout(takeOutOfSplit(layoutRef.current, p))}
          onUngroup={(p) => applyLayout(ungroupPanes(layoutRef.current, p))}
          onDragTab={(path) => setDrag(path === null ? null : { kind: 'tab', path })}
          onNewTab={() => applyLayout(newBlankTab(layoutRef.current))}
          isArchived={(p) => !!p && inArchiveFolder(p)}
          onArchive={(p) => archiveOpenNote(p)}
          onSaveAs={(p, mode) => openSaveAs(p, mode)}
          onPutBack={(p, x, y) => putBackMenu([p], x, y)}
          onEarlierVersions={(p) => setHistoryFor(p)}
          dragging={drag}
          // One island per space, and only once there is a vault to hold one —
          // during the splash and onboarding there is no space for it to belong
          // to, and an empty "Drag notes here" prompt would be the first thing a
          // new user saw.
          island={
            vault && space.showIsland ? (
              <Island
                name={islandName}
                notes={islandPaths}
                active={openPath}
                open={islandOpen}
                onToggle={() => setIslandOpen((o) => !o)}
                onRename={renameIsland}
                onOpen={openFromIsland}
                onRemove={removeFromIsland}
                onDropNotes={addToIsland}
              />
            ) : null
          }
          hidden={!!openPath && !space.pinTabs && focusedScrolledPastTop}
        />
        {/* Between the tabs and the format bar, on a line of its own. The tabs
            are which notes are open; this is where THE one you're in lives;
            the format bar below is what you can do to it — three different
            questions, and running them together (the path reading as part of
            the note's own links) is what made this confusing before.
            It appears and disappears with the SETTING, never with what's open:
            a bar that came and went per note would move the text under you. */}
        {space.showPath && (
          <PathBar
            path={openNotePath ?? ''}
            spaces={linkEnvBase.spaces}
            onReveal={(folder) => void reveal(folder)}
            hidden={!!openPath && !space.pinPath && focusedScrolledPastTop}
          />
        )}
        {layout.panes.length > 0 ? (
          <>
            <div className="flex min-h-0 flex-1">
              {layout.panes.map((p, i) => (
                // Keyed by position, not path: switching the note in a pane
                // must NOT remount CodeMirror (it swaps the document in place,
                // which is what keeps the cursor and undo history).
                <Fragment key={i}>
                  {/* Between the columns it resizes, so it can find them as its
                      own DOM siblings. Zero width, so inserting it changes none
                      of the fractions above. */}
                  {i > 0 && (
                    <PaneDivider
                      at={i}
                      onResize={onPaneResize}
                      onReset={onPaneResetSizes}
                      label={`Resize ${paneLabel(layout.panes[i - 1])} and ${paneLabel(p)}`}
                    />
                  )}
                  <NotePane
                  onEditBeside={editInItsApp}
                  chartBridge={chartBridge}
                  onChartBeside={() => chartBeside(p)}
                  onChartSingle={() => chartSingle(p)}
                  path={p}
                  size={paneWidths[i]}
                  archived={!!p && !isChartTab(p) && !inArchive && inArchiveFolder(p)}
                  onPutBack={(x, y) => putBackMenu([p], x, y)}
                  doc={docsRef.current.get(p) ?? ''}
                  version={versions[p] ?? 0}
                  numberFormat={settings.numberFormat}
                  createdAt={fileTimes[p]?.createdAt}
                  updatedAt={fileTimes[p]?.updatedAt}
                  showNoteInfo={space.showNoteInfo}
                  dateFormat={settings.dateFormat}
                  timezone={settings.timezone}
                  // A link resolves relative to the note it is written in, so
                  // each column gets the same vault with its own `path`.
                  env={{ ...linkEnvBase, blocks: linkBlocks, headings: linkHeadings, path: p }}
                  linkHandlers={linkHandlers}
                  linkIndex={linkIndex}
                  showLinks={space.showLinks}
                  pinLinks={space.pinLinks}
                  linksPosition={space.linksPosition}
                  pinNoteHeader={space.pinNoteHeader}
                  onScrollTopChange={i === layout.focus ? setFocusedScrolledPastTop : undefined}
                  markdownPro={settings.markdownPro}
                  // Which notes are RAW is a property of each note, so it sits
                  // in workspace.json beside its pin and its colour — not in the
                  // space, and not in React state that a reopen would forget.
                  raw={!!workspace.entries[p]?.rawView}
                  // Through `run` like every other updateEntry* call (pin,
                  // colour): a bare .then() drops a rejection on the floor, so
                  // a failed write left the button toggled in the UI with the
                  // flag never persisted and nothing said.
                  onToggleRaw={() =>
                    void run(async () =>
                      setWorkspace(
                        await window.api.updateEntry(p, { rawView: !workspace.entries[p]?.rawView })
                      )
                    )
                  }
                  // Beside `rawView` in the same sidecar, for the same reasons
                  // — and separate from it, because the two are usefully on at
                  // the same time (shared/workspace.ts's EntryMeta).
                  mediaSource={!!workspace.entries[p]?.mediaSource}
                  onToggleMediaSource={() =>
                    void run(async () =>
                      setWorkspace(
                        await window.api.updateEntry(p, {
                          mediaSource: !workspace.entries[p]?.mediaSource
                        })
                      )
                    )
                  }
                  onFollowLink={(target, how, heading) => void openLink(target, how, heading)}
                  onCreateLink={(dir, title, how) => void createFromLink(dir, title, how)}
                  onDragLink={(target) => setDrag(target ? { kind: 'tab', path: target } : null)}
                  onInspect={setInspect}
                  revealHeading={pendingHeading?.path === p ? pendingHeading.heading : null}
                  onRevealedHeading={() =>
                    setPendingHeading((cur) => (cur && cur.path === p ? null : cur))
                  }
                  revealEmbed={pendingEmbed?.path === p ? pendingEmbed.file : null}
                  revealEmbedAt={pendingEmbed?.path === p ? (pendingEmbed.at ?? null) : null}
                  onRevealedEmbed={() => setPendingEmbed((cur) => (cur && cur.path === p ? null : cur))}
                  revealText={pendingText?.path === p ? pendingText.text : null}
                  onRevealedText={() => setPendingText((cur) => (cur && cur.path === p ? null : cur))}
                  focused={i === layout.focus}
                  split={layout.panes.length > 1}
                  slots={space.toolbarSlots}
                  onSetSlot={(slot, id) => {
                    const next = [...space.toolbarSlots]
                    next[slot] = id
                    void changeSettings(withSpacePatch(settings, space.folder, { toolbarSlots: next }))
                  }}
                  // From the ref, not this render's `layout`: a press landing just after a rename,
                  // before the redraw, put the note's OLD path back (found 2026-11-22).
                  onFocus={() => {
                    const l = layoutRef.current
                    if (l.focus !== i) applyLayout({ ...l, focus: i })
                  }}
                  onDocChange={(text) => onDocChange(p, text)}
                  onRename={(title) => renameOpen(p, title)}
                  // Beside THIS column, not "the focused one": the button is in
                  // the row it belongs to, so it must not depend on the click
                  // having moved focus there first.
                  onSplit={() => applyLayout(splitBlank({ ...layoutRef.current, focus: i }))}
                  canSplit={canSplit}
                  onClosePane={() => closeNote(p)}
                  // Leftmost column has nothing to trade with; every other one
                  // can walk left a step at a time. Same op the drag performs
                  // when a column is dropped on its neighbour's middle.
                  onSwapLeft={i > 0 ? () => applyLayout(nudgePane(layoutRef.current, p, -1)) : undefined}
                  onSwapRight={
                    i < layout.panes.length - 1 ? () => applyLayout(nudgePane(layoutRef.current, p, 1)) : undefined
                  }
                  onReorder={(to) => applyLayout(movePane(layoutRef.current, i, to > i ? to + 1 : to))}
                  dragging={drag}
                  // …and only where the model really splits: a lone note with nothing
                  // else free to sit beside it (bug scan 2026-11-19, item 19) is refused.
                  edgeDrops={
                    (canSplit || layout.panes.includes(drag?.path ?? '')) &&
                    !!drag &&
                    splitAt(layout, drag.path, i + 1) !== layout
                  }
                  onDropTab={(zone) => {
                    const d = drag
                    setDrag(null)
                    if (!d) return
                    const l = layoutRef.current
                    applyLayout(
                      zone === 'center'
                        ? showInPane(l, d.path, i)
                        : splitAt(l, d.path, zone === 'left' ? i : i + 1)
                    )
                  }}
                  />
                </Fragment>
              ))}
            </div>
          </>
        ) : (
          <>
            {/* The command row with nothing to command: same shell, same height,
                so opening a note fills it instead of pushing the page down. */}
            <div className={ROW_CLASS + ' pointer-events-none opacity-40'} aria-hidden="true">
              <span className="min-w-0 flex-1" />
              <FormatToolbar viewRef={NO_VIEW} slots={space.toolbarSlots} onSetSlot={() => {}} />
              <span className="min-w-0 flex-1" />
            </div>
            <div
              // With nothing open there are no panes, so none of their drop
              // zones exist — a note dragged here from the sidebar, a search
              // hit or the island just opens. Same accent-edge idiom as a
              // pane's own zone, so it reads as the same kind of target.
              className="relative flex flex-1 items-center justify-center"
              onDragOver={(e) => {
                if (drag?.kind !== 'tab') return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                // A drop Chromium loses here still opens it (dragLeaveGuard.ts).
                const path = drag.path
                offerDrop(e.currentTarget, () => {
                  setDrag(null)
                  applyLayout(openTab(layoutRef.current, path))
                })
              }}
              onDrop={(e) => {
                const d = drag
                if (d?.kind !== 'tab') return
                e.preventDefault()
                setDrag(null)
                applyLayout(openTab(layoutRef.current, d.path))
              }}
            >
              {drag?.kind === 'tab' && (
                <div
                  className="pointer-events-none absolute inset-2 rounded-xl border-2 border-dashed border-brand-400"
                  aria-hidden="true"
                />
              )}
              <div className="pointer-events-none text-center">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-surface/70 text-brand-300 shadow-card">
                  <Icon name="doc" className="h-8 w-8" />
                </div>
                <p className="font-display text-xl text-ink-700">Pick a note, or start a new one</p>
                <p className="mt-1 text-sm text-ink-500">Your Markdown formats as you type.</p>
              </div>
            </div>
          </>
        )}
      </main>

      {/* Every `data-tip` in the app, in one place. Replaces the HTML `title`
          attribute, which went stale when a control was toggled while hovered,
          didn't always appear at all, and can't be styled. */}
      <Tooltip />

      {/* One card for every link in the window. It portals itself to
          document.body — the links strip has a transform and a backdrop blur,
          and either would make it the containing block for a fixed-position
          child, which is what put this card hundreds of pixels from the link it
          described. */}
      {inspect && <LinkInspector at={inspect} />}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items}
          heading={menu.heading}
          note={menu.note}
          onClose={() => setMenu(null)}
        />
      )}

      {/* The one colour picker, for whichever rows the sidebar asked about. It
          stays open while you drag in the square, so the sidebar recolours live
          under it — you are choosing against the real thing, not a preview. */}
      {colorFor && (
        <ColorPopover
          at={colorFor.at}
          value={workspace.entries[colorFor.paths[0]]?.color ?? ''}
          palette={space.colorPalette}
          inherited={((): { hex: string; from: string } | null => {
            const c = colorOf(workspace, colorFor.paths[0], space.colorInherit)
            return c && !c.own ? { hex: c.hex, from: c.from } : null
          })()}
          onPick={(hex) => setColor(colorFor.paths, hex)}
          onClear={() => {
            setColor(colorFor.paths, null)
            setColorFor(null)
          }}
          onSaveToPalette={(hex) =>
            void changeSettings(
              withSpacePatch(settings, space.folder, {
                // Oldest out when it's full, so "save" always saves rather than
                // silently doing nothing once you hit the cap.
                colorPalette: [...space.colorPalette, hex].slice(-PALETTE_MAX)
              })
            )
          }
          onClose={() => setColorFor(null)}
        />
      )}

      {/* The corner card announcing a new version. Mounted here, beside
          `.notice`, rather than in the sidebar: the sidebar's backdrop-filter
          makes it a containing block for fixed-position children, so anything
          pinned to the viewport has to live outside it (CLAUDE.md). */}
      {showUpdateToast && (
        <UpdateToast
          status={update}
          selfInstall={selfInstall}
          onOpenUpdates={() => setSettingsJumpTo('updates')}
          onDismiss={() => setUpdateDismissed(toastVersion)}
        />
      )}

      {/* MAC_UNSIGNED_WORKAROUND — offered once per finished macOS download.
          Goes when the app is signed and the .dmg stops tripping Gatekeeper. */}
      {verifyPrompt && (
        <div className="confirm-backdrop" onClick={() => setVerifyPrompt(null)}>
          <div
            className="prompt confirm"
            role="dialog"
            aria-modal="true"
            aria-label="Opening the new version"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="prompt-title">Notealise {verifyPrompt} is in your Downloads</div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-500">
              Drag it into Applications to replace this copy. macOS will ask you to confirm
              it again, the same way it did the first time.
            </p>
            <div className="prompt-actions">
              {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
              <button autoFocus onClick={() => setVerifyPrompt(null)}>
                I know what to do
              </button>
              <button
                onClick={() => {
                  void window.api.openExternal(MAC_INSTALL_GUIDE_URL)
                  setVerifyPrompt(null)
                }}
              >
                Show me the steps
              </button>
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div ref={noticeRef} className="notice">
          <span>{notice.text}</span>
          {notice.action && (
            <button
              type="button"
              className="notice-action"
              onClick={() => {
                notice.action?.run()
                setNotice(null)
              }}
            >
              {notice.action.label}
            </button>
          )}
        </div>
      )}

      <ClipEditorHost
        onReplaced={binReplacedRecording}
        onDiscard={(files) =>
          void window.api.trashEntries(files).then(async (ws) => {
            setWorkspace(ws)
            await loadTree()
          })
        }
      />

      {jumpOpen && (
        <JumpToNote
          key={jumpKey}
          closing={jumpClosing}
          onClosed={jumpClosed}
          notes={jumpNotes}
          deep={deep}
          onToggleDeep={() => setDeep((d) => !d)}
          allSpaces={allSpaces}
          onToggleAllSpaces={() => setAllSpaces((a) => !a)}
          onWantText={wantJumpText}
          activePath={openNotePath}
          onOpen={openJumpNote}
          onClose={closeJump}
        />
      )}
      {headingPop && (
        <HeadingJump
          key={headingPop.n}
          title={headingPop.title}
          rows={headingPop.rows}
          closing={headingPop.closing}
          onClosed={headingPopClosed}
          onClose={closeHeadingPop}
          onGo={(row) => {
            requestHeading(headingPop.path, lineAnchor(row.line)) // by line: see lineAnchor
            closeHeadingPop()
          }}
        />
      )}
      {keysPop && <Shortcuts key={keysPop.n} closing={keysPop.closing} onClosed={keysPopClosed} onClose={closeKeysPop} />}
      {historyFor && (
        <EarlierVersions
          key={historyFor}
          path={historyFor}
          env={historyEnv}
          title={stripMd(nameOf(historyFor))}
          dateFormat={settings.dateFormat}
          timezone={settings.timezone}
          readNow={readHistoryNow}
          replace={(next) => replaceNoteText(historyFor, next)}
          onRestored={(at) => {
            setHistoryFor(null)
            flash(
              `Restored the version from ${formatWhenShort(at, settings.dateFormat, settings.timezone)}. The text it replaced is in Earlier versions.`
            )
          }}
          onClose={() => setHistoryFor(null)}
        />
      )}
      {saveAs && (
        <SaveAs
          key={saveAs.path + saveAs.mode}
          path={saveAs.path}
          mode={saveAs.mode}
          readText={readSaveAsText}
          prepareFolder={prepareSaveAsFolder}
          format={saveChoice.current.format}
          look={saveChoice.current.look}
          paper={saveChoice.current.paper}
          timezone={settings.timezone}
          onChoose={(format, look, paper) => (saveChoice.current = { format, look, paper })}
          onDone={(r) => {
            setSaveAs(null)
            if ('saved' in r) flash(`Saved ${baseName(r.saved)}.`)
          }}
          onClose={() => setSaveAs(null)}
        />
      )}

      {mediaConfirm && (
        <div
          className={'confirm-backdrop' + (confirmClosing ? ' closing' : '')}
          onClick={() => closeMediaConfirm(true)}
        >
          <div
            className={'prompt confirm' + (confirmClosing ? ' closing' : '')}
            role="dialog"
            aria-modal="true"
            aria-label="Delete media?"
            onClick={(e) => e.stopPropagation()}
            onAnimationEnd={() => {
              // Fires for the entrance too, hence the guard.
              if (!confirmClosing) return
              setMediaConfirm(null)
              setConfirmClosing(false)
              setKeepAsking(true)
            }}
          >
            <div className="prompt-title">Delete media?</div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-500">
              {mediaConfirm.file
                ? 'It goes to the bin, so you can still get it back.'
                : 'It comes out of this note. Nothing on your computer changes.'}
            </p>
            {/* The one thing the dialog could not say until the app kept an
                index of which notes hold which photos: this file is somebody
                else's picture too, and deleting it here breaks it there. It
                doesn't block the delete — the bin is right there — but it must
                not happen silently. */}
            {alsoUsedBy.length > 0 && (
              <div className="confirm-warn">
                {/* Named, never counted. "3 other notes" tells you the size of
                    the problem and nothing about which notes have it — and you
                    cannot click what has not been named. */}
                {/* A voice note is a recording, not a picture (2026-10-13). */}
                {alsoUsedBy.length === 1
                  ? `It is also in this note, which will lose its ${mediaConfirm.file && kindForFilename(mediaConfirm.file) === 'audio' ? 'recording' : 'picture'}:`
                  : `It is also in these ${alsoUsedBy.length} notes, which will lose their ${mediaConfirm.file && kindForFilename(mediaConfirm.file) === 'audio' ? 'recording' : 'picture'}:`}
                <ul className="confirm-notes">
                  {alsoUsedBy.map((note) => (
                    <li key={note}>
                      <button
                        type="button"
                        data-tip="Go and look · Cmd/Ctrl-click to open in a new tab"
                        onClick={(e) => goToUse(note, e.metaKey || e.ctrlKey)}
                      >
                        {titleOf(note)}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {/* Same tick as Settings -> Spaces -> Delete space -> "and its saved
                look": an extra choice hanging off a destructive action, rather
                than the pill Switch, which is this app's vocabulary for a
                standing setting on a settings row.
                TWO of them, on one switch, because "never ask again" alone only
                shows the way OUT of being asked — the state you are actually in
                is left to be inferred from an empty box. Spelling out both sides
                is what makes it a choice rather than an opt-out. */}
            <div className="mt-3 flex flex-col items-start gap-0.5">
              <TickRow on={keepAsking} onClick={() => setKeepAsking(true)} label="Always ask" />
              <TickRow
                on={!keepAsking}
                onClick={() => setKeepAsking(false)}
                label="Never ask again"
              />
            </div>
            <div className="prompt-actions">
              {/* Focused on open, and the FIRST thing focused, for two reasons.
                  The editor still has focus at this point (selectEmbed called
                  view.focus()), and the backdrop only stops the mouse — so
                  without this, typing while the dialog is up lands in the note
                  behind it and moves the very offset Cancel restores to. And a
                  dialog that has to be answered should be answerable from the
                  keyboard, safe side first. */}
              {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
              <button autoFocus onClick={() => closeMediaConfirm(true)}>
                Cancel
              </button>
              <button className="danger" onClick={() => closeMediaConfirm(false)}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {closeAsk && (
        <div className="confirm-backdrop" onClick={() => !closeAsk.busy && setCloseAsk(null)}>
          <div
            className="prompt confirm"
            role="dialog"
            aria-modal="true"
            aria-label="Couldn’t save this change"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="prompt-title">Couldn’t save this change</div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-500" role={closeAsk.again ? 'alert' : undefined}>
              {closeAsk.again
                ? `${nameOf(closeAsk.path)} is still open in another program. Close it there, then try again.`
                : `Another program may have ${nameOf(closeAsk.path)} open. Close it there and try again, or close this tab and lose the change.`}
            </p>
            <div className="prompt-actions">
              {/* The safe answer takes the focus, so Enter can't throw the change away. */}
              {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
              <button autoFocus disabled={closeAsk.busy} onClick={() => void retryClose()}>
                {closeAsk.busy ? 'Trying…' : 'Try again'}
              </button>
              <button
                className="danger"
                disabled={closeAsk.busy}
                onClick={() => {
                  dropDocEdit(closeAsk.path)
                  setCloseAsk(null)
                  shutTab(closeAsk.path)
                }}
              >
                Close anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explains the holding pen before opening it. Not a warning dialog with a
          scary verb: nothing here is destructive, and the answer is almost
          always yes — it is a sentence of context attached to the one gesture
          that takes somebody out of the app and into a folder where the wrong
          instinct (tidy it up, drag it somewhere sensible) quietly breaks the
          restore. */}
      {revealAsk && (
        <div className="prompt-backdrop" onClick={() => setRevealAsk(null)}>
          <div
            className="prompt confirm"
            role="dialog"
            aria-modal="true"
            aria-label="Leave it where it is"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="prompt-title">Leave it where it is</div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-500">
              This opens a hidden <span className="font-mono">.mdnotes</span> folder the app keeps
              its deleted files in. Have a look, but don&rsquo;t move or rename it there —
              Restore goes looking for it by name.
            </p>
            {revealAsk.note && (
              <p className="confirm-warn">
                Try not to edit {titleOf(revealAsk.note)} until you&rsquo;ve put this back. Restore
                finds the spot by the words either side of where it sat, so rewriting that part
                lands it at the end of the note instead.
              </p>
            )}
            <div className="prompt-actions">
              {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
              <button autoFocus onClick={() => setRevealAsk(null)}>
                Cancel
              </button>
              <button
                className="primary"
                onClick={() => {
                  void window.api.revealInFolder(revealAsk.path)
                  setRevealAsk(null)
                }}
              >
                Show me the file
              </button>
            </div>
          </div>
        </div>
      )}

      {prompt && (
        // Closed by a click that BEGAN out here, not merely one that ended here.
        // Selecting the name to type over it is a drag, and a drag that leaves
        // the little box still fires its `click` on this backdrop — so
        // over-reaching by a few pixels while selecting cancelled the rename
        // (Reuben, 2026-09-20). The flag is set on the way down, where the
        // intent actually is.
        <div
          className="menu-backdrop"
          onMouseDown={(e) => {
            promptDownOutside.current = e.target === e.currentTarget
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && promptDownOutside.current) closePrompt(null)
          }}
        >
          <div className="prompt" onClick={(e) => e.stopPropagation()}>
            <div className="prompt-title">{prompt.title}</div>
            {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
            <input
              autoFocus
              // The whole name starts highlighted, so typing (or Backspace) replaces it
              // — every time the box opens, even for a note renamed before (Reuben, 2026-11-22).
              onFocus={(e) => e.currentTarget.select()}
              value={prompt.value}
              onChange={(e) => setPrompt({ ...prompt, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') closePrompt(prompt.value)
                if (e.key === 'Escape') closePrompt(null)
              }}
            />
            <div className="prompt-actions">
              <button onClick={() => closePrompt(null)}>Cancel</button>
              <button className="primary" onClick={() => closePrompt(prompt.value)}>
                OK
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
      )}
    </>
  )
}
