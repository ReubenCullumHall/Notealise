import type { EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { markPairs } from './markPairs'
import { fencedMathBlocks } from './blockMath'

// What a selection says, as markdown that stands on its own — the first half of
// copying with formatting (richCopy.ts turns it into the HTML other apps read).
//
// The marks are hidden, so a selection made by eye almost never starts or ends on
// them: drag across "bold word" in `a **bold word** b` and the selection is
// `bold word`, without the `**`. Sliced as it stands, that pastes as plain words —
// and a selection that starts inside the bold and ends after it slices to
// `old word** b`, which pastes with the asterisks showing. So each edge is mended:
//
//   - an edge INSIDE a style's words gets that style's opening (or closing) mark
//     added, so the part selected keeps its style;
//   - an edge inside the hidden machinery itself (a `**`, a link's `](url)`, a
//     colour tag, a `[[wiki link]]`) moves out to the edge of that machinery;
//   - a selection that starts at or before the first word of a line, or runs over
//     more than one line, takes the line's hidden start with it (`## `, `- [x] `,
//     `> `) — copy a whole heading or list and it pastes as one. A few words from
//     the middle of a line stay plain words;
//   - one inside a code block or a table gets the block's fence / heading rows.
//
// Pure (an EditorState in, text out), so it is unit-tested: copyMarkdown.test.ts.

interface Pair {
  openFrom: number
  openTo: number
  closeFrom: number
  closeTo: number
}

const WIKI = /\[\[[^[\]\n]+\]\]/g
/** A line's hidden start: quote marks, a heading's `#`s, a bullet or number and a task box, nested. */
const LINE_START = /^(?:[ \t]*(?:>[ \t]?|#{1,6}[ \t]+|(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?))*/

/** The colour and plain tags (`<mark class="hl-amber">…</mark>`, `<span style>`, `<u>`),
 *  paired by name. markPairs pairs only the attribute-free ones. */
function htmlPairs(state: EditorState, from: number, to: number): Pair[] {
  const doc = state.doc
  const out: Pair[] = []
  const stack: { tag: string; from: number; to: number }[] = []
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== 'HTMLTag') return
      const text = doc.sliceString(node.from, node.to)
      const open = /^<([a-z]+)\b[^>]*>$/i.exec(text)
      if (open && !text.startsWith('</') && !text.endsWith('/>')) {
        stack.push({ tag: open[1].toLowerCase(), from: node.from, to: node.to })
        return
      }
      const close = /^<\/([a-z]+)>$/i.exec(text)
      if (!close) return
      const tag = close[1].toLowerCase()
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag !== tag) continue
        const o = stack.splice(i, 1)[0]
        out.push({ openFrom: o.from, openTo: o.to, closeFrom: node.from, closeTo: node.to })
        break
      }
    }
  })
  return out
}

function wikiRanges(state: EditorState, from: number, to: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  const doc = state.doc
  for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
    const line = doc.line(n)
    for (const m of line.text.matchAll(WIKI)) out.push({ from: line.from + m.index, to: line.from + m.index + m[0].length })
  }
  return out
}

/** `[label](url)` as a pair: `[` opens, `](url)` closes. Not the inside of a `[[wiki link]]`,
 *  which the parser also reads as a link. */
function linkPairs(state: EditorState, from: number, to: number, wiki: { from: number; to: number }[]): Pair[] {
  const out: Pair[] = []
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== 'Link' && node.name !== 'Image') return
      if (wiki.some((w) => node.from >= w.from && node.to <= w.to)) return false
      const marks: { from: number; to: number }[] = []
      for (let c = node.node.firstChild; c; c = c.nextSibling) if (c.name === 'LinkMark') marks.push({ from: c.from, to: c.to })
      const close = marks.find((m) => state.doc.sliceString(m.from, m.to) === ']')
      if (!marks.length || !close) return false
      out.push({ openFrom: node.from, openTo: marks[0].to, closeFrom: close.from, closeTo: node.to })
      return false
    }
  })
  return out
}

