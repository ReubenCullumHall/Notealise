// The preview line under a "Search notes" result found in a note's text.
//
// Which notes match is unchanged: the query is looked for in the note's raw file, as
// before. Only the LINE shown under the result is cut from the text as a reader sees it
// (`searchableText`, the same one Go to a note and the archive search read), so it no
// longer reads `…cript</summary> Take a jumper…` or `## Day 2 Train to [[Sintra]]`
// (Parked 2026-11-21, fixed 2026-12-16). When the query is only in the markup itself
// (searching "summary" finds `<summary>`), the raw line is shown — that is what matched.
import { searchableText } from './organise/archiveSearch'

/** `q` is already trimmed and lower-cased. Null when the text doesn't hold it. */
export function contentSnippet(raw: string, q: string): string | null {
  if (raw.toLowerCase().indexOf(q) === -1) return null
  const plain = searchableText(raw)
  const inPlain = plain.toLowerCase().indexOf(q)
  const text = inPlain === -1 ? raw : plain
  const idx = inPlain === -1 ? raw.toLowerCase().indexOf(q) : inPlain
  const from = Math.max(0, idx - 24)
  return (
    (from > 0 ? '…' : '') +
    text
      .slice(from, idx + q.length + 44)
      .replace(/\s+/g, ' ')
      .trim() +
    '…'
  )
}
