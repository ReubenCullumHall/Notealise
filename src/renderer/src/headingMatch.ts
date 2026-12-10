// Go to a heading (Go menu, Cmd/Ctrl+Shift+O): the note's headings as a list you
// can type into. Pure, tested in headingMatch.test.ts; the pop-up is
// HeadingJump.tsx.
//
// The headings come from the same reading of the note the `[[Note#` picker and
// "Copy link to heading" use (editor/blockIds.ts `linkTargets`) — the syntax tree,
// so a `# comment` inside a code block is never listed — and the jump goes
// through the same `[[Note#Heading]]` address a link does (`headingAnchor`), so
// two headings with the same words land on the right one.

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
  /** what a link to it says after the `#` — what the jump asks the note for */
  anchor: string
  /** the heading it sits under, shown beside it when its own words aren't enough
   *  to tell it apart (two "Food" headings, one per day) — null at the top */
  under: string | null
  /** another heading in the note has the same words */
  repeated: boolean
}

/** Every heading in a note, top to bottom. */
export function headingsOf(text: string): HeadingRow[] {
  const targets = linkTargets(stateForText(text))
  const heads = targets.filter((t) => t.kind === 'heading')
  const top = Math.min(...heads.map((h) => h.level), 6)
  const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()
  return heads.map((h, i) => {
    let under: string | null = null
    for (let j = i - 1; j >= 0 && !under; j--) if (heads[j].level < h.level) under = heads[j].heading
    return {
      text: h.heading!,
      level: h.level,
      depth: h.level - top,
      line: h.line,
      anchor: headingAnchor(targets, h),
      under,
      repeated: heads.some((o, j) => j !== i && same(o.heading!, h.heading!))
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
    const hay = [...row.text].map((c) => fold(c).charAt(0) || c).join('')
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
