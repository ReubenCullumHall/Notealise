import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import {
  getVaultRoot,
  purgeRecoveryItem,
  purgeTrashItem,
  renameWithRetry,
  restoreEntry,
  restoreFromRecovery,
  trashEntry,
  trashEntryToOS
} from './vault'
import { isArchiveName } from '../shared/settings'
import { mergeThreeWay, sameValue } from '../shared/mergeShared'
import { mergeLeaves, stampChanges, valueOf, type KeyOf, type Leaves } from '../shared/stampedState'
import { deviceId, readMark, readShared, syncStamp, SyncFileHeld, withFileChanges, withMark, writeMine } from './syncFiles'
import { getSettings } from './settings'
import {
  EMPTY_WORKSPACE,
  isSelfOrDescendant,
  normalizeWorkspace,
  remapPath,
  RECOVERY_TTL_MS,
  type EntryMeta,
  type MediaOrigin,
  type RecoveryItem,
  type RestoreResult,
  type TrashItem,
  type Workspace
} from '../shared/workspace'

// Persistence for the organisation sidecar. Source of truth is
// <vault>/.mdnotes/workspace.json (rule 2; rule 6: only main touches fs). Writes
// are debounced (a drag-reorder fires many updates) and atomic — temp file,
// fsync, rename over — exactly like note saves in vault.ts, so a crash mid-write
// can never truncate the file. .mdnotes/ is ignored by the watcher, so these
// writes never echo back to the renderer as a tree change.
//
// This replaces the old spaces.json and is deliberately built on the same
// machinery, which had already solved the awkward parts: coalesced writes bound
// to the root captured at schedule time (so switching vaults mid-debounce can't
// misroute a write), a serialised write chain, and a flush before anything that
// touches the filesystem.

const WORKSPACE_FILE = 'workspace.json'

function workspacePathFor(root: string | null): string | null {
  return root ? path.join(root, '.mdnotes', WORKSPACE_FILE) : null
}

let latest: Workspace | null = null
let latestRoot: string | null = null
let writeTimer: ReturnType<typeof setTimeout> | null = null
let writeChain: Promise<void> = Promise.resolve()

/** What this app last read or wrote — workspace.json and every computer's own file in
 *  `.mdnotes/sync/` (their times and sizes) — so a copy that arrived from another computer since is
 *  noticed and read before the next change. Until 2026-11-19 the file was read once per run: bin a
 *  note on the PC, pin anything on the Mac, and the PC's bin entry (and its pins) were gone, the note
 *  left unreachable in .mdnotes/trash/ (bug scan 2026-11-19, item 3). */
let latestStamp: string | null = null
let writing = 0
/** The picture `latest` was worked out from. A write records only what changed from it
 *  (shared/stampedState.ts): every computer keeps its own file of changes, which no other computer
 *  writes, so a Bin row or a pin made on the other computer can't be written over — not in the
 *  ~150 ms a change of ours waits, nor in the instant both save at once (2026-12-10). */
let diskBase: Workspace | null = null

/** Bin and Recovery rows are kept one by one, named by their id. */
export const workspaceKeyOf: KeyOf = (names) => {
  if (names.length !== 1 || (names[0] !== 'trash' && names[0] !== 'recovery')) return undefined
  return (item) => {
    const id = item && typeof item === 'object' ? (item as { id?: unknown }).id : undefined
    return typeof id === 'string' ? id : undefined
  }
}

/** A folder rearranged here is recorded as ONE change: every note's place in it, stamped together, not
 *  only the places that moved. Two computers rearranging the same folder at once otherwise each won
 *  for the notes they had moved, and two notes ended in the same place — an order nobody made (bug
 *  scan 2026-12-11, item 19). Now the later arrangement wins whole. */
