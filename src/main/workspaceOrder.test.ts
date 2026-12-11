import { expect, it, vi } from 'vitest'

// Two computers rearranging the same folder before either has seen the other's change: each won for the
// notes it had moved, and two notes ended up in the same place (bug scan 2026-12-11, item 19).
vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))
const { stampWholeFolders, workspaceKeyOf } = await import('./workspace')
const { mergeLeaves, stampChanges, valueOf } = await import('../shared/stampedState')

const ws = (order: string[], extra: Record<string, unknown> = {}) => ({
  entries: Object.fromEntries(order.map((n, i) => [`M/${n}.md`, { order: i }])),
  trash: [],
  recovery: [],
  ...extra
})
const arrange = (before: ReturnType<typeof ws>, after: ReturnType<typeof ws>, t: number, d: string) => {
  const mine = new Map()
  stampChanges(mine, new Map(), before, after, workspaceKeyOf, t, d)
  stampWholeFolders(mine, new Map(), before as never, after as never, t, d)
  return mine
}
const shown = (leaves: Map<string, unknown>): string[] => {
  const e = (valueOf(leaves as never) as { entries: Record<string, { order: number }> }).entries
  return Object.entries(e)
    .sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0]))
    .map(([p, m]) => `${m.order}:${p.slice(2, -3)}`)
}

it('the later arrangement wins whole, and no two notes share a place', () => {
  const base = ws(['a', 'b', 'c', 'd'])
  const mac = arrange(base, ws(['d', 'a', 'b', 'c']), 1000, 'mac000000000') // d dragged to the top
  const pc = arrange(base, ws(['b', 'a', 'c', 'd']), 2000, 'pc0000000000') // a and b swapped, later
  expect(shown(mergeLeaves(mac, pc))).toEqual(['0:b', '1:a', '2:c', '3:d'])
  expect(shown(mergeLeaves(pc, mac))).toEqual(['0:b', '1:a', '2:c', '3:d'])
})

it('another folder’s order and a pin made meanwhile are left alone', () => {
  const base = { entries: { 'M/a.md': { order: 0 }, 'M/b.md': { order: 1 }, 'N/x.md': { order: 0 }, 'N/y.md': { order: 1 } }, trash: [], recovery: [] }
  const mac = arrange(base as never, { ...base, entries: { ...base.entries, 'N/x.md': { order: 1 }, 'N/y.md': { order: 0 } } } as never, 1000, 'mac000000000')
  const pc = arrange(base as never, { ...base, entries: { ...base.entries, 'M/a.md': { order: 1 }, 'M/b.md': { order: 0, pinned: true } } } as never, 2000, 'pc0000000000')
  const e = (valueOf(mergeLeaves(mac, pc)) as { entries: Record<string, { order: number; pinned?: boolean }> }).entries
  expect([e['M/b.md'].order, e['M/a.md'].order, e['N/y.md'].order, e['N/x.md'].order]).toEqual([0, 1, 0, 1])
  expect(e['M/b.md'].pinned).toBe(true)
})
