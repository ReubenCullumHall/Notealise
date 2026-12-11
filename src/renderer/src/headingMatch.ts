// Go to a heading (Go menu, Cmd/Ctrl+Shift+O): the note's headings as a list you
// can type into. Pure, tested in headingMatch.test.ts; the pop-up is
// HeadingJump.tsx.
//
// The headings come from the same reading of the note the `[[Note#` picker and
// "Copy link to heading" use (editor/blockIds.ts `linkTargets`) — the syntax tree,
// so a `# comment` inside a code block is never listed — and the jump goes
// through the same `[[Note#Heading]]` address a link does (`headingAnchor`), so
// two headings with the same words land on the right one.

import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { frontmatterEnd } from '../../shared/blocks'
import { toPlainText } from '../../shared/plainText'
import { headingAnchor, linkTargets, stateForText } from './editor/blockIds'

export interface HeadingRow {
  /** the heading's words */
  text: string
  /** 1–6 */
  level: number
  /** how far in to draw it: 0 for the note's biggest heading level */
  depth: number
  /** 1-based line */
  line: number
  /** what a link to it says after the `#` (`lineAnchor` for one a link can't name) */
  anchor: string
  /** the heading it sits under, shown beside it when its own words aren't enough
   *  to tell it apart (two "Food" headings, one per day) — null at the top */
  under: string | null
  /** another heading in the note has the same words */
  repeated: boolean
}

/** Where Go to a heading goes: a heading's LINE, written where a link's `#…` would go (App.tsx
 *  `requestHeading` → CodeEditor's reveal). By line, not by the link address, because the address of
 *  two headings with the same words under same-named parents is the first one's, and a heading with a
 *  `|` or `]]` in it has no address at all (bug scan 2026-12-11, item 10). The mark is a character no
 *  heading's words hold. */
const LINE_MARK = '\u0001line:'
export const lineAnchor = (line: number): string => LINE_MARK + line
export const lineOfAnchor = (anchor: string): number | null =>
  anchor.startsWith(LINE_MARK) ? Number(anchor.slice(LINE_MARK.length)) || null : null

/** Every heading in a note, top to bottom — `#` headings and underlined ones, whatever their words
 *  hold — shown as words, not marks. Read from the syntax tree, so a `# comment` in a code block is
 *  never one; the whole note is read, however long (a 3 MB note listed almost nothing in half a
 *  second's worth). */
export function headingsOf(text: string): HeadingRow[] {
  // The finished tree put into the state (the empty update does that — editor/parsedState.ts), so
  // `linkTargets` below reads it rather than parsing the whole note a second time.
  const fresh = stateForText(text)
  ensureSyntaxTree(fresh, fresh.doc.length, 10_000)
  const state = fresh.update({}).state
  const doc = state.doc
  const tree = syntaxTree(state)
  const fm = frontmatterEnd(text.split('\n'))
  const fmEnd = fm ? doc.line(fm).to : -1
  const targets = linkTargets(state)
  const heads: { text: string; level: number; line: number }[] = []
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    const m = /^(ATX|Setext)Heading(\d)$/.exec(node.name)
    if (!m || node.from <= fmEnd) continue
    const line = doc.lineAt(node.from)
    const raw = m[1] === 'ATX' ? line.text.replace(/^\s*#{1,6}\s*/, '').replace(/\s+#+\s*$/, '') : line.text
    // A `|` outside a link is the heading's own word (toPlainText takes it for a table's line).
    const PIPE = '\u0002'
    const kept = raw.replace(/\[\[[^\]]*\]\]|\|/g, (m) => (m === '|' ? PIPE : m))
    const words = toPlainText(kept).split(PIPE).join('|').replace(/\s+/g, ' ').trim()
    if (words) heads.push({ text: words, level: Number(m[2]), line: line.number })
  }
  const top = Math.min(...heads.map((h) => h.level), 6)
  const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()
  return heads.map((h, i) => {
    let under: string | null = null
    for (let j = i - 1; j >= 0 && !under; j--) if (heads[j].level < h.level) under = heads[j].text
    const t = targets.find((x) => x.kind === 'heading' && x.line === h.line)
    return {
      text: h.text,
      level: h.level,
      depth: h.level - top,
      line: h.line,
      anchor: t ? headingAnchor(targets, t) : lineAnchor(h.line),
      under,
      repeated: heads.some((o, j) => j !== i && same(o.text, h.text))
    }
  })
}

const fold = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

/** The headings whose words hold every word typed, in note order (a list of a
 *  note's headings is read top to bottom, so it is never re-sorted). Each comes
 *  with where the words were found, to be lit up. */
export function filterHeadings(rows: HeadingRow[], query: string): { row: HeadingRow; marks: [number, number][] }[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return rows.map((row) => ({ row, marks: [] }))
  const out: { row: HeadingRow; marks: [number, number][] }[] = []
  for (const row of rows) {
    // Folding drops accents without changing the length of plain letters, but an
    // accented letter folds to two characters — so marks are found in a copy
    // folded letter by letter, which keeps every index where it was.
    // One character in for one out — an emoji is two, and keeps both (taking one shifted every mark
    // after it and made the emoji itself unsearchable).
    const hay = [...row.text].map((c) => (c.length === 1 ? fold(c).charAt(0) || c : c)).join('')
    const marks: [number, number][] = []
    let ok = true
    for (const w of words) {
      const at = hay.indexOf(w)
      if (at === -1) {
        ok = false
        break
      }
      marks.push([at, at + w.length])
    }
    if (ok) out.push({ row, marks: marks.sort((a, b) => a[0] - b[0]) })
  }
  return out
}