export function stampWholeFolders(mine: Leaves, known: Leaves, before: Workspace, after: Workspace, t: number, d: string): void {
  // Both memories of a folder's order (Mix on: `order`, Mix off: `sortedOrder`), each whole.
  for (const field of ['order', 'sortedOrder'] as const) stampWholeFolder(mine, known, before, after, t, d, field)
}
function stampWholeFolder(
  mine: Leaves,
  known: Leaves,
  before: Workspace,
  after: Workspace,
  t: number,
  d: string,
  field: 'order' | 'sortedOrder'
): void {
  const dirOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
  const moved = new Set<string>()
  for (const [p, m] of Object.entries(after.entries)) {
    if (m[field] !== undefined && m[field] !== before.entries[p]?.[field]) moved.add(dirOf(p))
  }
  if (!moved.size) return
  let when = t
  for (const [p, m] of Object.entries(after.entries)) {
    if (m[field] === undefined || !moved.has(dirOf(p))) continue
    const prev = known.get(orderLeaf(p, field))
    if (prev && prev.t >= when) when = prev.t + 1 // after every change it replaces, as stampChanges does
  }
  for (const [p, m] of Object.entries(after.entries)) {
    if (m[field] !== undefined && moved.has(dirOf(p))) mine.set(orderLeaf(p, field), { t: when, d, v: m[field] })
  }
}
const orderLeaf = (p: string, field: 'order' | 'sortedOrder' = 'order'): string =>
  JSON.stringify(['k:entries', `k:${p}`, `k:${field}`])

/** The same naming, in the form mergeThreeWay asks for. */
const threeWayKeyOf = (at: string[], item: unknown): string | undefined => workspaceKeyOf(at)?.(item)

async function stampOf(p: string | null): Promise<string | null> {
  if (!p) return null
  try {
    const st = await fs.stat(p)
    return `${st.mtimeMs}:${st.size}`
  } catch {
    return null
  }
}

/** workspace.json and every computer's file, as one stamp. */
async function sharedStamp(root: string | null): Promise<string | null> {
  if (!root) return null
  return `${await stampOf(workspacePathFor(root))}#${await syncStamp(root, 'workspace')}`
}

type FileRead = { raw: unknown; mtime: number } | 'missing' | 'unreadable'

/** workspace.json as it is. A copy caught half-way through arriving from the other computer (or held
 *  by OneDrive for a moment) is read again for ~0.7 s before it is given up on — as settings.json is. */
async function readFile(root: string): Promise<FileRead> {
  const p = workspacePathFor(root)!
  for (let attempt = 0; ; attempt++) {
    try {
      let text = await fs.readFile(p, 'utf8')
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1) // tolerate a UTF-8 BOM
      const raw: unknown = JSON.parse(text)
      return { raw, mtime: (await fs.stat(p).catch(() => null))?.mtimeMs ?? 0 }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return 'missing'
      if (attempt >= 3) return 'unreadable'
      await new Promise((r) => setTimeout(r, 100 * 2 ** attempt))
    }
  }
}

/** Every computer's file for the Bin list, pins and order, merged, with anything that edited
 *  workspace.json some other way (an older version, another program — or, the first time, all of it)
 *  read in. `keep`: what to answer when there is nothing readable at all, on a RE-read, where a copy
 *  caught half-way through arriving must not empty the bin's list (and isn't damage worth keeping a
 *  copy of). Null = nothing could be read and there was no `keep`... see the end. */