/** One range of the selection, mended at both edges. */
function rangeMarkdown(state: EditorState, start: number, end: number): string {
  const doc = state.doc
  let from = start
  let to = end
  const lineA = doc.lineAt(from)
  const lineB = doc.lineAt(to)
  const wiki = wikiRanges(state, lineA.from, lineB.to)

  // A `[[wiki link]]` is one thing: an edge inside it takes the whole link.
  for (const w of wiki) {
    if (from > w.from && from < w.to) from = w.from
    if (to > w.from && to < w.to) to = w.to
  }

  const pairs: Pair[] = [
    ...markPairs(state, lineA.from, lineB.to).filter((p) => !p.kind.startsWith('tag:')),
    ...htmlPairs(state, lineA.from, lineB.to),
    ...linkPairs(state, lineA.from, lineB.to, wiki)
  ]

  // Edges inside the machinery move out of it — to the side that keeps the words selected.
  for (const p of pairs) {
    if (from > p.openFrom && from < p.openTo) from = p.openFrom
    if (from >= p.closeFrom && from < p.closeTo) from = p.closeTo
    if (to > p.closeFrom && to < p.closeTo) to = p.closeTo
    if (to > p.openFrom && to <= p.openTo) to = p.openFrom
  }
  if (from >= to) return doc.sliceString(start, end)

  // Styles cut through at an edge get their mark written in, outer ones first.
  const opens = pairs
    .filter((p) => p.openTo <= from && from < p.closeFrom && p.closeTo > from)
    .sort((a, b) => a.openFrom - b.openFrom)
  const closes = pairs
    .filter((p) => p.openTo < to && to <= p.closeFrom)
    .sort((a, b) => a.closeTo - b.closeTo)
  let head = opens.map((p) => doc.sliceString(p.openFrom, p.openTo)).join('')
  let tail = closes.map((p) => doc.sliceString(p.closeFrom, p.closeTo)).join('')

  // The line's hidden start, when the selection takes the line (or more than one).
  const a = doc.lineAt(from)
  const lead = LINE_START.exec(a.text)?.[0] ?? ''
  const multi = doc.lineAt(to).number > a.number
  const wholeLine = from <= a.from + lead.length && to >= a.to
  if (from > a.from && from <= a.from + lead.length) {
    // in the hidden start itself: take all of it, or none of it for a part of one line
    from = multi || wholeLine ? a.from : a.from + lead.length
  } else if (from > a.from && multi && lead) {
    // with its indent, so a nested item stays level with the items copied after it — the
    // whole copy is shifted left together after (dedent; bug scan 2026-12-07, item 17)
    head = lead + head
  }

  // A code block or a table the selection starts inside of.
  const tree = syntaxTree(state)
  for (let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(from, 1); n; n = n.parent) {
    if (n.name === 'FencedCode' && from > n.from) {
      const fence = doc.lineAt(n.from)
      if (doc.lineAt(from).number > fence.number) head = fence.text.trimStart() + '\n' + head
      else from = n.from
      // Closed with the opening fence's own marks — the block's last line is not a fence when
      // the block was never closed, and that line was copied in its place (bug scan 2026-12-07).
      const close = closingFence(state, n)
      // Ending AT the closing fence's line (a triple-click takes the line break) leaves the fence out
      // too (bug scan 2026-12-11, item 12) — the copy already ends with that line break.
      if (!close || to <= close.from) tail = tail + (to === close?.from ? '' : '\n') + fenceMarks(fence.text)
      break
    }
    if (n.name === 'Table' && from > n.from) {
      const top = doc.lineAt(n.from)
      const rule = doc.line(top.number + 1)
      const at = doc.lineAt(from)
      if (at.number > rule.number) {
        head = top.text + '\n' + rule.text + '\n'
        from = at.from
      } else from = n.from
      break
    }
  }
  // A table the selection ends inside of ends at the end of that row.
  for (let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(to, -1); n; n = n.parent) {
    if (n.name === 'Table') {
      to = Math.max(to, doc.lineAt(to).to)
      break
    }
  }

  // A code block the selection ENDS inside of (and starts before): closed, or everything under
  // the paste turned into code (bug scan 2026-12-07, item 7).
  for (let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(to, -1); n; n = n.parent) {
    if (n.name === 'FencedCode') {
      if (from < n.from && to > n.from) {
        const close = closingFence(state, n)
        if (!close || to <= close.from) tail = tail + (to === close?.from ? '' : '\n') + fenceMarks(doc.lineAt(n.from).text)
      }
      break
    }
  }

  // A `$$` block cut by an edge gets its other `$$`, or it pairs with the next one in the
  // note it is pasted into (item 8).
  // Only when the copy really holds one of the two: a selection that merely touches the block
  // (ends at the start of its first line, starts at the end of its last) holds neither.
  for (const m of fencedMathBlocks(doc)) {
    const o = doc.line(m.open)
    const c = doc.line(m.close)
    if (from > o.from && from <= c.from && to >= c.to) head = '$$\n' + head
    if (from <= o.from && to >= o.to && to < c.to) tail = tail + '\n$$'
  }

  // A toggle (or a transcript's fold) cut by an edge: its hidden `<details>` lines came along
  // unpaired — the title line showed as raw text, and a lone `</details>` closed the toggle it
  // was pasted into early (item 8). An edge in the title line takes the whole line; a toggle
  // the copy starts inside gets its title line back, one it ends inside gets its end.
  const folds = foldLines(state)
  for (const f of folds) {
    const open = doc.line(f.open)
    // only an edge that crosses out of the title line: words picked from inside a title stay words
    if (from > open.from && from <= open.to && to > open.to) from = open.from
    if (to > open.from && to < open.to && from < open.from) to = open.to
  }
  const startsIn = folds.filter((f) => doc.line(f.open).to < from && f.end !== null && doc.line(f.end).from >= from && doc.line(f.end).from < to)
  const endsIn = folds.filter((f) => doc.line(f.open).from >= from && doc.line(f.open).from < to && (f.end === null || doc.line(f.end).from >= to))
  head = startsIn.map((f) => doc.line(f.open).text + '\n\n').join('') + head
  tail = tail + endsIn.map(() => '\n\n</details>').join('')

  return head + doc.sliceString(from, to) + tail
}

