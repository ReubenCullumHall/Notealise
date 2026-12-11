import { describe, expect, it } from 'vitest'
import {
  FORGET_REMOVED_MS,
  fromSyncFile,
  leavesOf,
  mergeLeaves,
  stampChanges,
  toSyncFile,
  valueOf,
  type KeyOf,
  type Leaves
} from './stampedState'
import { DEFAULT_SETTINGS, normalizeSettings } from './settings'

const keyOf: KeyOf = (names) => {
  if (names.length !== 1) return undefined
  const field = names[0] === 'spaces' ? 'folder' : names[0] === 'trash' ? 'id' : null
  return field ? (item) => (item as Record<string, string>)[field] : undefined
}
/** One computer's leaves for `value`, all stamped at `t`. */
const leaves = (value: unknown, t = 1, d = 'aaaaaaaaaaaa'): Leaves => {
  const out: Leaves = new Map()
  stampChanges(out, new Map(), undefined, value, keyOf, t, d)
  return out
}

describe('a value made into leaves and back', () => {
  it('comes back exactly — the whole default settings, and a busy one', () => {
    const busy = normalizeSettings({
      ...DEFAULT_SETTINGS,
      spaces: [
        { folder: 'Maths', theme: 'slate', toolbarSlots: ['bold', null] },
        { folder: 'Physics', emoji: '🔭' }
      ],
      activeSpaceFolder: 'Physics',
      recentColors: ['#112233', '#445566'],
      session: { tabs: ['Maths/A.md'], panes: ['Maths/A.md'], focus: 0 }
    })
    for (const v of [DEFAULT_SETTINGS, busy]) expect(valueOf(leaves(v))).toEqual(JSON.parse(JSON.stringify(v)))
  })
  it('keeps empty objects, empty lists and a list of named things in order', () => {
    const v = { a: {}, b: [], trash: [{ id: 'z' }, { id: 'a' }, { id: 'm' }], n: null, s: '', z: 0, f: false }
    expect(valueOf(leaves(v))).toEqual(v)
  })
  it('a list whose items can’t all be named (or repeat a name) is one value', () => {
    const v = { spaces: [{ folder: 'A' }, { folder: 'A' }], trash: [{ id: 'x' }, { nope: 1 }] }
    expect(valueOf(leaves(v))).toEqual(v)
  })
})

describe('two computers', () => {
  const base = { spaces: [{ folder: 'M', theme: 'dark' }, { folder: 'P', theme: 'dark' }], date: 'dmy' }

  it('different things changed on each: both kept', () => {
    const a = leaves(base)
    const b = new Map(a)
    stampChanges(a, a, base, { ...base, date: 'ymd' }, keyOf, 5, 'aaaaaaaaaaaa')
    stampChanges(b, b, base, { ...base, spaces: [{ folder: 'M', theme: 'slate' }, base.spaces[1]] }, keyOf, 6, 'bbbbbbbbbbbb')
    expect(valueOf(mergeLeaves(a, b))).toEqual({ spaces: [{ folder: 'M', theme: 'slate' }, { folder: 'P', theme: 'dark' }], date: 'ymd' })
    expect(valueOf(mergeLeaves(b, a))).toEqual(valueOf(mergeLeaves(a, b))) // the same whichever is read first
  })
  it('the same thing changed on both: the later wins; a tie goes the same way everywhere', () => {
    const a = leaves(base)
    const b = new Map(a)
    stampChanges(a, a, base, { ...base, date: 'ymd' }, keyOf, 7, 'aaaaaaaaaaaa')
    stampChanges(b, b, base, { ...base, date: 'mdy' }, keyOf, 6, 'bbbbbbbbbbbb')
    expect((valueOf(mergeLeaves(a, b)) as typeof base).date).toBe('ymd')
    const c = new Map(leaves(base))
    stampChanges(c, c, base, { ...base, date: 'mdy' }, keyOf, 7, 'bbbbbbbbbbbb')
    expect((valueOf(mergeLeaves(a, c)) as typeof base).date).toBe((valueOf(mergeLeaves(c, a)) as typeof base).date)
  })
  it('a change made after seeing another always lands after it, whatever the clock says', () => {
    const a = leaves(base, 1000)
    stampChanges(a, a, base, { ...base, date: 'ymd' }, keyOf, 2000, 'aaaaaaaaaaaa')
    const b = new Map<string, never>() as Leaves
    stampChanges(b, a, { ...base, date: 'ymd' }, { ...base, date: 'mdy' }, keyOf, 10, 'bbbbbbbbbbbb') // clock way behind
    expect((valueOf(mergeLeaves(a, b)) as typeof base).date).toBe('mdy')
  })
  it('an item removed on one stays removed when the other changes one of its fields (removal wins)', () => {
    const a = leaves(base)
    const b = new Map(a)
    stampChanges(a, a, base, { ...base, spaces: [base.spaces[0]] }, keyOf, 5, 'aaaaaaaaaaaa')
    stampChanges(b, b, base, { ...base, spaces: [base.spaces[0], { folder: 'P', theme: 'slate' }] }, keyOf, 6, 'bbbbbbbbbbbb')
    expect((valueOf(mergeLeaves(a, b)) as typeof base).spaces.map((s) => s.folder)).toEqual(['M'])
  })
  it('items added on both are all kept; one re-added after removal comes back', () => {
    const w = { trash: [{ id: 'one' }] }
    const a = leaves(w)
    const b = new Map(a)
    stampChanges(a, a, w, { trash: [{ id: 'two' }, { id: 'one' }] }, keyOf, 5, 'aaaaaaaaaaaa')
    stampChanges(b, b, w, { trash: [{ id: 'three' }, { id: 'one' }] }, keyOf, 6, 'bbbbbbbbbbbb')
    const both = valueOf(mergeLeaves(a, b)) as typeof w
    expect(both.trash.map((t) => t.id).sort()).toEqual(['one', 'three', 'two'])
    const c = mergeLeaves(a, b)
    stampChanges(c, c, both, { trash: [] }, keyOf, 9, 'aaaaaaaaaaaa')
    stampChanges(c, c, { trash: [] }, { trash: [{ id: 'one' }] }, keyOf, 10, 'aaaaaaaaaaaa')
    expect((valueOf(c) as typeof w).trash).toEqual([{ id: 'one' }])
  })
})