async function readShared_(
  root: string,
  keep?: Workspace,
  since?: unknown
): Promise<{ ws: Workspace; sh: Awaited<ReturnType<typeof readShared>> | null; raw?: unknown } | null> {
  let sh: Awaited<ReturnType<typeof readShared>>
  try {
    sh = await readShared(root, 'workspace')
  } catch (e) {
    // A computer's sync file is there but held (bug scan 2026-12-11, item 1). A re-read is "not read";
    // the first read shows workspace.json, the whole as last written, and nothing is written until the
    // sync files can be read (persist reads them again first).
    if (!(e instanceof SyncFileHeld)) throw e
    if (keep) return null
    const file = await readFile(root)
    return { ws: typeof file === 'object' ? normalizeWorkspace(file.raw) : { entries: {}, trash: [], recovery: [] }, sh: null }
  }
  const file = await readFile(root)
  // `since`: the file as a save read it, when it changed before that save could replace it — its edits
  // are what differs from that, not from everyone's files (which hold the save's own new change).
  if (typeof file === 'object') await withFileChanges(sh, file.raw, file.mtime, since ?? valueOf(sh.all), workspaceKeyOf)
  const raw = typeof file === 'object' ? file.raw : undefined
  if (sh.all.size) return { ws: normalizeWorkspace(valueOf(sh.all)), sh, raw }
  if (keep) return file === 'unreadable' ? null : { ws: keep, sh }
  // A file that exists but won't parse would be overwritten by the next write
  // (emptying the bin's list) — keep a copy beside it first (bug scan 2026-10-27).
  if (file === 'unreadable') {
    const p = workspacePathFor(root)!
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    await fs.copyFile(p, path.join(path.dirname(p), `workspace.damaged-${stamp}.json`)).catch(() => {})
  }
  return { ws: { entries: {}, trash: [], recovery: [] }, sh } // no file yet — everything falls back to defaults
}

async function ensureLoaded(): Promise<Workspace> {
  const root = getVaultRoot()
  if (!root) return { ...EMPTY_WORKSPACE }
  if (latest && latestRoot === root) {
    // A change of ours still waiting to be written is newer than the file.
    if (writeTimer || writing) return latest
    const now = await sharedStamp(root)
    if (now === latestStamp) return latest
    const fresh = await readShared_(root, latest)
    // Not read (still arriving, or damaged): leave the stamp where it was, so the next look — and the
    // next write — sees the file as changed and reads it again rather than writing over it unread.
    if (!fresh) return latest
    latestStamp = now
    latest = fresh.ws
    diskBase = latest
    return latest
  }
  latestStamp = await sharedStamp(root)
  latest = (await readShared_(root))!.ws
  diskBase = latest
  latestRoot = root
  return latest
}

/** False, and nothing written, when `unchangedSince` is given and the file is no longer that (see persist). */
async function writeAtomic(ws: Workspace, root: string | null, unchangedSince?: string | null): Promise<boolean> {
  const p = workspacePathFor(root)
  if (!p) return true
  const dir = path.dirname(p)
  await fs.mkdir(dir, { recursive: true })
  const tmp = path.join(dir, `.${WORKSPACE_FILE}.${randomBytes(6).toString('hex')}.tmp`)
  const fh = await fs.open(tmp, 'w')
  try {
    // Marked, so it isn't read back as another program's edit (main/syncFiles.ts).
    await fh.writeFile(JSON.stringify(withMark(ws as unknown as Record<string, unknown>), null, 2), 'utf8')
    await fh.sync()
  } finally {
    await fh.close()
  }
  if (unchangedSince !== undefined && (await stampOf(p)) !== unchangedSince) {
    await fs.unlink(tmp).catch(() => {})
    return false
  }
  await renameWithRetry(tmp, p) // .mdnotes/ is inside the vault, so it syncs too
  return true
}

/** Queue an atomic write of the current in-memory state, coalescing bursts. */
function scheduleWrite(): void {
  if (writeTimer) clearTimeout(writeTimer)
  writeTimer = setTimeout(() => {
    writeTimer = null
    void persist()
  }, 150)
}