/** The run of ``` or ~~~ a fence line starts with. */
function fenceMarks(line: string): string {
  return /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? '```'
}

/** A code block's closing fence line, or null when it was never closed. */
function closingFence(state: EditorState, block: { from: number; to: number }): { from: number } | null {
  const doc = state.doc
  const first = doc.lineAt(block.from)
  const last = doc.lineAt(block.to)
  if (last.number === first.number) return null
  const marks = fenceMarks(first.text)
  const close = /^\s*(`{3,}|~{3,})\s*$/.exec(last.text)
  return close && close[1][0] === marks[0] && close[1].length >= marks.length ? last : null
}

/** Every `<details>` fold — a toggle or a transcript — as the line numbers of its opening line
 *  and its `</details>` (null when it never ends), paired as toggleModel.ts findToggles pairs them. */
function foldLines(state: EditorState): { open: number; end: number | null }[] {
  const doc = state.doc
  const out: { open: number; end: number | null }[] = []
  const stack: { open: number; end: number | null }[] = []
  const cur = syntaxTree(state).cursor()
  if (!cur.firstChild()) return out
  do {
    if (cur.name === 'ToggleSummary' || cur.name === 'TranscriptOpen') {
      const f: { open: number; end: number | null } = { open: doc.lineAt(cur.from).number, end: null }
      stack.push(f)
      out.push(f)
    } else if (cur.name === 'ToggleEnd') {
      const f = stack.pop()
      if (f) f.end = doc.lineAt(cur.from).number
    }
  } while (cur.nextSibling())
  return out
}

/** Indented lines shifted left together, so a nested list item copied on its own
 *  doesn't start four spaces in — which markdown reads as a code block. */
function dedent(md: string): string {
  const lines = md.split('\n')
  const indent = /^[ \t]*/.exec(lines[0])?.[0] ?? ''
  if (!indent) return md
  return lines.map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l.replace(/^[ \t]+/, (w) => (w.length > indent.length ? w.slice(indent.length) : '')))).join('\n')
}

/** The selection as markdown that stands on its own, or null when nothing is selected. */
export function selectionMarkdown(state: EditorState): string | null {
  const parts = state.selection.ranges.filter((r) => !r.empty).map((r) => dedent(rangeMarkdown(state, r.from, r.to)))
  return parts.length ? parts.join('\n') : null
}
