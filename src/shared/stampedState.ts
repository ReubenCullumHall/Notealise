// Changes that can't be lost between computers (2026-12-10, Reuben: "make it perfect").
//
// settings.json and workspace.json are shared by every computer that opens the notes folder
// (OneDrive, Dropbox, iCloud). A file with two writers can always lose one of them: the other
// computer's copy can land in the instant between this app's last look and its own copy going
// in (measured: 2–4 in 120 when both saved within a hundredth of a second), and a sync client
// that sees both sides changed may set one aside as a "conflict copy" nothing reads.
//
// So each computer also keeps its OWN file — `.mdnotes/sync/<computer>.<name>.json` — that only
// it ever writes, holding every setting it knows as a "leaf" with the time it last changed. A
// file with one writer can't be overwritten by anyone else. Every save reads all the computers'
// files, and for each leaf the newest change wins (last-writer-wins per leaf, a CRDT). Two
// computers changing DIFFERENT things never lose either; changing the SAME thing, the later
// change wins. settings.json / workspace.json are still written whole after every save — so an
// older version of the app, another program, or a lost sync folder still finds everything —
// and are read back as changes when something other than this scheme edited them.
//
// Leaves: an object's fields one by one; a list of named things (spaces by folder, Bin rows by
// id) item by item, plus the list's order as one leaf and each item's "is it there" as one leaf;
// any other value (a string, a list of strings) as one leaf.

/** One leaf's latest change: when (ms), on which computer, and the value — or that it was removed. */
export interface Stamp {
  t: number
  d: string
  v?: unknown
  del?: true
}

/** leaf address → its latest change. The address is a JSON array of path segments. */
export type Leaves = Map<string, Stamp>

/** How to name the items of a list at `path` (e.g. ['spaces'] → each space's folder) so it is
 *  kept item by item; undefined = the list is one value. */
export type KeyOf = (path: string[]) => ((item: unknown) => string | undefined) | undefined

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

// Path segments: `k:<name>` an object's field, `i:<key>` a named list item, `o:` the list's
// order, `x:` "this item is there", `e:` an empty object.
const at = (path: string[]): string => JSON.stringify(path)

/** Every leaf of `value` and what it holds (no times — see `stampChanges`). */
export function leavesOf(value: unknown, keyOf: KeyOf): Map<string, unknown> {
  const out = new Map<string, unknown>()
  const walk = (v: unknown, path: string[], names: string[]): void => {
    if (v === undefined) return
    if (isPlain(v)) {
      const keys = Object.keys(v).filter((k) => v[k] !== undefined && !UNSAFE.has(k))
      if (!keys.length) out.set(at([...path, 'e:']), {})
      for (const k of keys) walk(v[k], [...path, `k:${k}`], [...names, k])
      return
    }
    if (Array.isArray(v)) {
      const name = keyOf(names)
      const keys = name ? v.map((item) => name(item)) : []
      if (name && keys.every((k): k is string => typeof k === 'string') && new Set(keys).size === keys.length) {
        out.set(at([...path, 'o:']), keys)
        v.forEach((item, i) => {
          out.set(at([...path, `i:${keys[i]}`, 'x:']), true)
          walk(item, [...path, `i:${keys[i]}`], [...names, keys[i]])
        })
        return
      }
    }
    out.set(at(path), v)
  }
  walk(value, [], [])
  return out
}

/** The newest of two changes to one leaf (ties go to the computer whose name sorts last, so
 *  every computer picks the same one). */
const newer = (a: Stamp, b: Stamp): Stamp => (b.t > a.t || (b.t === a.t && b.d > a.d) ? b : a)

/** Every computer's leaves together: for each leaf, the newest change. */
export function mergeLeaves(...all: Leaves[]): Leaves {
  const out: Leaves = new Map()
  for (const leaves of all) {
    for (const [k, s] of leaves) {
      const cur = out.get(k)
      out.set(k, cur ? newer(cur, s) : s)
    }
  }
  return out
}

/** Record, in `mine`, what changed from `before` to `after` as made on computer `d` at `t`. A
 *  change always lands AFTER the change it replaces (`known` = every computer's leaves), so a
 *  computer whose clock is behind can't have its fresh change lose to an older one. */