function persist(): Promise<void> {
  const snapshot = latest
  const root = latestRoot
  if (!snapshot || !root) return Promise.resolve()
  writing++
  writeChain = writeChain
    .then(async () => {
      const base = root === latestRoot ? diskBase : null
      // Nothing of ours to write (a flush before a bin or Put back, with no change waiting): leave
      // the files alone.
      if (base && sameValue(snapshot, base)) return
      // Record what this app changed since the picture it worked from — only that — in its own file,
      // then work out the whole from every computer's file and write workspace.json from it.
      // The file's stamp from BEFORE it is read: if it is not the same just before the replace, something
      // wrote it meanwhile (an older version on the other computer writes it whole) — see below.
      let seen = await stampOf(workspacePathFor(root))
      let now = await readShared_(root, snapshot)
      let sh = now?.sh ?? (await readShared(root, 'workspace'))
      const from = base ?? now?.ws ?? EMPTY_WORKSPACE
      const at = Date.now()
      const me = await deviceId()
      stampChanges(sh.mine, sh.all, from, snapshot, workspaceKeyOf, at, me)
      stampWholeFolders(sh.mine, sh.all, from, snapshot, at, me)
      let toWrite = normalizeWorkspace(valueOf(mergeLeaves(sh.others, sh.mine)))
      await writeMine(root, 'workspace', sh.mine, sh.others)
      // workspace.json written by something else while this save was out — an older version of the app on
      // the other computer, which writes it whole: replacing it lost that computer's change for good (a
      // Bin row, on a busy Windows PC, 2026-12-12). So its edits are read in and merged, and the save tried
      // again; after three tries it is written as before. This app's own change is already recorded.
      for (let tries = 0; !(await writeAtomic(toWrite, root, tries < 3 ? seen : undefined)); tries++) {
        const read = now?.raw
        seen = await stampOf(workspacePathFor(root))
        now = await readShared_(root, snapshot, read === undefined ? undefined : readMark(read).content)
        if (now?.sh) sh = now.sh
        toWrite = normalizeWorkspace(valueOf(mergeLeaves(sh.others, sh.mine)))
        await writeMine(root, 'workspace', sh.mine, sh.others)
      }
      if (root === latestRoot) {
        latestStamp = await sharedStamp(root)
        diskBase = toWrite
        // A change made while this write was out was worked out from `snapshot`; carry the
        // other computer's changes into it too, or the next write would drop them again.
        latest = latest === snapshot ? toWrite : normalizeWorkspace(mergeThreeWay(snapshot, latest, toWrite, threeWayKeyOf))
      }
    })
    .catch((e) => {
      // Non-fatal: the in-memory state is still correct and the next change
      // retries. Losing workspace.json only loses ordering and pins.
      console.error('workspace.json write failed', e)
    })
    .finally(() => {
      writing--
    })
  return writeChain
}

/** Flush any pending debounced write immediately and wait for it to land. */
async function flushNow(): Promise<void> {
  if (writeTimer) {
    clearTimeout(writeTimer)
    writeTimer = null
  }
  await persist()
}

function commit(next: Workspace): Workspace {
  latest = next
  scheduleWrite()
  return next
}

/** One change at a time.
 *
 *  Every change below reads the state, does its work, and writes the state it
 *  worked out. For the ones that move files — the bin, Put back, the recovery net
 *  — the work is slow (seconds, when OneDrive holds a file and the rename
 *  retries), and until 2026-11-12 nothing stopped a second change running in the
 *  middle: a pin, a re-order, a rename's re-keying or a second delete landed,
 *  and then the slow one finished and wrote its OWN picture over it, built from
 *  a copy taken before it started. The second change was simply gone
 *  (docs/app-check-2026-11-09.md, "A change made while a slow move is in flight").
 *
 *  So they queue. Each exported change at the foot of this file runs its `…Now`
 *  body through here, after whatever was asked before it has finished, and so
 *  reads what that one wrote. A change that throws does not block the next.
 *  Nothing in a `…Now` body may call one of the exported changes — it would wait
 *  for itself. (The vault switch's reset is deliberately not in the queue: it
 *  must not wait behind a slow move in the folder being left.) */
let turns: Promise<unknown> = Promise.resolve()
function inTurn<T>(change: () => Promise<T>): Promise<T> {
  const run = turns.then(change)
  turns = run.catch(() => {})
  return run
}

// ---------------------------------------------------------------------------
// Public API (called by the IPC handlers)
// ---------------------------------------------------------------------------

export async function getWorkspace(): Promise<Workspace> {
  return ensureLoaded()
}

/** Merge `partial` into each of `paths`. One write for a whole multi-select
 *  action rather than one per row. */
async function updateEntriesNow(paths: string[], partial: EntryMeta): Promise<Workspace> {
  const ws = await ensureLoaded()
  const entries = { ...ws.entries }
  for (const p of paths) {
    if (!p) continue
    entries[p] = { ...entries[p], ...partial }
  }
  return commit(normalizeWorkspace({ ...ws, entries }))
}

