import { lineOfEmbed } from '../../../shared/attachments'
import { playMomentHere } from './momentLink'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history } from '@codemirror/commands'
import { baseExtensions, historyBox } from './extensions'
import { applyColor, clearColor } from './colorCommands'
import { SelectionToolbar } from './SelectionToolbar'
import { chartsField } from './chartsField'
import { setLinkEnv, type LinkEnv, type LinkHandlers } from './linkEnv'
import { selectionIsEmbed } from './attachSelect'
import { isDotPick } from './blockPick'
import { isRaw, rawViewOf } from './rawView'
import { separateBlocks } from './separateBlocks'
import { mediaSourceOf } from './mediaSource'
import type { Layer } from './palette'
import { blockIdOf, blockLineOf } from '../../../shared/blocks'
import { scanLinks } from '../../../shared/links'
import { findHeading, linkTargets, targetAtLine } from './blockIds'
import { lineOfAnchor } from '../headingMatch'
import { flashLines } from './blockFlash'
import { relinkClosed, relinkOpen } from './relink'
import { openTogglesAround } from './toggleList'
import { insideTag } from './searchHidden'

/** Where `words` first appear in the note's own text — any case, skipping a
 *  match inside a hidden tag (`<mark class=…>`, `<details>`) — or null. */
function findVisibleText(state: EditorState, words: string): number | null {
  const hay = state.doc.toString().toLowerCase()
  const needle = words.toLowerCase()
  if (!needle) return null
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
    if (!insideTag(state, i, i + needle.length)) return i
  }
  return null
}

interface Props {
  /** vault-relative path of the open note (identity for cursor/scroll memory) */
  path: string
  /** the note's content; only read when `version` changes (open / external reload) */
  doc: string
  /** bump to push a new `doc` into the view (open a note, external change) */
  version: number
  onDocChange: (text: string) => void
  /** set to the live EditorView so the top toolbar can act on it */
  editorRef?: React.MutableRefObject<EditorView | null>
  /** what the editor knows about the vault, for resolving `[[links]]` */
  env: LinkEnv
  /** what a clicked or dragged link does. Captured once; kept fresh through a ref. */
  linkHandlers: LinkHandlers
  /** scroll to this heading once the document has landed, then forget it —
   *  what `[[Note#Heading]]` does after the note opens */
  revealHeading?: string | null
  /** told once the jump above has landed, so the one who asked can let go of the
   *  request. Without it the request outlived its jump and fired again every time
   *  the note came back on screen. */
  onRevealedHeading?: () => void
  /** vault path of a photo/video: scroll to the line embedding it. The
   *  delete dialog's "go and look at that note" jump. */
  revealEmbed?: string | null
  /** with revealEmbed: play that voice note from here, in seconds (a link to a moment) */
  revealEmbedAt?: number | null
  /** told once that jump has landed, so the request can be let go (as
   *  `onRevealedHeading` does for a heading) — left standing it fired again every
   *  time the note came back on screen */
  onRevealedEmbed?: () => void
  /** words to find and show — a "Search notes" result was clicked. The first
   *  place they appear in the note's text (not inside its hidden colour or
   *  toggle tags) is selected, any shut toggle around it is opened, and it is
   *  scrolled to (Reuben, 2026-10-29). */
  revealText?: string | null
  /** told once that jump has landed, like `onRevealedEmbed` */
  onRevealedText?: () => void
  /** the eye button: print each photo/video's own source under it, leaving the
   *  rest of the note formatted. Independent of `raw` — see mediaSource.ts. */
  mediaSource?: boolean
  /** Markdown pro: show this note as raw Markdown — every syntax mark visible,
   *  tables and maths as their source. Styling is untouched either way. */
  raw?: boolean
}

/** Is the selection wholly inside one `[[link]]`? */
function insideWikiLink(state: EditorState): boolean {
  const { from, to } = state.selection.main
  const line = state.doc.lineAt(from)
  if (to > line.to) return false
  return scanLinks(line.text, line.from).some((l) => from >= l.from && to <= l.to)
}

interface Saved {
  anchor: number
  head: number
  scrollTop: number
}
// Per-path cursor + scroll memory, so returning to a note lands where you left off.
const perPath = new Map<string, Saved>()

const clamp = (n: number, max: number): number => Math.max(0, Math.min(n, max))
const snapshot = (view: EditorView): Saved => {
  const s = view.state.selection.main
  return { anchor: s.anchor, head: s.head, scrollTop: view.scrollDOM.scrollTop }
}

interface TbState {
  left: number
  top: number
}

