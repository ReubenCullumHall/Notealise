import { describe, expect, it } from 'vitest'
import { CLOSED_LIMIT, rememberClosed, renameInClosed, takeClosed } from './closedTabs'
import { BLANK, type TabLayout } from './model'

const layout = (tabs: string[]): TabLayout => ({ tabs, panes: [tabs[0]], focus: 0 })
const none = (): boolean => false
const all = (): boolean => true

describe('Reopen closed note', () => {
  it('remembers the tab it sat in front of, so it comes back in the same place', () => {
    const list = rememberClosed([], layout(['a.md', 'b.md', 'c.md']), 'b.md')
    expect(list).toEqual([{ path: 'b.md', before: 'c.md' }])
    expect(rememberClosed([], layout(['a.md', 'b.md']), 'b.md')[0].before).toBeNull()
  })

  it('a blank tab is nothing to reopen, and a blank neighbour is no place to go back to', () => {
    expect(rememberClosed([], layout(['a.md', BLANK]), BLANK)).toEqual([])
    expect(rememberClosed([], layout(['a.md', BLANK, 'c.md']), 'a.md')[0].before).toBe('c.md')
  })

  it('brings back the most recent one first', () => {
    let list = rememberClosed([], layout(['a.md', 'b.md']), 'a.md')
    list = rememberClosed(list, layout(['b.md', 'c.md']), 'b.md')
    const got = takeClosed(list, none, all)!
    expect(got.tab.path).toBe('b.md')
    expect(takeClosed(got.list, none, all)!.tab.path).toBe('a.md')
  })

  it('skips a note that has gone or is already open again, and forgets it', () => {
    let list = rememberClosed([], layout(['a.md', 'x.md']), 'a.md')
    list = rememberClosed(list, layout(['b.md', 'x.md']), 'b.md')
    list = rememberClosed(list, layout(['c.md', 'x.md']), 'c.md')
    const got = takeClosed(list, (p) => p === 'c.md', (p) => p !== 'b.md')!
    expect(got.tab.path).toBe('a.md')
    expect(got.list).toEqual([])
  })

  it('nothing left to reopen is null', () => {
    expect(takeClosed([], none, all)).toBeNull()
  })

  it('closing the same note twice keeps only its latest place', () => {
    let list = rememberClosed([], layout(['a.md', 'b.md']), 'a.md')
    list = rememberClosed(list, layout(['c.md', 'a.md']), 'a.md')
    expect(list).toEqual([{ path: 'a.md', before: null }])
  })

  it(`keeps the newest ${CLOSED_LIMIT}`, () => {
    let list = rememberClosed([], layout(['n0.md']), 'n0.md')
    for (let i = 1; i < CLOSED_LIMIT + 5; i++) list = rememberClosed(list, layout([`n${i}.md`]), `n${i}.md`)
    expect(list).toHaveLength(CLOSED_LIMIT)
    expect(list[0].path).toBe('n5.md')
  })

  it('follows a renamed note or folder, and its neighbour', () => {
    const list = rememberClosed([], layout(['Physics/Waves.md', 'Physics/Light.md']), 'Physics/Waves.md')
    expect(renameInClosed(list, 'Physics', 'Science')).toEqual([
      { path: 'Science/Waves.md', before: 'Science/Light.md' }
    ])
  })
})