/** Record a sibling order by assigning each path its index. Notes and folders
 *  share one sequence per parent, which is what lets them interleave. `sorted`: the
 *  Mix-off memory (`sortedOrder`) instead of the Mix-on one (Reuben, 2026-12-18). */
async function reorderEntriesNow(paths: string[], sorted = false): Promise<Workspace> {
  const ws = await ensureLoaded()
  const entries = { ...ws.entries }
  const field = sorted ? 'sortedOrder' : 'order'
  paths.forEach((p, i) => {
    if (p) entries[p] = { ...entries[p], [field]: i }
  })
  return commit(normalizeWorkspace({ ...ws, entries }))
}

/** Re-key an entry and everything beneath it after a move/rename, so pins and
 *  order survive. Called by the same IPC handler that performs the rename. */
async function migrateKeyNow(from: string, to: string): Promise<Workspace> {
  const ws = await ensureLoaded()
  if (from === to) return ws
  const intoArchive = isArchiveName(to.split('/')[0])
  const entries: Record<string, EntryMeta> = {}
  for (const [key, meta] of Object.entries(ws.entries)) {
    // Where an archived entry came from is a path too: rename the space it came
    // out of ("Year 12" → "Year 13") and Put back still finds its way home
    // instead of making a "Year 12" folder that would become a new space.
    //
    // But not when the move IS an archiving (`to` is inside the Archive folder):
    // then `from` is a place something has just LEFT, not one that was renamed, and
    // other notes' "came from" records that happen to point there must stay put —
    // they would otherwise be dragged into the Archive and Put back could no
    // longer offer "where it came from" (a note archived, then its folder; or two
    // same-named notes archived in turn).
    const was = meta.archivedFrom
    const now = was === undefined || intoArchive ? was : remapPath(was, from, to)
    entries[remapPath(key, from, to)] = now === was ? meta : { ...meta, archivedFrom: now }
  }
  return commit({ ...ws, entries })
}

/** Move entries into the bin. The filesystem move happens first; only entries
 *  that actually moved get a trash record, so a failed move can't leave a bin
 *  row pointing at nothing. Their metadata is dropped — a restored note comes
 *  back unpinned and unarchived, which is what localhost does too. */
async function trashEntriesNow(
  paths: string[],
  /** vault path → where inside a note that photo/video was embedded. Only the
   *  editor's grip-delete supplies this, and only for the one file it deleted;
   *  a sidebar delete of notes and folders passes nothing. Keyed by path rather
   *  than passed as a second positional argument so the batch API keeps ONE
   *  shape — a caller that has origins for some paths and not others can't get
   *  them out of step with the list. */
  origins?: Record<string, MediaOrigin>
): Promise<Workspace> {
  await flushNow()
  const ws = await ensureLoaded()
  const entries = { ...ws.entries }
  const trash: TrashItem[] = [...ws.trash]

  // Deepest first, so trashing a folder and something inside it can't have the
  // child's move fail because its parent already left.
  const ordered = [...new Set(paths.filter(Boolean))].sort(
    (a, b) => b.split('/').length - a.split('/').length
  )
  for (const p of ordered) {
    // Skip anything already carried away by a folder trashed in this same batch.
    if (ordered.some((other) => other !== p && isSelfOrDescendant(p, other))) continue
    let moved: { id: string; type: 'dir' | 'file'; name: string }
    try {
      moved = await trashEntry(p)
    } catch (e) {
      console.error(`could not bin ${p}`, e)
      continue
    }
    trash.unshift({
      id: moved.id,
      from: p,
      // From the name the file ACTUALLY landed under, not from the raw request.
      // Two derivations of one value is one too many: `trashEntry` uses
      // `path.basename` of the resolved path, while this used the incoming
      // string — so `trashEntries(['a/b/'])` recorded `name: ''` (the `??`
      // doesn't catch an empty string), the file landed at `<id>-b`, and Restore
      // looked for `<id>-` forever. A Windows backslash path diverged the same
      // way. `heldPath` now also refuses an empty segment outright.
      name: moved.name,
      type: moved.type,
      deletedAt: Date.now(),
      // Only after the move actually succeeded, so a bin row never promises to
      // put a note back for a file that never left.
      ...(origins?.[p] ? { media: origins[p] } : {})
    })
    for (const key of Object.keys(entries)) {
      if (isSelfOrDescendant(key, p)) delete entries[key]
    }
  }
  const next = { entries, trash, recovery: ws.recovery }
  latest = next
  await flushNow()
  return next
}

