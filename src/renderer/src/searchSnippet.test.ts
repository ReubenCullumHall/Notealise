import { describe, expect, it } from 'vitest'
import { contentSnippet } from './searchSnippet'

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
})
