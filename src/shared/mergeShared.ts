// Merging two copies of a file the app shares between computers.
//
// settings.json and workspace.json live in the notes folder, so OneDrive (or Dropbox,
// iCloud…) carries them between computers — and both copies of the app read the file,
// work out a change, and write the WHOLE file back. Until 2026-12-10 the last one to
// write won outright: the window had read the file when it opened, so changing one
// space's look on the Mac wrote back the Mac's old copy of every OTHER space too, and a
// look just changed on the PC was quietly undone. The Bin list lost entries the same way
// in the short gap while a change of its own was waiting to be written.
//
// So a save now merges three copies, the way version control does:
//   base   — the file as this app last saw it (what its own picture was built from)
//   ours   — what this app wants to write (base + its change)
//   theirs — the file as it is on disk now (base + whatever the other computer did)
// Anything only one side changed takes that side's value; anything both changed takes
// ours (the change the person here has just made). Lists of named things (spaces by
// their folder, Bin rows by their id) are merged item by item; any other list is one
// value.

/** Says how to name the items of a list at `path` (e.g. ['spaces'] → the folder), so the
 *  list is merged item by item. Undefined: the list is one value. */
export type KeyOf = (path: string[], item: unknown) => string | undefined

const isPlain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/** Never assigned from file data (see normalizeWorkspace on why). */
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

/** The same value, whatever order its keys were written in. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameValue(x, b[i]))
  }
  if (isPlain(a) && isPlain(b)) {
    // A key holding `undefined` is the same as no key: JSON drops both.
    const ka = Object.keys(a).filter((k) => a[k] !== undefined)
    const kb = Object.keys(b).filter((k) => b[k] !== undefined)
    return ka.length === kb.length && ka.every((k) => sameValue(a[k], b[k]))
  }
  return false
}

export function mergeThreeWay(base: unknown, ours: unknown, theirs: unknown, keyOf: KeyOf, path: string[] = []): unknown {
  if (sameValue(ours, base)) return theirs
  if (sameValue(theirs, base) || sameValue(ours, theirs)) return ours
  if (isPlain(ours) && isPlain(theirs)) {
    const b = isPlain(base) ? base : {}
    const out: Record<string, unknown> = {}
    for (const k of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
      if (UNSAFE.has(k)) continue
      const v = mergeThreeWay(b[k], ours[k], theirs[k], keyOf, [...path, k])
      if (v !== undefined) out[k] = v
    }
    return out
  }
  if (Array.isArray(ours) && Array.isArray(theirs)) {
    const merged = mergeList(Array.isArray(base) ? base : [], ours, theirs, keyOf, path)
    if (merged) return merged
  }
  return ours
}

/** Item by item, when every item has a name; null when one doesn't (then the list is one value). */
function mergeList(base: unknown[], ours: unknown[], theirs: unknown[], keyOf: KeyOf, path: string[]): unknown[] | null {
  const index = (list: unknown[]): Map<string, unknown> | null => {
    const m = new Map<string, unknown>()
    for (const item of list) {
      const k = keyOf(path, item)
      if (k === undefined) return null
      if (!m.has(k)) m.set(k, item) // a repeated name: the first wins, as the file readers do
    }
    return m
  }
  const B = index(base)
  const O = index(ours)
  const T = index(theirs)
  if (!B || !O || !T) return null
  // The order: ours if this app re-ordered, added or removed something, else theirs —
  // then anything the other computer added that isn't placed yet.
  const order = sameValue([...O.keys()], [...B.keys()]) ? [...T.keys()] : [...O.keys()]
  for (const k of T.keys()) if (!B.has(k) && !order.includes(k)) order.push(k)
  const out: unknown[] = []
  for (const k of order) {
    const v = mergeThreeWay(B.get(k), O.get(k), T.get(k), keyOf, [...path, k])
    if (v !== undefined) out.push(v)
  }
  return out
}