/** Where a binned note really goes back to. Its folder is made again when it
 *  has gone, which is right for a subfolder but wrong for a SPACE: restoring
 *  into "Personal" after that space was archived would quietly make a new,
 *  look-less "Personal" and leave the real one in the archive. A gone space is
 *  never recreated (docs/plans/archive.md), so the note lands at the top of the
 *  space you're in instead — where Put back sends one with nowhere to go.
 *  Anything that isn't a note inside a missing space goes where it was. */
async function restoreTarget(from: string): Promise<string> {
  const parts = from.split('/')
  const root = getVaultRoot()
  if (parts.length < 2 || !root) return from
  const top = parts[0]
  const here = await fs.stat(path.join(root, top)).then(() => true, () => false)
  if (here) return from
  try {
    const s = await getSettings()
    const real = s.spaces.filter((x) => x.folder)
    if (!real.length || top === s.archive.folder || real.some((x) => x.folder === top)) return from
    const into = real.find((x) => x.folder === s.activeSpaceFolder) ?? real[0]
    return `${into.folder}/${parts[parts.length - 1]}`
  } catch {
    return from
  }
}

/** Put binned items back where they came from. */
async function restoreEntriesNow(ids: string[]): Promise<RestoreResult> {
  await flushNow()
  const ws = await ensureLoaded()
  const wanted = new Set(ids)
  const kept: TrashItem[] = []
  // Where each one ACTUALLY landed — restoreEntry suffixes rather than
  // overwrites when the name has been taken since, and a caller that assumes
  // `from` would put a photo's markdown back pointing at a file that isn't
  // there. The one thing about restore that can fail invisibly.
  const landed: Record<string, string> = {}
  for (const item of ws.trash) {
    if (!wanted.has(item.id)) {
      kept.push(item)
      continue
    }
    try {
      landed[item.id] = await restoreEntry(item.id, item.name, await restoreTarget(item.from))
    } catch (e) {
      console.error(`could not restore ${item.name}`, e)
      kept.push(item) // leave it in the bin rather than losing the record
    }
  }
  const next = { entries: ws.entries, trash: kept, recovery: ws.recovery }
  latest = next
  await flushNow()
  return { workspace: next, landed }
}

/** Move binned items into the 7-day recovery safety net (**no ids at all** =
 *  empty the bin; an explicit empty array is "these zero items", a no-op).
 *  Nothing is actually deleted here — see restoreRecoveryEntries,
 *  purgeRecoveryEntries and the sweep below for what happens to them next. */
async function purgeEntriesNow(ids?: string[]): Promise<Workspace> {
  await flushNow()
  const ws = await ensureLoaded()
  if (ids && !ids.length) return ws
  const wanted = ids ? new Set(ids) : null
  const kept: TrashItem[] = []
  const recovery: RecoveryItem[] = [...ws.recovery]
  for (const item of ws.trash) {
    if (wanted && !wanted.has(item.id)) {
      kept.push(item)
      continue
    }
    let moved: boolean
    try {
      moved = await purgeTrashItem(item.id, item.name)
    } catch (e) {
      // The file is still in trash/ (locked, permission denied, disk full), so
      // keep the bin row rather than inventing a recovery record with a 7-day
      // countdown against a file that never moved. Same idiom as restore above:
      // leave the item where it demonstrably still is, and let the user retry.
      console.error(`could not move ${item.name} into recovery`, e)
      kept.push(item)
      continue
    }
    // `false` = the file was already gone, so there's nothing to recover; drop
    // the bin row without adding a recovery row that points at nothing.
    if (moved) {
      recovery.unshift({
        id: item.id,
        from: item.from,
        name: item.name,
        type: item.type,
        // Follows the file down the second stage: restoring from Settings seven
        // days later must put the note back exactly as the bin would have.
        ...(item.media ? { media: item.media } : {}),
        purgedAt: Date.now()
      })
    }
  }
  const next = { entries: ws.entries, trash: kept, recovery }
  latest = next
  await flushNow()
  return next
}

