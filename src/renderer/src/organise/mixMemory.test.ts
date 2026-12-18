import { describe, expect, it } from 'vitest'
import type { TreeNode } from '../../../shared/types'
import { EMPTY_WORKSPACE, type Workspace } from '../../../shared/workspace'
import { levelOrders, sortPinned, sortSiblings } from './model'

// "Mix notes and folders freely" (Reuben, 2026-12-18): off shows pinned, then folders, then
// notes, and you can still rearrange; on lets them interleave. Turning Mix back on brings the
// mixed arrangement back as it was; a note made with Mix off never jumps above the folders
// when Mix is turned on (bug scan 2026-12-07, item 20).

const dir = (p: string): TreeNode => ({ path: p, name: p.split('/').pop()!, type: 'dir', children: [] }) as unknown as TreeNode
const note = (p: string): TreeNode => ({ path: p, name: p.split('/').pop()!, type: 'file' }) as unknown as TreeNode
const A = dir('T/A'), B = dir('T/B')
const n1 = note('T/n1.md'), n2 = note('T/n2.md'), n3 = note('T/n3.md')

/** What main writes for a reorder (workspace.ts reorderEntriesNow). */
function save(ws: Workspace, o: { order: string[] | null; sortedOrder: string[] | null }): Workspace {
  const entries = { ...ws.entries }
  o.order?.forEach((p, i) => (entries[p] = { ...entries[p], order: i }))
  o.sortedOrder?.forEach((p, i) => (entries[p] = { ...entries[p], sortedOrder: i }))
  return { ...ws, entries }
}
const shown = (nodes: TreeNode[], ws: Workspace, mixed: boolean): string[] =>
  sortSiblings(nodes, ws, mixed).map((n) => n.path.slice(2))

// Arranged with Mix on: n1, A, n2, B, n3
const mixedWs = save(EMPTY_WORKSPACE, { order: ['T/n1.md', 'T/A', 'T/n2.md', 'T/B', 'T/n3.md'], sortedOrder: null })
const level = [A, B, n1, n2, n3]

describe('two memories for one folder', () => {
  it('Mix off shows folders, then notes, in the mixed order within each', () => {
    expect(shown(level, mixedWs, false)).toEqual(['A', 'B', 'n1.md', 'n2.md', 'n3.md'])
  })

  it('rearranging with Mix off leaves the mixed arrangement for when Mix comes back on', () => {
    const next = ['T/B', 'T/A', 'T/n3.md', 'T/n1.md', 'T/n2.md']
    const o = levelOrders(level, mixedWs, false, next, [])
    expect(o.order).toBeNull()
    const ws = save(mixedWs, o)
    expect(shown(level, ws, false)).toEqual(['B', 'A', 'n3.md', 'n1.md', 'n2.md'])
    expect(shown(level, ws, true)).toEqual(['n1.md', 'A', 'n2.md', 'B', 'n3.md'])
  })

  it('rearranging with Mix on keeps the Mix-off arrangement', () => {
    let ws = save(mixedWs, levelOrders(level, mixedWs, false, ['T/B', 'T/A', 'T/n3.md', 'T/n1.md', 'T/n2.md'], []))
    ws = save(ws, levelOrders(level, ws, true, ['T/A', 'T/n1.md', 'T/B', 'T/n2.md', 'T/n3.md'], []))
    expect(shown(level, ws, true)).toEqual(['A', 'n1.md', 'B', 'n2.md', 'n3.md'])
    expect(shown(level, ws, false)).toEqual(['B', 'A', 'n3.md', 'n1.md', 'n2.md'])
  })

  it('a note made at the top with Mix off is the top note, and sits under the folders once Mix is on', () => {
    const fresh = note('T/new.md')
    const all = [...level, fresh]
    const next = ['T/A', 'T/B', 'T/new.md', 'T/n1.md', 'T/n2.md', 'T/n3.md'] // App placeNew, Mix off, new at top
    const ws = save(mixedWs, levelOrders(all, mixedWs, false, next, ['T/new.md']))
    expect(shown(all, ws, false)).toEqual(['A', 'B', 'new.md', 'n1.md', 'n2.md', 'n3.md'])
    const on = shown(all, ws, true)
    expect(on.indexOf('new.md')).toBeGreaterThan(on.indexOf('B'))
    expect(on.filter((p) => p !== 'new.md')).toEqual(['n1.md', 'A', 'n2.md', 'B', 'n3.md'])
  })

  it('a folder made with Mix off keeps the mixed arrangement around it', () => {
    const C = dir('T/C')
    const all = [...level, C]
    const next = ['T/C', 'T/A', 'T/B', 'T/n1.md', 'T/n2.md', 'T/n3.md']
    const ws = save(mixedWs, levelOrders(all, mixedWs, false, next, ['T/C']))
    expect(shown(all, ws, false)).toEqual(['C', 'A', 'B', 'n1.md', 'n2.md', 'n3.md'])
    expect(shown(all, ws, true)).toEqual(['C', 'n1.md', 'A', 'n2.md', 'B', 'n3.md'])
  })

  it('a note made at the top with Mix on lands at the top of the notes in a remembered Mix-off order', () => {
    let ws = save(mixedWs, levelOrders(level, mixedWs, false, ['T/B', 'T/A', 'T/n3.md', 'T/n1.md', 'T/n2.md'], []))
    const fresh = note('T/new.md')
    const all = [...level, fresh]
    ws = save(ws, levelOrders(all, ws, true, ['T/new.md', 'T/n1.md', 'T/A', 'T/n2.md', 'T/B', 'T/n3.md'], ['T/new.md']))
    expect(shown(all, ws, false)).toEqual(['B', 'A', 'new.md', 'n3.md', 'n1.md', 'n2.md'])
  })

  it('a folder never rearranged with Mix off keeps working as it always did', () => {
    const o = levelOrders(level, mixedWs, true, ['T/A', 'T/n1.md', 'T/n2.md', 'T/B', 'T/n3.md'], [])
    expect(o.sortedOrder).toBeNull()
  })
})

describe('Pinned', () => {
  const pins = [A, n1, B]
  const ws: Workspace = {
    ...EMPTY_WORKSPACE,
    entries: {
      'T/A': { pinned: true, pinOrder: 1, sortedPinOrder: 1 },
      'T/n1.md': { pinned: true, pinOrder: 0, sortedPinOrder: 2 },
      'T/B': { pinned: true, pinOrder: 2, sortedPinOrder: 0 }
    }
  }
  it('Mix off: folders then notes, in the Mix-off order; Mix on: the mixed order', () => {
    expect(sortPinned(pins, ws, false).map((n) => n.path)).toEqual(['T/B', 'T/A', 'T/n1.md'])
    expect(sortPinned(pins, ws, true).map((n) => n.path)).toEqual(['T/n1.md', 'T/A', 'T/B'])
  })
})
