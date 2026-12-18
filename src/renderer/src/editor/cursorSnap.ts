import { Prec, type EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { Decoration, EditorView, keymap, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { hiddenRunEnd, livePreviewHidden } from './livePreview'
import { isRaw } from './rawView'
import { splitMarker } from './formatModel'
import { tagStartOf } from './blockTags'

// Keep the cursor on the VISIBLE side of hidden markup (Reuben, 2026-09-25:
// "never show the code… it should always not glitch like this").
//
// A hidden mark is invisible but still takes a position, so a cursor can sit on
// either side of it and look identical. Measured in the real app, two spots put
// you on the wrong side:
//
//   - clicking at the far end of a line, or pressing End, left the cursor
//     BEFORE a hidden `</u>` / `]]` / `</mark>` that ends it — so Enter carried
//     that closing mark down onto the next line, where it showed as raw text;
//   - Home on a quote, bullet or checklist line left it BEFORE the hidden `> ` /
//     `- ` — so the next letter typed broke the marker and it showed.
//
// Both are fixed by moving the cursor across the hidden run when it lands there
// by a click or a jump — never while you arrow left through the words.

/** Where a line's text starts, past its hidden block marker; null if its
 *  marker is visible or absent. Only a bullet's dot and a checkbox still hide
 *  their marker on the line you're on — a heading's `#` and a quote's `>` show
 *  there since 2026-09-27, so a click or Home before them must be able to land
 *  in front of them (to delete them). A numbered list's `1. ` is plain text. */
function textStart(lineText: string): number | null {
  const { indent, marker } = splitMarker(lineText)
  if (!marker || !/^[-*+] /.test(marker)) return null
  return indent.length + marker.length
}

/** Does a link or image END the line at `end`? */
function linkEndsLine(state: EditorState, end: number): boolean {
  for (let n = syntaxTree(state).resolveInner(end, -1); n; n = n.parent as typeof n) {
    if ((n.name === 'Link' || n.name === 'Image') && n.to === end) return true
    if (!n.parent) return false
  }
  return false
}

/** Where the run of marks in `hidden` that covers `pos` ends (`pos` if none) —
 *  hiddenRunEnd, over a given set rather than the one on screen now. */
function runEndIn(hidden: DecorationSet, pos: number): number {
  let end = pos
  let grew = true
  while (grew) {
    grew = false
    hidden.between(end, end + 1, (from, to) => {
      if (from <= end && to > end) {
        end = to
        grew = true
        return false
      }
      return undefined
    })
  }
  return end
}

const snap = ViewPlugin.fromClass(
  class {
    /** The marks that were hidden as of the last update — what you SAW when you clicked.
     *  A click that lands inside bold, code, a link… reveals that span's marks before
     *  this plugin runs (livePreview updates first), so the screen's set no longer shows
     *  the closing `**` as hidden, and a click in the empty space right of the line
     *  stayed before it: Enter then carried it down (safety net, 2026-12-16). */
    seen: DecorationSet = Decoration.none
    /** Where the last mouse press was, across the window — a click is only moved to the
     *  line's end when it was in the empty space PAST the text, never on a letter: a
     *  click on the last letter of bold words keeps you typing in bold. */
    downX = -Infinity

    constructor(view: EditorView) {
      this.seen = livePreviewHidden(view)
    }

    update(u: ViewUpdate): void {
      const before = this.seen.map(u.changes)
      this.seen = livePreviewHidden(u.view)
      if (!u.selectionSet || isRaw(u.state)) return
      const tr = u.transactions.find((t) => t.isUserEvent('select'))
      if (!tr) return
      const sel = u.state.selection.main
      if (u.state.selection.ranges.length !== 1) return
      if (!sel.empty) {
        // A click in the empty space right of a line ending in a web link can come
        // back from CodeMirror as a one-letter selection OF the link's hidden `](`
        // (measured 2026-12-18) — and Enter then deleted it. A pointer selection that
        // holds only marks hidden when you clicked, running to the line's end, is
        // that click: put the cursor at the end of the line.
        if (!tr.isUserEvent('select.pointer')) return
        const line = u.state.doc.lineAt(sel.from)
        const end = tagStartOf(u.state, line.from, line.text) ?? line.to
        if (sel.to > end || runEndIn(before, sel.from) < end) return
        const view = u.view
        const { anchor, head } = sel
        queueMicrotask(() => {
          const now = view.state.selection.main
          if (now.anchor !== anchor || now.head !== head || !this.pastText(view, sel.from)) return
          view.dispatch({ selection: { anchor: end } })
        })
        return
      }
      const pos = sel.head
      const was = u.startState.selection.main.head
      const doc = u.state.doc
      const line = doc.lineAt(pos)
      const leftward = was > pos && doc.lineAt(was).number === line.number && !tr.isUserEvent('select.pointer')
      let to: number | null = null
      let onlyPast = false
      // A block's hidden link tag (` ^k3x9`, blockIds.ts) must go on ENDING the
      // line, so as far as the cursor is concerned the line ends where it starts.
      const tagAt = tagStartOf(u.state, line.from, line.text)
      const end = tagAt ?? line.to

      // Before the hidden block marker at the start of the line.
      const start = textStart(line.text)
      if (tagAt !== null && pos > tagAt) {
        // In or past the tag — a click at the line's far end, End, arrowing
        // up or down into it, or Left from the line below: back to where it
        // starts. (Right from there is `rightPastTag` below; End and Right both
        // arrive here at the line's end and can't be told apart.)
        to = tagAt
      } else if (start !== null && pos < line.from + start) {
        // Arrowing left out of the text: go on to the previous line, as if the
        // marker weren't there — otherwise you could never leave the line.
        to = leftward && line.number > 1 ? line.from - 1 : line.from + start
      } else if (!leftward && pos < end && hiddenRunEnd(u.view, pos) >= end) {
        // Before hidden marks that run to the end of the line (or to its tag).
        to = end
      } else if (tr.isUserEvent('select.pointer') && pos < end && runEndIn(before, pos) >= end) {
        // A click before marks that were hidden when you clicked (they show now,
        // because the cursor landed inside them) — same answer: the line's end,
        // if the click was in the empty space past the text.
        to = end
        onlyPast = true
      }
      if (to === null || to === pos) return
      const view = u.view
      // An update may not dispatch; do it straight after.
      queueMicrotask(() => {
        if (view.state.selection.main.head !== pos || (onlyPast && !this.pastText(view, pos))) return
        view.dispatch({ selection: { anchor: to! } })
      })
    }

    /** Was the last press to the right of the text that ends at `pos`? (Read after the
     *  update, where reading the layout is allowed.) */
    pastText(view: EditorView, pos: number): boolean {
      const at = view.coordsAtPos(pos, -1)
      return !!at && this.downX > at.right + 1
    }
  },
  {
    eventHandlers: {
      mousedown(e: MouseEvent) {
        this.downX = e.clientX
      }
    }
  }
)

/** Enter just before hidden marks that end the line (typing "under" inside a
 *  `<u>` and pressing Enter): start the new line AFTER them, so the closing mark
 *  stays with its opening one instead of dropping onto the next line. */
const enterPastMarks = Prec.high(
  keymap.of([
    {
      key: 'Enter',
      run: (view: EditorView): boolean => {
        if (isRaw(view.state)) return false
        const sel = view.state.selection
        if (sel.ranges.length !== 1 || !sel.main.empty) return false
        const pos = sel.main.head
        const line = view.state.doc.lineAt(pos)
        if (pos < line.to && hiddenRunEnd(view, pos) === line.to) {
          view.dispatch({ selection: { anchor: line.to } })
        }
        return false // on to the normal Enter, now from the right spot
      }
    }
  ])
)

/** Home (and the Mac's Cmd+Left) on a bullet or checklist line: land where the
 *  words start, after the hidden `- ` / `- [ ] `. Left to `snap` above, the jump
 *  to the line's very start read as "arrowing left out of the text" and the
 *  cursor went up to the previous line (found on Windows 2026-09-28, where Home
 *  is how you move along a line). Only a jump that would land inside the hidden
 *  marker is redirected, so Home on a wrapped line's later rows is untouched. */
const homeToText = (view: EditorView): boolean => {
  if (isRaw(view.state)) return false
  const sel = view.state.selection
  if (sel.ranges.length !== 1 || !sel.main.empty) return false
  const line = view.state.doc.lineAt(sel.main.head)
  const start = textStart(line.text)
  if (start === null) return false
  if (view.moveToLineBoundary(sel.main, false).head >= line.from + start) return false
  view.dispatch({ selection: { anchor: line.from + start }, scrollIntoView: true, userEvent: 'select' })
  return true
}

const lineStartKeys = Prec.high(
  keymap.of([
    { key: 'Home', run: homeToText },
    { mac: 'Cmd-ArrowLeft', run: homeToText }
  ])
)

/** Joining a line onto one that ends in a block's hidden tag — Backspace at
 *  the start of the line below, or Delete just before the tag. Left to the
 *  normal keys, the tag would be glued to the words that followed it
 *  (`energy. ^k3x9Next`), stop being a tag and show up as text, and every link
 *  to that block would break. Instead the lines join and the tag moves to the
 *  end of the joined line, where it still ends the block. */
function joinKeepingTag(view: EditorView, forward: boolean): boolean {
  if (isRaw(view.state)) return false
  const sel = view.state.selection
  if (sel.ranges.length !== 1 || !sel.main.empty) return false
  const { state } = view
  const doc = state.doc
  const pos = sel.main.head
  const here = doc.lineAt(pos)
  const upper = forward ? here : here.number > 1 ? doc.line(here.number - 1) : null
  if (!upper || upper.number >= doc.lines) return false
  if (!forward && pos !== here.from) return false
  const tagAt = tagStartOf(state, upper.from, upper.text)
  if (tagAt === null || (forward && pos !== tagAt)) return false
  const lower = doc.line(upper.number + 1)
  // Two tags on one line can't both end it; leave that rare case to the
  // ordinary keys rather than decide which block's links to break.
  if (tagStartOf(state, lower.from, lower.text) !== null) return false
  // Backspace at the start of a list item below: the ordinary keys take its
  // bullet or number off first, which is what that press is for — joining
  // comes on a later press, and lands here then. (Delete from above still
  // joins here: left to the ordinary keys, it would eat the tag instead.)
  if (!forward && /^\s*(?:[-*+]|\d{1,9}[.)])\s/.test(lower.text)) return false
  view.dispatch({
    changes: [
      { from: tagAt, to: lower.from },
      { from: lower.to, insert: doc.sliceString(tagAt, upper.to) }
    ],
    selection: { anchor: tagAt },
    scrollIntoView: true,
    userEvent: forward ? 'delete.forward' : 'delete.backward'
  })
  return true
}

/** Right, with the cursor just before a hidden tag: on to the next line, as if
 *  the tag weren't there. Left alone, it would step over the tag to the line's
 *  end, and `snap` would put it straight back — a cursor that can't leave. */
function rightPastTag(view: EditorView): boolean {
  if (isRaw(view.state)) return false
  const sel = view.state.selection
  if (sel.ranges.length !== 1 || !sel.main.empty) return false
  const doc = view.state.doc
  const line = doc.lineAt(sel.main.head)
  if (tagStartOf(view.state, line.from, line.text) !== sel.main.head || line.number >= doc.lines) return false
  view.dispatch({ selection: { anchor: line.to + 1 }, scrollIntoView: true, userEvent: 'select' })
  return true
}

const tagJoins = Prec.high(
  keymap.of([
    { key: 'Backspace', run: (view) => joinKeepingTag(view, false) },
    { key: 'Delete', run: (view) => joinKeepingTag(view, true) },
    { key: 'ArrowRight', run: rightPastTag }
  ])
)

/** End (and the Mac's Cmd+Right), with the cursor already at the end of a line that
 *  finishes with a link: stay. CodeMirror takes "the end of the visible line" to be
 *  a spot between the link's hidden marks — after the `(` — so the press moved the
 *  cursor LEFT, into the address, which then opened to raw markdown around it, and
 *  the Enter that followed split the address in two (`[x](⏎https://…)`). Found
 *  2026-10-06 on a link pasted at the end of a note, which leaves the cursor
 *  exactly there; a hand-written one at the very end of a note did the same. The
 *  cursor is already where End goes, so End has nothing to do. Left-arrow is
 *  untouched: it is what takes you INTO a link to edit it. */
const stayAtLinkEnd = (view: EditorView): boolean => {
  if (isRaw(view.state)) return false
  const sel = view.state.selection
  if (sel.ranges.length !== 1 || !sel.main.empty) return false
  const line = view.state.doc.lineAt(sel.main.head)
  const end = tagStartOf(view.state, line.from, line.text) ?? line.to
  return sel.main.head === end && linkEndsLine(view.state, end)
}

const lineEndKeys = Prec.high(
  keymap.of([
    { key: 'End', run: stayAtLinkEnd },
    { mac: 'Cmd-ArrowRight', run: stayAtLinkEnd }
  ])
)

export const cursorSnap = [snap, enterPastMarks, lineStartKeys, lineEndKeys, tagJoins]