/** Put recovery items back where they came from — the same restore as the
 *  bin does, just one step later. */
async function restoreRecoveryEntriesNow(ids: string[]): Promise<RestoreResult> {
  await flushNow()
  const ws = await ensureLoaded()
  const wanted = new Set(ids)
  const kept: RecoveryItem[] = []
  // Same as restoreEntries one stage earlier, and for the same reason.
  const landed: Record<string, string> = {}
  for (const item of ws.recovery) {
    if (!wanted.has(item.id)) {
      kept.push(item)
      continue
    }
    try {
      landed[item.id] = await restoreFromRecovery(item.id, item.name, await restoreTarget(item.from))
    } catch (e) {
      console.error(`could not restore ${item.name} from recovery`, e)
      kept.push(item) // leave it in the safety net rather than losing the record
    }
  }
  const next = { entries: ws.entries, trash: ws.trash, recovery: kept }
  latest = next
  await flushNow()
  return { workspace: next, landed }
}

/** Permanently and immediately delete recovery items (**no ids at all** =
 *  clear the whole safety net), rather than waiting out the 7-day window — for
 *  genuinely sensitive content the user wants gone sooner.
 *
 *  An explicit empty array means "delete these zero items" and is a no-op. It
 *  must NEVER fall through to "delete everything": this is the one operation in
 *  the feature that is genuinely irreversible, and a "delete selected forever"
 *  click whose selection happens to be empty (a stale closure, a clear racing
 *  the click) would otherwise wipe the entire safety net. */
async function purgeRecoveryEntriesNow(ids?: string[]): Promise<Workspace> {
  await flushNow()
  const ws = await ensureLoaded()
  if (ids && !ids.length) return ws
  const wanted = ids ? new Set(ids) : null
  const kept: RecoveryItem[] = []
  for (const item of ws.recovery) {
    if (wanted && !wanted.has(item.id)) {
      kept.push(item)
      continue
    }
    // Per item, like `restoreEntries`, `purgeEntries` and
    // `restoreRecoveryEntries` all already do. Bare, one locked file — Windows
    // or OneDrive, exactly what `renameWithRetry` exists for — aborted the whole
    // loop: `latest` was never updated, so items already deleted stayed listed
    // in Settings and "clear the safety net" appeared to do nothing.
    try {
      await purgeRecoveryItem(item.id, item.name)
    } catch (e) {
      console.error(`could not purge recovery item ${item.id}`, e)
      kept.push(item) // still on disk, so it stays on the list
    }
  }
  const next = { entries: ws.entries, trash: ws.trash, recovery: kept }
  latest = next
  await flushNow()
  return next
}

let sweepTimer: ReturnType<typeof setInterval> | null = null

/** Drop anything past its 7-day window. Runs hourly once started, and once
 *  immediately — so an item that expired while the app was closed is swept
 *  the moment it reopens, not just after the next hourly tick. */