describe('a computer’s own file', () => {
  it('reads back what was written, and drops junk without throwing', () => {
    const l = leaves({ a: 1, b: { c: 'x' } }, 5)
    expect(fromSyncFile(JSON.parse(JSON.stringify(toSyncFile('aaaaaaaaaaaa', l, 10))))).toEqual(l)
    for (const junk of [null, 7, 'x', [], { leaves: 'no' }, { leaves: [[1, {}], ['k', { t: 'x', d: 'a' }], ['k', null]] }]) {
      expect(fromSyncFile(junk).size).toBe(0)
    }
  })
  it('forgets removals older than half a year, keeps newer ones and every value', () => {
    const l: Leaves = new Map([
      ['["k:old"]', { t: 0, d: 'a', del: true }],
      ['["k:new"]', { t: FORGET_REMOVED_MS, d: 'a', del: true }],
      ['["k:val"]', { t: 0, d: 'a', v: 1 }]
    ])
    expect(toSyncFile('a', l, FORGET_REMOVED_MS + 10).leaves.map(([k]) => k)).toEqual(['["k:new"]', '["k:val"]'])
  })
  it('never forgets a removal while another computer’s file still holds the old value (bug scan 2026-12-11, item 18)', () => {
    // A pin made on the PC (its file keeps that change for good), taken off here.
    const pc: Leaves = new Map([['["k:entries","k:Maths/A.md","k:pinned"]', { t: 1, d: 'pc', v: true }]])
    const here: Leaves = new Map([['["k:entries","k:Maths/A.md","k:pinned"]', { t: 2, d: 'mac', del: true }]])
    const later = 2 + FORGET_REMOVED_MS + 1
    const written = fromSyncFile(JSON.parse(JSON.stringify(toSyncFile('mac', here, later, pc))))
    expect(written.size).toBe(1)
    expect(mergeLeaves(pc, written).get('["k:entries","k:Maths/A.md","k:pinned"]')?.del).toBe(true) // still unpinned, half a year on
    // ...and forgotten as before once nobody holds the old value
    expect(toSyncFile('mac', here, later, new Map()).leaves).toEqual([])
  })
  it('a __proto__ field in a file never becomes the object’s prototype', () => {
    const l: Leaves = new Map([
      ['["k:__proto__","k:bad"]', { t: 1, d: 'a', v: true }],
      ['["k:ok"]', { t: 1, d: 'a', v: 1 }]
    ])
    const v = valueOf(l) as Record<string, unknown>
    expect(Object.getPrototypeOf(v)).toBe(Object.prototype)
    expect((v as { bad?: unknown }).bad).toBeUndefined()
    expect(v.ok).toBe(1)
  })
  it('leaves record only what changed', () => {
    const before = { a: 1, b: 2 }
    const mine: Leaves = new Map()
    stampChanges(mine, new Map(), before, { a: 1, b: 3 }, keyOf, 5, 'aaaaaaaaaaaa')
    expect([...mine.keys()]).toEqual(['["k:b"]'])
    expect(leavesOf({ a: { b: 1 } }, keyOf).has('["k:a","k:b"]')).toBe(true)
  })
})
