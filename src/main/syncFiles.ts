// Each computer's own copy of the shared settings (shared/stampedState.ts explains why):
// `.mdnotes/sync/<computer>.settings.json` and `.mdnotes/sync/<computer>.workspace.json`.
// This computer only ever WRITES its own two; it reads everyone's. Losable like every sidecar:
// delete the folder and the next save starts again from settings.json / workspace.json.

import { app } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileStamp, writeFileAtomic } from './atomicWrite'
import { fromSyncFile, leavesOf, mergeLeaves, toSyncFile, type KeyOf, type Leaves, type Stamp } from '../shared/stampedState'

export type SharedName = 'settings' | 'workspace'

const SYNC_DIR = 'sync'
const syncDir = (root: string): string => path.join(root, '.mdnotes', SYNC_DIR)

/** This computer's name in the sync folder: random, made once, kept in userData (never in the vault,
 *  or a copied notes folder would carry it to another computer). */
let device: string | null = null
/** The first ask, shared: two callers at the first launch each made a name of their own, and the
 *  computer wrote under two (bug scan 2026-12-11, item 19). */
let asking: Promise<string> | null = null
export function deviceId(): Promise<string> {
  if (device) return Promise.resolve(device)
  asking ??= makeDeviceId().finally(() => (asking = null))
  return asking
}
async function makeDeviceId(): Promise<string> {
  if (device) return device
  // Outside the app (the plain tests, with no Electron) there is no userData: a name for this run.
  const userData = (() => {
    try {
      return app?.getPath('userData')
    } catch {
      return undefined
    }
  })()
  if (!userData) return (device = randomBytes(6).toString('hex'))
  const file = path.join(userData, 'device-id')
  try {
    const id = (await fs.readFile(file, 'utf8')).trim()
    if (/^[a-f0-9]{12}$/.test(id)) return (device = id)
  } catch {
    /* none yet */
  }
  const id = randomBytes(6).toString('hex')
  await fs.mkdir(path.dirname(file), { recursive: true })
  await writeFileAtomic(file, id)
  return (device = id)
}

/** The marker settings.json / workspace.json carry when this scheme wrote them: a hash of the rest of
 *  the file. Anything else that edits the file (an older version, a person, another program) leaves
 *  it not matching, and its edits are read in as changes (`withFileChanges`). */
const MARK = '_sync'
const hashOf = (content: unknown): string => createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 32)

export function withMark(content: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...content }
  delete rest[MARK]
  return { ...rest, [MARK]: { hash: hashOf(rest) } }
}

/** `raw` without the marker, and whether the marker matches (= this scheme wrote it, untouched). */
export function readMark(raw: unknown): { content: unknown; marked: boolean } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { content: raw, marked: false }
  const r = raw as Record<string, unknown>
  if (!(MARK in r)) return { content: raw, marked: false }
  const rest = { ...r }
  const mark = rest[MARK] as { hash?: unknown } | undefined
  delete rest[MARK]
  return { content: rest, marked: !!mark && typeof mark === 'object' && mark.hash === hashOf(rest) }
}

/** This computer's own leaves, per notes folder and file (read once, then kept here). */
const own = new Map<string, Leaves>()
const ownKey = (root: string, name: SharedName): string => `${name}\u0000${root}`

const fileFor = async (root: string, name: SharedName): Promise<string> =>
  path.join(syncDir(root), `${await deviceId()}.${name}.json`)

/** A computer's file that is THERE but can't be read (OneDrive or antivirus holding it, a cloud-only copy
 *  while offline). Taking it for "no file" lost what it held: this computer's own looks and Bin rows were
 *  written over, or every space's look went back to plain on both computers (bug scan 2026-12-11, items
 *  1 and 2). So the read is refused instead, and whoever asked holds its saves until a later read works. */
export class SyncFileHeld extends Error {
  // The words a refused settings save shows — the same as for a held settings.json (settings.ts).
  constructor() {
    super("Your settings couldn't be read yet (another program has the file open), so nothing was changed.")
  }
}

async function readLeaves(file: string): Promise<Leaves | null> {
  let text: string
  for (let i = 0; ; i++) {
    try {
      text = await fs.readFile(file, 'utf8')
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null // not there
      if (i >= 4) throw new SyncFileHeld()
      await new Promise((r) => setTimeout(r, 50 * 2 ** i)) // held for a moment: try again (~0.75 s)
    }
  }
  try {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
    return fromSyncFile(JSON.parse(text))
  } catch {
    return null // still arriving: read again at the next save — nothing is lost by waiting
  }
}

