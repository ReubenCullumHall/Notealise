// The preview line under a "Search notes" result found in a note's text.
//
// Which notes match is unchanged: the query is looked for in the note's raw file, as
// before. Only the LINE shown under the result is cut from the text as a reader sees it
// (`searchableText`, the same one Go to a note and the archive search read), so it no
// longer reads `…cript</summary> Take a jumper…` or `## Day 2 Train to [[Sintra]]`
// (Parked 2026-11-21, fixed 2026-12-16). When the query is only in the markup itself
// (searching "summary" finds `<summary>`), the raw line is shown — that is what matched.
import { searchableText } from './organise/archiveSearch'

/** A note's text as a reader sees it, and the same lower-cased — worked out once per version of a
 *  note and kept (App.tsx `plainFor`): done afresh for every matching note on every key, it cost
 *  ~40 ms a key on a real 277-note folder, where the search before took ~2 ms (Windows pass 2026-12-18). */
export interface ReaderText {
  text: string
  lower: string
}
export function readerText(raw: string): ReaderText {
  const text = searchableText(raw)
  return { text, lower: text.toLowerCase() }
}

/** `q` is already trimmed and lower-cased. Null when the text doesn't hold it. `plainOf` gives the
 *  reader's text of `raw` — pass one that remembers it; it is only asked when `raw` holds `q`. */
export function contentSnippet(raw: string, q: string, plainOf: (raw: string) => ReaderText = readerText): string | null {
  if (raw.toLowerCase().indexOf(q) === -1) return null
  const plain = plainOf(raw)
  const inPlain = plain.lower.indexOf(q)
  const text = inPlain === -1 ? raw : plain.text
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