/** How long the selection has to sit still before the colour bar appears.
 *
 *  It used to appear on the very first selected character, which meant it
 *  followed the pointer across a drag-select and flashed on every Shift+Arrow —
 *  a panel jumping about over the words you are trying to look at. Reuben,
 *  2026-09-05: "add a slight natural delay ... like when your cursor stops
 *  moving or when you let go of the selection click".
 *
 *  So there are two triggers, and they are different lengths on purpose:
 *  releasing the mouse is a deliberate "I have finished choosing" and gets the
 *  short one, while a selection still being extended (keyboard, or the pointer
 *  mid-drag) has to go quiet for the long one. Both are debounced — each
 *  further change restarts the clock, which is what makes it read as "when you
 *  stop" rather than "220ms after you start". */
const SETTLE_MS = 220
const RELEASE_MS = 60

// The single most common CM6-in-React bug is recreating the EditorView when the
// content changes, which jumps the cursor. So: create the view ONCE (empty deps),
// and switch notes by dispatching a full-document replace — never a remount.
export function CodeEditor({
  path,
  doc,
  version,
  onDocChange,
  editorRef,
  env,
  linkHandlers,
  revealHeading,
  onRevealedHeading,
  revealEmbed,
  revealEmbedAt,
  onRevealedEmbed,
  revealText,
  onRevealedText,
  raw,
  mediaSource
}: Props): React.JSX.Element {
  const container = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onDocChange)
  onChangeRef.current = onDocChange
  const onRevealedRef = useRef(onRevealedHeading)
  onRevealedRef.current = onRevealedHeading
  const onRevealedEmbedRef = useRef(onRevealedEmbed)
  onRevealedEmbedRef.current = onRevealedEmbed
  const onRevealedTextRef = useRef(onRevealedText)
  onRevealedTextRef.current = onRevealedText
  const docRef = useRef(doc)
  docRef.current = doc
  // Read once, at construction. The effect below owns every change after that.
  const rawRef = useRef(raw)
  rawRef.current = raw
  const mediaSourceRef = useRef(mediaSource)
  mediaSourceRef.current = mediaSource
  // Same reason as onChangeRef above: the view is built once, so the handlers it
  // captures must be a stable box whose contents we keep current, not the
  // functions themselves (which are new on every App render).
  const linksRef = useRef<LinkHandlers | null>(linkHandlers)
  linksRef.current = linkHandlers
  const envRef = useRef(env)
  envRef.current = env
  const prevPath = useRef<string | null>(null)
  const programmatic = useRef(false) // true while we replace the doc ourselves

  const [tb, setTb] = useState<TbState | null>(null)
  // `refreshToolbar` is built once (empty deps) and called from the update
  // listener inside a view that is also built once, so anything it needs to
  // read has to be a ref — a captured `tb` would be the value from first paint
  // forever.
  const tbRef = useRef<TbState | null>(null)
  tbRef.current = tb
  /** true between pointerdown and pointerup anywhere — i.e. a drag-select is
   *  still in progress and the selection is not finished being made. */
  const dragSelecting = useRef(false)
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Stable, because `refreshToolbar` below is built once and calls it.
  const cancelSettle = useCallback((): void => {
    if (settle.current) clearTimeout(settle.current)
    settle.current = null
  }, [])
  /** Take the panel down and abandon any pending appearance. */
  const hideToolbar = useCallback((): void => {
    cancelSettle()
    setTb(null)
  }, [cancelSettle])

  // Position the selection toolbar over the current selection (or hide it).
  const refreshToolbar = useCallback((view: EditorView, now = false): void => {
    const sel = view.state.selection.main
    const box = container.current
    // A selected EMBED is not selected text: the grip selects a photo or video
    // as one object (attachSelect), and offering to bold or highlight it makes
    // no sense. Its own affordance is the ring plus Backspace. Nor is a
    // selection inside a `[[link]]` — a link takes no colour (Reuben,
    // 2026-09-29), so a colour bar there would offer what can't happen.
    // Nor is a block picked by its six dots (or Cmd/Ctrl-click): a pick is a whole block to move or
    // delete, and the bar over it covered the block above and its dots (2026-11-07).
    if (sel.empty || !box || selectionIsEmbed(view.state) || insideWikiLink(view.state) || isDotPick(view.state)) {
      cancelSettle()
      setTb(null)
      return
    }
    const a = view.coordsAtPos(sel.from)
    const b = view.coordsAtPos(sel.to)
    if (!a || !b) {
      cancelSettle()
      setTb(null)
      return
    }
    const rect = box.getBoundingClientRect()
    // The bar's measured width (swatch row, 2026-11-03). It was 260 until the colour row grew, so
    // a selection near the right edge pushed the bar off the window.
    const width = 353
    const height = 40
    const centerX = (Math.min(a.left, b.left) + Math.max(a.right, b.right)) / 2
    // A split column can be narrower than the bar (320px at its smallest): then the
    // bar keeps its right end at the column's right edge and reaches left over the
    // next column, staying inside the window (2026-11-03).
    const room = rect.width >= width + 12
    const minLeft = room ? 6 : 6 - rect.left
    const maxLeft = (room ? rect.width : Math.min(rect.width, window.innerWidth - rect.left)) - width - 6
    const left = Math.max(minLeft, Math.min(centerX - rect.left - width / 2, maxLeft))
    const above = a.top - rect.top - height - 8
    const top = above < 4 ? b.bottom - rect.top + 8 : above // flip below if no room
    const at = { left, top }

    // Mid-drag: stay away entirely. The panel would otherwise be chasing the
    // pointer across the very text being selected.
    if (dragSelecting.current) {
      cancelSettle()
      setTb(null)
      return
    }
    // Already up: follow the selection with no delay. The wait is about not
    // INTERRUPTING; once the panel is on screen, lagging behind the text it is
    // pointing at is just wrong.
    if (tbRef.current) {
      cancelSettle()
      setTb(at)
      return
    }
    cancelSettle()
    // `now` is the release path: the wait it already served was RELEASE_MS, and
    // stacking SETTLE_MS on top of that is what made "let go and it appears"
    // feel like "let go, wait, and it appears".
    if (now) {
      setTb(at)
      return
    }
    settle.current = setTimeout(() => {
      settle.current = null
      setTb(at)
    }, SETTLE_MS)
  }, [cancelSettle])

  // Pointer state is tracked on the window, not the editor: a drag-select
  // very often ends with the pointer outside the pane it started in (past the
  // last line, or over the sidebar), and a `mouseup` bound to the editor never
  // hears about that — leaving `dragSelecting` stuck true and the toolbar
  // permanently suppressed.
  useEffect(() => {
    const down = (e: PointerEvent): void => {
      if (e.button !== 0) return
      // `view.dom`, NOT the `.cm-host` container — the toolbar is a child of
      // the container, so testing against that would treat a click on a swatch
      // as the start of a new drag-select and unmount the panel from under the
      // pointer before the click could land on it.
      const view = viewRef.current
      if (!view || !view.dom.contains(e.target as Node)) return
      dragSelecting.current = true
      cancelSettle()
      setTb(null)
    }
    const up = (): void => {
      if (!dragSelecting.current) return
      dragSelecting.current = false
      const view = viewRef.current
      if (!view) return
      // Let CodeMirror commit the selection this release finishes before
      // measuring it — on mouseup the state has not been updated yet.
      cancelSettle()
      settle.current = setTimeout(() => {
        settle.current = null
        refreshToolbar(view, true)
      }, RELEASE_MS)
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      cancelSettle()
    }
  }, [refreshToolbar, cancelSettle])

  // Markdown pro lives in a Compartment because the view is created ONCE (the
  // effect below has empty deps, so the editor is never torn down and rebuilt
  // when a prop changes). A compartment is CodeMirror's way to swap one
  // extension in an existing state, and reconfiguring produces a transaction the
  // decoration builders can see — which is how they know to redraw.
  const rawBox = useRef(new Compartment())
  const mediaSourceBox = useRef(new Compartment())

  useEffect(() => {
    const view = new EditorView({
      parent: host.current as HTMLElement,
      state: EditorState.create({
        doc: docRef.current,
        extensions: [
          ...baseExtensions(linksRef),
          rawBox.current.of(rawViewOf(!!rawRef.current)),
          mediaSourceBox.current.of(mediaSourceOf(!!mediaSourceRef.current)),
          EditorView.updateListener.of((u) => {
            // While a link is being re-pointed (relink.ts) the text holds a
            // half-made link, which must never be saved — not by the autosave,
            // and not into the note you leave if you switch notes mid-choice.
            // What is passed on is the text as it stands when the choice ends.
            const saveable = !relinkOpen(u.state) && (u.docChanged || relinkClosed(u.startState, u.state))
            if (saveable && !programmatic.current) onChangeRef.current(u.state.doc.toString())
            if (u.selectionSet || u.docChanged || u.geometryChanged) refreshToolbar(u.view)
          })
        ]
      })
    })
    viewRef.current = view
    if (editorRef) editorRef.current = view
    view.dispatch({ effects: setLinkEnv.of(envRef.current) })
    prevPath.current = path
    const saved = perPath.get(path)
    if (saved) {
      const len = view.state.doc.length
      view.dispatch({ selection: { anchor: clamp(saved.anchor, len), head: clamp(saved.head, len) } })
      view.scrollDOM.scrollTop = saved.scrollTop
    }
    view.focus()
    return () => {
      if (prevPath.current) perPath.set(prevPath.current, snapshot(view))
      view.destroy()
      viewRef.current = null
      if (editorRef) editorRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Toggling raw view. Reconfiguring rather than recreating keeps the cursor,
  // the scroll position, the undo history and the open document exactly as they
  // were — flipping the switch is meant to be a way of LOOKING at the note, not
  // a way of reopening it.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: rawBox.current.reconfigure(rawViewOf(!!raw)) })
  }, [raw])

  // Same again for the eye. Two compartments rather than one holding both, so
  // flipping either can't force the other's decorations to rebuild.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: mediaSourceBox.current.reconfigure(mediaSourceOf(!!mediaSource))
    })
  }, [mediaSource])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const next = docRef.current
    // The editor's text always ends its lines with \n; a Windows note read from disk
    // may use \r\n. Compared raw they never match, so any reload of an unchanged
    // note threw away the undo history and put the cursor back at the top.
    if (prevPath.current === path && view.state.doc.toString() === next.replace(/\r\n?/g, '\n')) return

    const switching = prevPath.current !== null && prevPath.current !== path
    if (switching) perPath.set(prevPath.current as string, snapshot(view))
    const saved = switching ? perPath.get(path) : null
    // The SAME note with new text — the app rewrote its links for a rename, a
    // block was dropped into it, or it changed on disk. Only the lines that differ
    // are replaced, so the cursor and the scroll stay where you were; replacing
    // the whole text put both back at the top of a note you were working in (bug
    // scan 2026-11-19, item 13).
    const same = prevPath.current === path
    const keptScroll = view.scrollDOM.scrollTop

    programmatic.current = true
    if (same) {
      const cur = view.state.doc.toString()
      const want = next.replace(/\r\n?/g, '\n')
      let head = 0
      while (head < cur.length && head < want.length && cur[head] === want[head]) head++
      let tail = 0
      while (tail < Math.min(cur.length, want.length) - head && cur[cur.length - 1 - tail] === want[want.length - 1 - tail]) tail++
      view.dispatch({ changes: { from: head, to: cur.length - tail, insert: want.slice(head, want.length - tail) } })
    } else
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: next },
        selection: saved
          ? { anchor: clamp(saved.anchor, next.length), head: clamp(saved.head, next.length) }
          : { anchor: 0 }
      })
    // Throw the undo history away, because it describes a document that is no
    // longer in this editor. Without it, Cmd+Z in the note you have just opened
    // reached back past the swap and pulled the PREVIOUS note's text in — and
    // the autosave wrote that into the new note's file (Reuben's call,
    // 2026-09-19: undo starts fresh in each note). The same is true of a note
    // reloaded because it changed on disk: your old edits no longer describe
    // what is on screen, so undoing them would put back text nothing wrote.
    // Emptying the compartment REMOVES the history field, so putting it back
    // re-runs its initialiser — reconfiguring it with a second `history()`
    // leaves the existing field, and its contents, exactly where they were.
    view.dispatch({ effects: historyBox.reconfigure([]) })
    view.dispatch({ effects: historyBox.reconfigure(history()) })
    programmatic.current = false
    // Blocks stuck together on one line — two voice notes, or words typed onto a voice note's
    // line — go back on their own lines as the note opens, and that is saved (separateBlocks.ts,
    // Reuben 2026-11-08). One change covering only the lines that differ, so the cursor and the
    // scroll stay put, and kept out of Undo: there is nothing of yours to take back.
    const opened = view.state.doc.toString()
    const separated = separateBlocks(opened)
    if (separated !== null) {
      let head = 0
      while (head < opened.length && opened[head] === separated[head]) head++
      let tail = 0
      while (tail < Math.min(opened.length, separated.length) - head && opened[opened.length - 1 - tail] === separated[separated.length - 1 - tail]) tail++
      view.dispatch({
        changes: { from: head, to: opened.length - tail, insert: separated.slice(head, separated.length - tail) },
        annotations: Transaction.addToHistory.of(false)
      })
    }
    view.scrollDOM.scrollTop = saved ? saved.scrollTop : same ? keptScroll : 0
    prevPath.current = path
    hideToolbar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, version])

  // Push the vault's shape into the editor whenever it changes. This is what
  // makes a `[[link]]` stop looking unwritten the moment its note exists — the
  // decorations only recompute on a transaction, so without this the link would
  // stay dashed until the user happened to type (CLAUDE.md's bug-class 1).
  useEffect(() => {
    viewRef.current?.dispatch({ effects: setLinkEnv.of(env) })
  }, [env])

  // `[[Note#Heading]]` and `[[Note#^k3x9]]`: the note opens first and the
  // heading or block is found second. Keyed on `version` as well, because the
  // document arrives in a separate effect and searching it before it lands
  // finds nothing.
  useEffect(() => {
    const view = viewRef.current
    if (!view || !revealHeading) return
    const doc = view.state.doc
    let found: number | null = null
    const id = blockIdOf(revealHeading)
    const byLine = lineOfAnchor(revealHeading) // Go to a heading
    if (byLine !== null) {
      found = byLine <= doc.lines ? byLine : null
    } else if (id) {
      found = blockLineOf(doc.toString(), id)
    } else {
      // By its words, or by the path of headings above it when another heading
      // shares them (`findHeading`). Read from the syntax tree, so a `# comment`
      // line inside a code block is never taken for a heading.
      found = findHeading(linkTargets(view.state), revealHeading)?.line ?? null
    }
    // Not there: the note is open and the cursor is at the top, which is where
    // it would have been anyway. Silently landing at the start beats an error
    // about a heading the user can simply see isn't there.
    if (found === null) return
    // A heading inside a closed toggle is opened to, as Find does — the caret went into hidden lines
    // (bug scan 2026-12-11, item 10). Opening edits only the toggle's own line, so `found` still holds.
    openTogglesAround(view, doc.line(found).from)
    const line = view.state.doc.line(found)
    const end = view.state.doc.line(targetAtLine(view.state, found)?.endLine ?? found)
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 24 }),
      // `select`, so cursorSnap moves it past a list item's hidden bullet
      userEvent: 'select'
    })
    flashLines(view, line.from, end.from)
    view.focus()
    // Landed: the request has done its job. Only now — a heading not found yet may
    // simply be a document that hasn't arrived (see the `version` key above).
    onRevealedRef.current?.()
  }, [revealHeading, path, version])

  // "Show me where this picture is." Same shape as the heading jump above,
  // including the `version` key: the document lands in its own effect, and
  // searching before it arrives finds nothing.
  useEffect(() => {
    const view = viewRef.current
    if (!view || !revealEmbed) return
    // A link to a moment: scroll to the voice note and play it from there
    // (momentLink.ts). Not found yet may be a document still arriving.
    if (revealEmbedAt != null) {
      if (!playMomentHere(view, revealEmbed, revealEmbedAt)) return
      onRevealedEmbedRef.current?.()
      return
    }
    const n = lineOfEmbed(view.state.doc.toString(), path, revealEmbed)
    if (!n) return // not in this note (any more) — leave the cursor where it is
    const line = view.state.doc.line(n)
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 24 })
    })
    view.focus()
    // Landed: the request has done its job.
    onRevealedEmbedRef.current?.()
  }, [revealEmbed, revealEmbedAt, path, version])

  // "Show me where those words are" — a "Search notes" result. Same shape as the
  // two jumps above, including the `version` key (the text lands in its own effect).
  useEffect(() => {
    const view = viewRef.current
    if (!view || !revealText) return
    const at = findVisibleText(view.state, revealText)
    if (at === null) return // not in this note's text (a title match) — leave the cursor
    const opened = openTogglesAround(view, at)
    const from = opened ? findVisibleText(view.state, revealText) ?? at : at
    // Words inside a chart are behind its card, so the search lands on the card, picked.
    const chart = isRaw(view.state) ? undefined : view.state.field(chartsField, false)?.find((c) => from >= c.from && from < c.to)
    view.dispatch({
      selection: chart ? { anchor: chart.from, head: chart.to } : { anchor: from, head: from + revealText.length },
      effects: EditorView.scrollIntoView(from, { y: 'center' })
    })
    flashLines(view, view.state.doc.lineAt(from).from, view.state.doc.lineAt(from).from)
    view.focus()
    onRevealedTextRef.current?.()
  }, [revealText, path, version])

  // Escape dismisses the toolbar (selection stays; reselecting shows it again).
  useEffect(() => {
    if (!tb) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') hideToolbar()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tb, hideToolbar])

  const pick = (layer: Layer, name: string): void => {
    if (viewRef.current) applyColor(viewRef.current, layer, name)
  }
  const clear = (): void => {
    if (viewRef.current) clearColor(viewRef.current)
  }

  return (
    <div className="cm-host" ref={container}>
      <div className="cm-mount" ref={host} />
      {tb && <SelectionToolbar left={tb.left} top={tb.top} onPick={pick} onClear={clear} />}
    </div>
  )
}
