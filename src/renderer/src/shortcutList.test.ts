import { describe, expect, it } from 'vitest'
import { findShortcuts, GROUPS, keysFor, SHORTCUTS } from './shortcutList'

const find = (does: string): (typeof SHORTCUTS)[number] => {
  const s = SHORTCUTS.find((x) => x.does === does)
  if (!s) throw new Error(`no shortcut "${does}"`)
  return s
}

describe('Keyboard shortcuts list', () => {
  it('draws keys for the computer you are on', () => {
    expect(keysFor(find('Bold'), true)).toEqual([['⌘', 'B']])
    expect(keysFor(find('Bold'), false)).toEqual([['Ctrl', 'B']])
    // a Mac-only set of keys replaces the PC's, not adds to it
    expect(keysFor(find('Back to the note you were on'), true)).toEqual([['⌃', '⌘', '←']])
    expect(keysFor(find('Back to the note you were on'), false)).toEqual([['Alt', '←']])
  })

  it('every entry is in a group the list shows, and no two say the same thing', () => {
    for (const s of SHORTCUTS) expect(GROUPS).toContain(s.group)
    const names = SHORTCUTS.map((s) => s.does)
    expect(new Set(names).size).toBe(names.length)
  })

  it('search finds by what it does, by extra words, and by its keys', () => {
    expect(findShortcuts('bold', false).map((s) => s.does)).toEqual(['Bold'])
    expect(findShortcuts('maths', false).map((s) => s.does)).toContain('Formula')
    expect(findShortcuts('ctrl shift t', false).map((s) => s.does)).toEqual(['Reopen the tab you closed'])
    // on a Mac the spoken names of the symbols work too
    expect(findShortcuts('cmd shift t', true).map((s) => s.does)).toEqual(['Reopen the tab you closed'])
    expect(findShortcuts('', true)).toHaveLength(SHORTCUTS.length)
    expect(findShortcuts('zzzz', true)).toEqual([])
  })
})
