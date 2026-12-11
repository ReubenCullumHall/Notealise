import { describe, expect, it } from 'vitest'
import { filterHeadings, headingsOf, lineAnchor, lineOfAnchor } from './headingMatch'

const NOTE = [
  '# Trip to Lisbon',
  '',
  'Some words.',
  '',
  '## Day 1',
  '### Food',
  '',
  '```',
  '# not a heading, it is in code',
  '```',
  '',
  '## Day 2',
  '### Food',
  '## Café list'
].join('\n')

describe('Go to a heading', () => {
  it('lists the headings top to bottom, indented from the biggest level, and skips code', () => {
    const rows = headingsOf(NOTE)
    expect(rows.map((r) => `${r.depth}:${r.text}`)).toEqual([
      '0:Trip to Lisbon',
      '1:Day 1',
      '2:Food',
      '1:Day 2',
      '2:Food',
      '1:Café list'
    ])
    expect(rows[0].line).toBe(1)
    expect(rows[2].line).toBe(6)
  })

  it('a note that starts at ## still draws its first level flush', () => {
    expect(headingsOf('## A\n### B').map((r) => r.depth)).toEqual([0, 1])
  })

  it('two headings with the same words jump to their own one (the link address names the path)', () => {
    const food = headingsOf(NOTE).filter((r) => r.text === 'Food')
    expect(food.map((r) => r.anchor)).toEqual(['Trip to Lisbon#Day 1#Food', 'Trip to Lisbon#Day 2#Food'])
  })

  it('says which heading each sits under, and which share their words, so the two Foods can be told apart', () => {
    const rows = headingsOf(NOTE)
    expect(rows.map((r) => r.under)).toEqual([null, 'Trip to Lisbon', 'Day 1', 'Trip to Lisbon', 'Day 2', 'Trip to Lisbon'])
    expect(rows.filter((r) => r.repeated).map((r) => r.under)).toEqual(['Day 1', 'Day 2'])
  })

  it('a note with no headings lists nothing', () => {
    expect(headingsOf('just words\n\n- a list')).toEqual([])
  })

  it('typing narrows the list, keeps note order, ignores capitals and accents, and marks the words', () => {
    const rows = headingsOf(NOTE)
    expect(filterHeadings(rows, 'food').map((h) => h.row.line)).toEqual([6, 13])
    expect(filterHeadings(rows, 'CAFE').map((h) => h.row.text)).toEqual(['Café list'])
    expect(filterHeadings(rows, 'cafe')[0].marks).toEqual([[0, 4]])
    expect(filterHeadings(rows, 'list caf')[0].marks).toEqual([
      [0, 3],
      [5, 9]
    ])
    expect(filterHeadings(rows, 'day 2').map((h) => h.row.text)).toEqual(['Day 2'])
    expect(filterHeadings(rows, '')).toHaveLength(rows.length)
    expect(filterHeadings(rows, 'nothing here')).toEqual([])
  })
})

// Bug scan 2026-12-11, item 10.
describe('Go to a heading — the awkward ones', () => {
  it('jumps by line, so the second of two same-named headings under same-named parents is its own', () => {
    const rows = headingsOf(['# Day', '## Food', 'a', '# Day', '## Food', 'b'].join('\n'))
    const food = rows.filter((r) => r.text === 'Food')
    expect(food.map((r) => r.line)).toEqual([2, 5])
    expect(lineOfAnchor(lineAnchor(food[1].line))).toBe(5)
    expect(lineOfAnchor('Day#Food')).toBeNull() // a link's address is still read as one
  })
  it('lists headings with a | or a [[link]] in them, and underlined ones, as plain words', () => {
    const rows = headingsOf(['# Pros | Cons', '# Meeting with [[Sam]]', '# **Big** idea', 'Title', '=====', '', 'Sub', '---', 'x'].join('\n'))
    expect(rows.map((r) => `${r.level}:${r.text}`)).toEqual(['1:Pros | Cons', '1:Meeting with Sam', '1:Big idea', '1:Title', '2:Sub'])
  })
  it('lists a heading inside a closed toggle', () => {
    const rows = headingsOf(['intro', '', '<details><summary>More</summary>', '', '## Inside', 'body', '', '</details>', '', 'end'].join('\n'))
    expect(rows.map((r) => r.text)).toEqual(['Inside'])
  })
  it('an emoji neither shifts the lit-up words nor hides itself from the search', () => {
    const rows = headingsOf('# 🎉 Party plans\n')
    const [hit] = filterHeadings(rows, 'party')
    expect(hit.row.text.slice(...hit.marks[0])).toBe('Party')
    expect(filterHeadings(rows, '🎉')).toHaveLength(1)
  })
  it('a long note is read to the end', () => {
    const filler = 'Some words in a paragraph that goes on for a while. '.repeat(20)
    const parts: string[] = []
    for (let i = 0; i < 3000; i++) parts.push(`## Part ${i}`, '', filler, '')
    const t0 = Date.now()
    const rows = headingsOf(parts.join('\n'))
    expect(rows).toHaveLength(3000)
    expect(Date.now() - t0).toBeLessThan(15_000)
  }, 20_000)
})
