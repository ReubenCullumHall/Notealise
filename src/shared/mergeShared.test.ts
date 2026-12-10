import { describe, expect, it } from 'vitest'
import { mergeThreeWay, sameValue, type KeyOf } from './mergeShared'

const byFolder: KeyOf = (at, item) =>
  at.length === 1 && at[0] === 'spaces' ? ((item as { folder?: string }).folder ?? undefined) : undefined
const merge = (base: unknown, ours: unknown, theirs: unknown): unknown => mergeThreeWay(base, ours, theirs, byFolder)

describe('mergeThreeWay', () => {
  it('takes whichever side changed a value', () => {
    expect(merge({ a: 1, b: 1 }, { a: 2, b: 1 }, { a: 1, b: 3 })).toEqual({ a: 2, b: 3 })
  })
  it('ours wins where both changed the same value (the change just made here)', () => {
    expect(merge({ a: 1 }, { a: 2 }, { a: 3 })).toEqual({ a: 2 })
  })
  it('a key removed on one side and untouched on the other is removed', () => {
    expect(merge({ a: 1, b: 1 }, { a: 1 }, { a: 1, b: 1 })).toEqual({ a: 1 })
    expect(merge({ a: 1, b: 1 }, { a: 1, b: 1 }, { a: 1 })).toEqual({ a: 1 })
  })
  it('named list items merge one by one, and items added elsewhere are kept', () => {
    const base = { spaces: [{ folder: 'M', t: 'dark' }, { folder: 'P', t: 'dark' }] }
    const ours = { spaces: [{ folder: 'M', t: 'dark' }, { folder: 'P', t: 'light' }] }
    const theirs = { spaces: [{ folder: 'M', t: 'slate' }, { folder: 'P', t: 'dark' }, { folder: 'H', t: 'black' }] }
    expect(merge(base, ours, theirs)).toEqual({
      spaces: [{ folder: 'M', t: 'slate' }, { folder: 'P', t: 'light' }, { folder: 'H', t: 'black' }]
    })
  })
  it('a re-order made here is kept; an item removed here stays removed', () => {
    const base = { spaces: [{ folder: 'M' }, { folder: 'P' }, { folder: 'H' }] }
    const ours = { spaces: [{ folder: 'H' }, { folder: 'M' }] }
    const theirs = { spaces: [{ folder: 'M', x: 1 }, { folder: 'P' }, { folder: 'H' }, { folder: 'N' }] }
    expect(merge(base, ours, theirs)).toEqual({ spaces: [{ folder: 'H' }, { folder: 'M', x: 1 }, { folder: 'N' }] })
  })
  it('a list whose items have no names is one value', () => {
    expect(merge({ c: [1, 2] }, { c: [1, 2, 3] }, { c: [0, 1, 2] })).toEqual({ c: [1, 2, 3] })
    expect(merge({ c: [1, 2] }, { c: [1, 2] }, { c: [0, 1, 2] })).toEqual({ c: [0, 1, 2] })
  })
  it('never copies a __proto__ key out of a file', () => {
    const theirs = JSON.parse('{"a": 1, "__proto__": {"bad": true}}')
    const out = merge({ a: 0 }, { a: 0, b: 1 }, theirs) as Record<string, unknown>
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype)
    expect((out as { bad?: boolean }).bad).toBeUndefined()
  })
})

describe('sameValue', () => {
  it('ignores key order and keys holding undefined', () => {
    expect(sameValue({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1, d: undefined })).toBe(true)
    expect(sameValue([1, { a: 1 }], [1, { a: 2 }])).toBe(false)
  })
})