export interface Shared {
  /** this computer's leaves — the only ones it writes */
  mine: Leaves
  /** everyone's, merged (newest change per leaf) */
  all: Leaves
  /** the other computers' alone, merged */
  others: Leaves
}

/** Read every computer's file for `name` in this notes folder. Throws SyncFileHeld when one is there but
 *  can't be read; this computer's own leaves are only kept once they really were read. */
export async function readShared(root: string, name: SharedName): Promise<Shared> {
  const me = await deviceId()
  const k = ownKey(root, name)
  let mine = own.get(k)
  if (!mine) {
    mine = (await readLeaves(await fileFor(root, name))) ?? new Map()
    own.set(k, mine)
  }
  const others: Leaves[] = []
  let list: string[] = []
  try {
    list = await fs.readdir(syncDir(root))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new SyncFileHeld()
    /* no folder yet */
  }
  for (const f of list) {
    const m = /^([a-f0-9]{12})\.(settings|workspace)\.json$/.exec(f)
    if (!m || m[2] !== name || m[1] === me) continue
    const leaves = await readLeaves(path.join(syncDir(root), f))
    if (leaves) others.push(leaves)
  }
  const othersMerged = mergeLeaves(...others)
  return { mine, others: othersMerged, all: mergeLeaves(othersMerged, mine) }
}

/** Read in what something other than this scheme changed in the shared file itself (an older version
 *  of the app, a person, another program — or, the first time, everything that was there): each leaf
 *  that differs from what everyone's files say goes into this computer's leaves as a change made at
 *  the file's own time. True last-writer-wins: a computer's change made after that time still wins. */
export async function withFileChanges(
  sh: Shared,
  fileRaw: unknown,
  fileTime: number,
  valueNow: unknown,
  keyOf: KeyOf
): Promise<boolean> {
  const { content, marked } = readMark(fileRaw)
  // Written by this scheme and untouched: nothing new in it — unless no computer's file is there (the
  // sync folder lost, or a notes folder from a copy), when it is where everything starts from.
  if ((marked && sh.all.size) || content === null || content === undefined) return false
  // Whole milliseconds, like a computer's own changes (Date.now()), and recorded under no computer's
  // name (''), so a computer's change made in the same millisecond wins the tie: the file's time is
  // when it was written, which a computer that has read it can only come after.
  const t = Math.floor(fileTime)
  const was = leavesOf(valueNow, keyOf)
  const now = leavesOf(content, keyOf)
  let changed = false
  for (const k of new Set([...was.keys(), ...now.keys()])) {
    const a = was.get(k)
    const b = now.get(k)
    if (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b)) continue
    const prev = sh.all.get(k)
    // A change made after the file was written stands; so does a computer's change in the same
    // millisecond. An earlier read of the file in that millisecond doesn't: this is newer content.
    if (prev && (prev.t > t || (prev.t === t && prev.d !== ''))) continue
    const s: Stamp = b === undefined ? { t, d: '', del: true } : { t, d: '', v: b }
    sh.mine.set(k, s)
    sh.all.set(k, s)
    changed = true
  }
  return changed
}

/** Write this computer's own file (and only that). `others`: the other computers' leaves, so a removal
 *  one of them still holds the old value of is kept (`toSyncFile`). */
export async function writeMine(root: string, name: SharedName, mine: Leaves, others?: Leaves): Promise<void> {
  const file = await fileFor(root, name)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await writeFileAtomic(file, JSON.stringify(toSyncFile(await deviceId(), mine, Date.now(), others)))
}

/** A stamp of the sync folder's files for `name`, to tell cheaply whether any computer wrote since. */
export async function syncStamp(root: string, name: SharedName): Promise<string> {
  let list: string[] = []
  try {
    list = (await fs.readdir(syncDir(root))).filter((f) => f.endsWith(`.${name}.json`)).sort()
  } catch {
    return ''
  }
  const parts: string[] = []
  for (const f of list) parts.push(`${f}=${await fileStamp(path.join(syncDir(root), f))}`)
  return parts.join('|')
}

/** Tests only: forget this computer's cached leaves and name. */
export function resetSyncForTests(): void {
  own.clear()
  device = null
  asking = null
}
