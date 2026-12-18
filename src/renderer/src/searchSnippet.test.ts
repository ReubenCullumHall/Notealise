import { describe, expect, it } from 'vitest'
import { contentSnippet, readerText, type ReaderText } from './searchSnippet'

// Parked 2026-11-21: a "Search notes" result's preview line was cut from the raw file.
const NOTE =
  '# Lisbon trip\n\n<details><summary>Voice note transcript</summary>\n\nTake a jumper for the evenings.\n\n</details>\n\n' +
  '## Day 2 Train to [[Sintra]]\n\n- [ ] Passport\n- [x] **Tickets** booked\n'

describe('Search notes preview line', () => {
  it('reads as the note does: no tags, heading marks, link brackets or task boxes', () => {
    for (const q of ['jumper', 'day 2', 'passport', 'tickets']) {
      const s = contentSnippet(NOTE, q)!
      expect(s.toLowerCase()).toContain(q)
      expect(s).not.toMatch(/<\/?\w|##|\[\[|\]\]|\[ \]|\*\*/)
    }
  })
  it('still finds what it found before, and nothing more', () => {
    expect(contentSnippet(NOTE, 'nowhere')).toBeNull()
    // Only in the markup: still a result, and the line shows what matched.
    expect(contentSnippet(NOTE, 'summary')).toContain('summary')
  })
  // Windows pass 2026-12-18: working out every matching note's reader text on every key cost ~40 ms a
  // key on a real 277-note folder (~2 ms before previews). It is asked for only when the note matches,
  // and what a remembering `plainOf` hands back is what the line is cut from.
  it('asks for the reader text only for a note that matches, and uses the one it is given', () => {
    let asked = 0
    const remembered = (raw: string): ReaderText => (asked++, readerText(raw))
    expect(contentSnippet(NOTE, 'nowhere', remembered)).toBeNull()
    expect(asked).toBe(0)
    expect(contentSnippet(NOTE, 'jumper', remembered)).toBe(contentSnippet(NOTE, 'jumper'))
    expect(asked).toBe(1)
    const kept = readerText('Kept words about otters.')
    // The words it is given are what the line is cut from…
    expect(contentSnippet('raw otters here', 'otters', () => kept)).toContain('Kept words about otters')
    // …and when they don't hold the query, the raw line shows, as before.
    expect(contentSnippet(NOTE, 'jumper', () => kept)).toContain('jumper')
  })
})
