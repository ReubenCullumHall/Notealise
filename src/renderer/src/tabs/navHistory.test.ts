import { describe, expect, it } from 'vitest'
import {
  EMPTY_NAV,
  leave,
  NAV_LIMIT,
  peekBack,
  pushBack,
  pushForward,
  renameInNav,
  stepBack,
  stepForward,
  type NavHistory
} from './navHistory'

const all = (): boolean => true
const v = (path: string, swap = false): { path: string; swap: boolean } => ({ path, swap })

/** a → b → c, read one after another, each replacing the last in its tab */
const walked = (): NavHistory => leave(leave(EMPTY_NAV, v('a.md', true)), v('b.md', true))

describe('Back and Forward between notes', () => {
  it('Back goes to the note you were reading before, and Forward returns', () => {
    const back = stepBack(walked(), 'c.md', all)!
    expect(back.to.path).toBe('b.md')
    // c joins Forward once the caller knows how it left it
    const h = pushForward(back.history, v('c.md', true))
    const fwd = stepForward(h, 'b.md', all)!
    expect(fwd.to.path).toBe('c.md')
  })

  it('remembers whether leaving a note closed it, so going back can swap it back into its tab', () => {
    const back = stepBack(walked(), 'c.md', all)!
    expect(back.to.swap).toBe(true)
  })

  it('visiting a new note clears Forward, as a browser does', () => {
    const back = stepBack(walked(), 'c.md', all)!
    const h = pushForward(back.history, v('c.md'))
    expect(h.forward).toHaveLength(1)
    expect(leave(h, v('b.md')).forward).toEqual([])
  })

  it('skips a note that is not there any more, and drops it', () => {
    const gone = (p: string): boolean => p !== 'b.md'
    const back = stepBack(walked(), 'c.md', gone)!
    expect(back.to.path).toBe('a.md')
    expect(back.history.back).toEqual([])
  })

  it('never "goes back" to the note you are already on', () => {
    // a → b → a: Back from a is b, not a
    const h = leave(leave(EMPTY_NAV, v('a.md')), v('b.md'))
    expect(peekBack(h, 'b.md', all)?.path).toBe('a.md')
    expect(peekBack(leave(h, v('a.md')), 'a.md', all)?.path).toBe('b.md')
  })

  it('nothing to go back to is null, not a step to nowhere', () => {
    expect(stepBack(EMPTY_NAV, 'a.md', all)).toBeNull()
    expect(stepForward(EMPTY_NAV, 'a.md', all)).toBeNull()
  })

  it('leaving the same note twice in a row is one entry, keeping the newer way it was left', () => {
    const h = leave(leave(EMPTY_NAV, v('a.md', false)), v('a.md', true))
    expect(h.back).toEqual([v('a.md', true)])
  })

  it(`keeps the newest ${NAV_LIMIT}`, () => {
    let h = EMPTY_NAV
    for (let i = 0; i < NAV_LIMIT + 10; i++) h = leave(h, v(`n${i}.md`))
    expect(h.back).toHaveLength(NAV_LIMIT)
    expect(h.back[0].path).toBe('n10.md')
    h = pushBack(h, v('x.md'))
    expect(h.back).toHaveLength(NAV_LIMIT)
  })

  it('follows a renamed note, and the notes inside a renamed folder', () => {
    const h = leave(leave(EMPTY_NAV, v('Physics/Waves.md')), v('Physics/Light/Lenses.md'))
    const moved = renameInNav(h, 'Physics', 'Science')
    expect(moved.back.map((x) => x.path)).toEqual(['Science/Waves.md', 'Science/Light/Lenses.md'])
    // a folder whose name only STARTS the same is left alone
    expect(renameInNav(h, 'Phys', 'X').back.map((x) => x.path)).toEqual(['Physics/Waves.md', 'Physics/Light/Lenses.md'])
  })
})