async function sweepExpiredRecoveryNow(): Promise<void> {
  const ws = await ensureLoaded()
  if (!ws.recovery.length) return
  const now = Date.now()
  const expired = ws.recovery.filter((r) => now - r.purgedAt >= RECOVERY_TTL_MS)
  if (!expired.length) return
  // Per item, as `purgeRecoveryEntries` does. Bare, the first file that could
  // not be deleted (locked by OneDrive or another program, or a record that
  // won't make a path) ended the whole sweep before the list was updated: the
  // items already deleted stayed listed in Settings as if still recoverable, and
  // everything after the stuck one was never tried — every hour, for good.
  const gone = new Set<string>()
  for (const item of expired) {
    try {
      await purgeRecoveryItem(item.id, item.name)
      gone.add(item.id)
    } catch (e) {
      console.error(`could not delete expired recovery item ${item.id}`, e) // still on disk: stays listed, tried again next hour
    }
  }
  if (!gone.size) return
  latest = { entries: ws.entries, trash: ws.trash, recovery: ws.recovery.filter((r) => !gone.has(r.id)) }
  scheduleWrite()
}

/** Start the recovery sweep. Call once, at app launch — safe to call whether
 *  or not a vault is open yet, since it goes through ensureLoaded() same as
 *  everything else here. */
export function startRecoverySweep(): void {
  if (sweepTimer) return
  // Caught: recoveryAbs throws synchronously on a malformed record, and this
  // runs unattended at launch and then hourly.
  void sweepExpiredRecovery().catch((e) => console.error('recovery sweep failed', e))
  sweepTimer = setInterval(
    () => void sweepExpiredRecovery().catch((e) => console.error('recovery sweep failed', e)),
    60 * 60 * 1000
  )
}

/** Delete a space's folder straight to the OS trash — deliberately NEVER
 *  through the app's own bin (see `trashEntryToOS`). Still clears any pin /
 *  archive / collapse flags recorded for the subtree, the same cleanup
 *  `trashEntries` does, since those entries would otherwise be dead weight
 *  in workspace.json referencing a path that no longer exists. */
async function deleteSpaceNow(folder: string): Promise<Workspace> {
  await flushNow()
  const ws = await ensureLoaded()
  await trashEntryToOS(folder) // throws on failure — caller surfaces it
  const entries = { ...ws.entries }
  for (const key of Object.keys(entries)) {
    if (isSelfOrDescendant(key, folder)) delete entries[key]
  }
  const next = { entries, trash: ws.trash, recovery: ws.recovery }
  latest = next
  await flushNow()
  return next
}

/** Called on vault activation: flush the outgoing vault's pending write to its
 *  own root, then drop the in-memory state so the next read loads the new vault. */
export async function resetWorkspaceForVaultSwitch(): Promise<void> {
  await flushNow()
  latest = null
  latestRoot = null
  latestStamp = null
  diskBase = null
}

// ---------------------------------------------------------------------------
// The changes, each in its turn (see `inTurn`). These are what the IPC handlers
// call; each one's rules are written on its `…Now` body above.
// ---------------------------------------------------------------------------

export const updateEntries = (paths: string[], partial: EntryMeta): Promise<Workspace> =>
  inTurn(() => updateEntriesNow(paths, partial))
export const reorderEntries = (paths: string[], sorted = false): Promise<Workspace> =>
  inTurn(() => reorderEntriesNow(paths, sorted))
export const migrateKey = (from: string, to: string): Promise<Workspace> => inTurn(() => migrateKeyNow(from, to))
export const trashEntries = (paths: string[], origins?: Record<string, MediaOrigin>): Promise<Workspace> =>
  inTurn(() => trashEntriesNow(paths, origins))
export const restoreEntries = (ids: string[]): Promise<RestoreResult> => inTurn(() => restoreEntriesNow(ids))
export const purgeEntries = (ids?: string[]): Promise<Workspace> => inTurn(() => purgeEntriesNow(ids))
export const restoreRecoveryEntries = (ids: string[]): Promise<RestoreResult> =>
  inTurn(() => restoreRecoveryEntriesNow(ids))
export const purgeRecoveryEntries = (ids?: string[]): Promise<Workspace> =>
  inTurn(() => purgeRecoveryEntriesNow(ids))
export const deleteSpace = (folder: string): Promise<Workspace> => inTurn(() => deleteSpaceNow(folder))
/** The 7-day sweep. Exported for its test; the app runs it from `startRecoverySweep`. */
export const sweepExpiredRecovery = (): Promise<void> => inTurn(() => sweepExpiredRecoveryNow())