export function stampChanges(
  mine: Leaves,
  known: Leaves,
  before: unknown,
  after: unknown,
  keyOf: KeyOf,
  t: number,
  d: string
): void {
  const a = leavesOf(before, keyOf)
  const b = leavesOf(after, keyOf)
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const was = a.get(k)
    const now = b.get(k)
    if (sameLeaf(was, now)) continue
    const prev = known.get(k)
    const when = prev && prev.t >= t ? prev.t + 1 : t
    mine.set(k, now === undefined ? { t: when, d, del: true } : { t: when, d, v: now })
  }
}

function sameLeaf(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

/** The value the leaves describe. A named item is there only while its "is it there" leaf is —
 *  a field changed on another computer can't bring back an item removed here. Items missing
 *  from the order leaf (added elsewhere) go after the ordered ones, oldest first. */
export function valueOf(leaves: Leaves): unknown {
  type Node = { fields: Map<string, Node>; items: Map<string, Node>; order?: string[]; there?: boolean; leaf?: { v: unknown }; empty?: boolean; t: number }
  const node = (): Node => ({ fields: new Map(), items: new Map(), t: Infinity })
  const root = node()
  for (const [k, s] of leaves) {
    if (s.del) continue
    let path: string[]
    try {
      path = JSON.parse(k)
    } catch {
      continue
    }
    if (!Array.isArray(path)) continue
    let n = root
    for (let i = 0; i < path.length; i++) {
      const seg = String(path[i])
      const last = i === path.length - 1
      if (seg === 'o:' && last) n.order = Array.isArray(s.v) ? (s.v as unknown[]).map(String) : []
      else if (seg === 'x:' && last) n.there = s.v === true
      else if (seg === 'e:' && last) n.empty = true
      else if (seg.startsWith('k:') || seg.startsWith('i:')) {
        const map = seg.startsWith('k:') ? n.fields : n.items
        const name = seg.slice(2)
        if (!map.has(name)) map.set(name, node())
        n = map.get(name)!
        n.t = Math.min(n.t, s.t)
        if (last) n.leaf = { v: s.v }
      }
    }
  }
  const build = (n: Node): unknown => {
    if (n.leaf && !n.fields.size && !n.items.size) return n.leaf.v
    if (n.items.size || n.order) {
      const alive = [...n.items].filter(([, c]) => c.there)
      const known = new Set(alive.map(([k]) => k))
      const order = (n.order ?? []).filter((k) => known.has(k))
      const rest = alive.filter(([k]) => !order.includes(k)).sort((a, b) => a[1].t - b[1].t).map(([k]) => k)
      const byKey = new Map(alive)
      return [...order, ...rest].map((k) => build(byKey.get(k)!))
    }
    if (n.fields.size || n.empty) {
      const out: Record<string, unknown> = {}
      for (const [k, c] of n.fields) {
        if (UNSAFE.has(k)) continue
        const v = build(c)
        if (v !== undefined) out[k] = v
      }
      return out
    }
    return n.leaf ? n.leaf.v : undefined
  }
  return build(root)
}

/** Old removals are forgotten after this long, so a computer's file doesn't grow for ever. A
 *  computer that hasn't synced for longer could bring back something removed that long ago. Never
 *  while another computer's file still holds the value it removed: that file keeps its old change for
 *  good, and forgetting the removal brought an unpinned note's pin, or an emptied Bin's rows, back
 *  (bug scan 2026-12-11, item 18). */
export const FORGET_REMOVED_MS = 180 * 24 * 60 * 60 * 1000

/** A computer's own file, as written. */
export interface SyncFile {
  v: 1
  device: string
  leaves: [string, Stamp][]
}

export function toSyncFile(device: string, leaves: Leaves, now: number, others: Leaves = new Map()): SyncFile {
  const kept = [...leaves].filter(([k, s]) => !s.del || now - s.t < FORGET_REMOVED_MS || (others.has(k) && !others.get(k)!.del))
  return { v: 1, device, leaves: kept }
}

/** A computer's file as read — junk in it is dropped, never thrown. */
export function fromSyncFile(raw: unknown): Leaves {
  const out: Leaves = new Map()
  if (!isPlain(raw) || !Array.isArray(raw.leaves)) return out
  for (const e of raw.leaves) {
    if (!Array.isArray(e) || typeof e[0] !== 'string' || !isPlain(e[1])) continue
    const s = e[1]
    if (typeof s.t !== 'number' || !Number.isFinite(s.t) || typeof s.d !== 'string') continue
    out.set(e[0], s.del === true ? { t: s.t, d: s.d, del: true } : { t: s.t, d: s.d, v: s.v })
  }
  return out
}
