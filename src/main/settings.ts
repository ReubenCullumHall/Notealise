import { app } from 'electron'
import { promises as fs, readFileSync } from 'node:fs'
import path from 'node:path'
import { getVaultRoot } from './vault'
import { fileStamp, keepDamagedCopy, writeFileAtomic } from './atomicWrite'
import { mergeLeaves, stampChanges, valueOf, type KeyOf, type Leaves } from '../shared/stampedState'
import { deviceId, readMark, readShared, SyncFileHeld, withFileChanges, withMark, writeMine } from './syncFiles'
import { setVersionCadence } from './noteVersions'
import { versionEveryMs } from '../shared/noteVersions'
import {
  activeSpace,
  type AppSettings,
  normalizeSettings,
  normalizeThemeCache,
  settingsFromThemeCache,
  type ThemeCache,
  withUnknownKeys
} from '../shared/settings'

// Settings persistence. The source of truth is <vault>/.mdnotes/settings.json
// (rule 2: app config lives in the vault; rule 6: only main touches fs). A tiny
// theme+density mirror is kept in userData ONLY so the pre-vault picker can paint
// the right theme before any vault is open — it is a cache, never the source.

const SETTINGS_FILE = 'settings.json'
const themeCachePath = (): string => path.join(app.getPath('userData'), 'theme-cache.json')

function settingsPathFor(root: string | null): string | null {
  return root ? path.join(root, '.mdnotes', SETTINGS_FILE) : null
}

/** Read the file, trying again for a moment when something holds it — OneDrive,
 *  antivirus, or a cloud copy still downloading answers EBUSY/EACCES/EPERM for a
 *  few hundred milliseconds. "No file" (ENOENT) is an answer, not a hold. */
async function readHeld(p: string): Promise<string> {
  for (let i = 0; ; i++) {
    try {
      return await fs.readFile(p, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' || i >= 4) throw e
      await new Promise((r) => setTimeout(r, 50 * 2 ** i))
    }
  }
}

/** `forWrite`: a save is about to write what this returns back over the file. A
 *  file that EXISTS but still can't be read then stops the save — answering the
 *  defaults there wrote them over every space's look (bug scan 2026-11-19,
 *  item 7). On a plain read the defaults are shown, as before. */
async function readSettingsFrom(
  root: string | null,
  forWrite = false,
  onHeld?: () => void,
  onRaw?: (raw: unknown) => void,
  onNoFile?: () => void
): Promise<AppSettings> {
  const p = settingsPathFor(root)
  if (p) {
    // A file that won't parse may be a copy still arriving from the other computer, so it
    // is read again for a moment (~0.7 s) before it is taken for damaged.
    for (let attempt = 0; ; attempt++) {
      let raw: string | null = null
      try {
        raw = await readHeld(p)
      } catch (e) {
        // No file yet — fall through to cache/defaults.
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
          if (forWrite) throw e
          onHeld?.()
        }
      }
      if (raw === null) break
      try {
        if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1) // tolerate a UTF-8 BOM
        const parsed: unknown = JSON.parse(raw)
        onRaw?.(parsed)
        return normalizeSettings(parsed)
      } catch {
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 100 * 2 ** attempt))
          continue
        }
        // A file that EXISTS and won't parse (cut off by a crash or a sync
        // mid-write) is about to be overwritten by the first save, so keep a copy
        // of it beside it first: every space's look lives in there (bug scan
        // 2026-10-27).
        await keepDamagedCopy(p)
        break
      }
    }
  }
  onNoFile?.()
  return settingsFromThemeCache(readThemeCacheSync())
}

/** Full settings for the active vault. With no vault (or no file yet) this
 *  reflects the userData theme/density cache so the picker matches last use. */
export async function getSettings(): Promise<AppSettings> {
  return readForVault(() => {})
}

/** The vault whose window was handed stand-in settings because its settings.json EXISTS but
 *  couldn't be read (OneDrive or antivirus holding it past the retries, a cloud copy not
 *  downloaded yet). Every save there is refused until the window has read the real file:
 *  anything it sends meanwhile was worked out from the stand-ins, and the first one — the
 *  launch binding the spaces to their folders — wrote the default look over every space
 *  (bug scan 2026-12-07, item 3). */
let heldRoot: string | null = null

/** The window's read (the getSettings channel): as getSettings, and it is what marks a vault
 *  as held — or clears it, once the window has the real file. Main's own reads never clear
 *  it: only the window can stop working from the stand-ins. */
export async function getSettingsForWindow(): Promise<AppSettings> {
  const root = getVaultRoot()
  let held = false
  const s = await readForVault(() => (held = true))
  if (held) heldRoot = root
  else if (heldRoot === root) heldRoot = null
  if (root) {
    if (held) handed.delete(root)
    else handed.set(root, s)
  }
  return s
}

/** What the window was last handed for each notes folder — the copy its next change is worked out
 *  from. A save records only what the window changed from this copy (shared/stampedState.ts); until
 *  2026-12-10 the window's whole old copy of every space went over the file, so a look just changed
 *  on the other computer was quietly undone by any change here. */
const handed = new Map<string, AppSettings>()

/** Spaces are kept one by one, named by their folder; spaces archived whole by where they sit; your own
 *  packs by their id. */
export const settingsKeyOf: KeyOf = (names) => {
  if (names.length !== 1) return undefined
  const field =
    names[0] === 'spaces' ? 'folder' : names[0] === 'archivedSpaces' ? 'path' : names[0] === 'userPacks' ? 'id' : null
  if (!field) return undefined
  return (item) => {
    const v = item && typeof item === 'object' ? (item as Record<string, unknown>)[field] : undefined
    return typeof v === 'string' ? v : undefined
  }
}

const mtimeOf = async (p: string): Promise<number> => (await fs.stat(p).catch(() => null))?.mtimeMs ?? 0

/** The settings as every computer's own file has them (shared/stampedState.ts), with anything that edited
 *  settings.json some other way read in first. Null when there are none yet (a new notes folder). */
async function sharedSettings(root: string, raw: unknown, noFile: boolean): Promise<{
  sh: Awaited<ReturnType<typeof readShared>>
  value: unknown
} | null> {
  const p = settingsPathFor(root)
  if (!p) return null
  const sh = await readShared(root, 'settings')
  await withFileChanges(sh, noFile ? null : raw, await mtimeOf(p), valueOf(sh.all), settingsKeyOf)
  return { sh, value: sh.all.size ? valueOf(sh.all) : null }
}

/** A space that appears here for the first time — the launch binding a folder that just arrived, most
 *  often — is recorded as just newer than anything this computer knows of it, not as made now. When
 *  the folder came from the other computer ahead of its sync file, the look picked there (made before
 *  this, but not seen yet) then wins over the plain one given here, instead of being lost on both
 *  (bug scan 2026-12-11, item 18). Its place in the order is left as made now. */
function weakNewSpaces(
  mine: Leaves,
  prior: Leaves,
  known: Leaves,
  before: AppSettings,
  after: AppSettings,
  now: number,
  me: string
): void {
  const had = new Set(before.spaces.map((s) => s.folder))
  for (const sp of after.spaces) {
    if (had.has(sp.folder)) continue
    const prefix = JSON.stringify(['k:spaces', `i:${sp.folder}`]).slice(0, -1) + ','
    for (const [k, s] of [...mine]) {
      if (!k.startsWith(prefix) || s.d !== me || s.t < now) continue
      const was = known.get(k)
      if (was && !was.del) {
        // Already set by a computer whose file is in (the window's copy was behind): that stands.
        const p = prior.get(k)
        if (p) mine.set(k, p)
        else mine.delete(k)
      } else mine.set(k, { ...s, t: (was?.t ?? 0) + 1 })
    }
  }
}

/** The window keeps what a save hands back — except the open-tabs save, which sends `session` alone
 *  and drops the answer (App.tsx), so the window's copy has not moved and neither may `handed`. */
const windowKeepsAnswer = (partial: Partial<AppSettings>): boolean => Object.keys(partial).some((k) => k !== 'session')

/** Whether the window is showing stand-in settings for the open vault (see heldRoot). */
export function settingsHeld(): boolean {
  return heldRoot !== null && heldRoot === getVaultRoot()
}

async function readForVault(onHeld: () => void): Promise<AppSettings> {
  const root = getVaultRoot()
  let held = false
  let raw: unknown = null
  let noFile = false
  let s = await readSettingsFrom(root, false, () => ((held = true), onHeld()), (r) => (raw = r), () => (noFile = true))
  if (root && !held) {
    try {
      const shared = await sharedSettings(root, raw, noFile)
      if (shared?.value) s = normalizeSettings(shared.value)
    } catch (e) {
      // A computer's sync file is there but held: the window gets settings.json as a stand-in and
      // its saves wait, as for a held settings.json (heldRoot).
      if (!(e instanceof SyncFileHeld)) throw e
      held = true
      onHeld()
    }
  }
  // Earlier versions follow the open vault's choice (noteVersions.ts keeps them).
  if (root === getVaultRoot()) setVersionCadence(versionEveryMs(s.versionEvery))
  return s
}

// Serialise writes: each setSettings does read-modify-write, so overlapping
// calls (e.g. several quick changes) must queue or a later write clobbers an
// earlier field with stale state. The chain also absorbs rejections so one
// failed write can't wedge the queue.
let writeTail: Promise<unknown> = Promise.resolve()

/** Merge `partial` over current settings, persist to the vault, and refresh the
 *  userData theme cache. Returns the full, normalised result. Writes are
 *  serialised so concurrent calls can't lose each other's fields. */
export function setSettings(partial: Partial<AppSettings>, base?: unknown): Promise<AppSettings> {
  // Captured HERE, not inside applyWrite: `writeTail.then(...)` defers the
  // callback until every earlier write has drained, so resolving the vault in
  // there resolves it at drain time rather than at call time. Change a setting
  // in vault A while another write is still in flight, switch to vault B, and
  // the queued callback wakes up in B and merges A's partial into B's
  // settings.json. The vault a write belongs to is the one it was REQUESTED in,
  // which is what capturing synchronously pins down. Same discipline
  // workspace.ts follows with `latestRoot` (captured at schedule time, flushed
  // to that root across a switch).
  const root = getVaultRoot()
  const run = writeTail.then(() => applyWrite(root, partial, base))
  writeTail = run.catch(() => {})
  return run
}

async function applyWrite(root: string | null, partial: Partial<AppSettings>, fromWindow?: unknown): Promise<AppSettings> {
  // `root` is used for both the read and the write. Resolving getVaultRoot()
  // separately either side of an await is a read-modify-write across a boundary
  // the vault can move under: a write in flight when the user switches folders
  // would read the OLD vault's settings and save them into the NEW vault's
  // settings.json — handing it the previous vault's `spaces` list, so the
  // sidebar shows spaces that don't exist there.
  if (heldRoot !== null && heldRoot === root) {
    throw new Error("Your settings couldn't be read yet (another program has the file open), so nothing was changed.")
  }
  const p = settingsPathFor(root)
  // The file as it was read, for the settings a newer copy of the app added (withUnknownKeys).
  let raw: unknown = null
  let noFile = false
  // The file's stamp from BEFORE it is read, to tell whether something wrote it before this save replaces it.
  let seen = p ? await fileStamp(p) : null
  const current = await readSettingsFrom(root, true, undefined, (r) => (raw = r), () => (noFile = true))
  let next: AppSettings
  if (root && p) {
    // Every computer's own file, merged, newest change per setting (shared/stampedState.ts). This one
    // records only what the window changed from the copy it was handed — so nothing another computer
    // changed meanwhile is put back — and writes only its own file. A settings.json that is gone or
    // damaged doesn't matter: the computers' files have every look.
    const shared = (await sharedSettings(root, raw, noFile))!
    const before = shared.value ? normalizeSettings(shared.value) : current
    // The window's own copy, when it sent one: a change worked out while the last save was still out
    // was built from the copy BEFORE that save's answer, and diffing it against the answer stamped the
    // old look over what the other computer had just changed (bug scan 2026-12-11, item 6).
    const base = fromWindow ? normalizeSettings(fromWindow) : (handed.get(root) ?? before)
    const ours = normalizeSettings({ ...base, ...partial })
    const now = Date.now()
    const me = await deviceId()
    // Nothing recorded anywhere yet (a notes folder with no settings.json and no computer's file): the
    // picture the window shows — the last look used, from the theme cache — is recorded as the start,
    // older than anything another computer has, or only the one change was kept and the look went back
    // to plain (bug scan 2026-12-11, item 19).
    if (!shared.sh.all.size) stampChanges(shared.sh.mine, shared.sh.all, undefined, base, settingsKeyOf, 1, me)
    const prior = new Map(shared.sh.mine)
    stampChanges(shared.sh.mine, shared.sh.all, base, ours, settingsKeyOf, now, me)
    weakNewSpaces(shared.sh.mine, prior, shared.sh.all, base, ours, now, me)
    let rawNext = valueOf(mergeLeaves(shared.sh.others, shared.sh.mine))
    next = normalizeSettings(rawNext)
    await writeMine(root, 'settings', shared.sh.mine, shared.sh.others)
    let merged = next
    // settings.json is still written whole — for an older version of the app, another program, or a
    // lost sync folder — marked so it isn't read back as somebody else's edit. Temp file, flushed,
    // then renamed over. Settings a newer copy of the app added are written back as they were.
    await fs.mkdir(path.dirname(p), { recursive: true })
    // Written by something else while this save was out — an older version of the app on the other
    // computer writes it whole, and replacing it lost that change for good (as workspace.json, 2026-12-12):
    // its edits — what differs from the file as this save read it — are read in, merged, and the save
    // tried again; after three tries it is written as before. This window's own change is already recorded.
    for (let tries = 0; !(await writeFileAtomic(p, JSON.stringify(withMark(withUnknownKeys(merged, rawNext)), null, 2), tries < 3 ? seen : undefined)); tries++) {
      const since = raw === null ? undefined : readMark(raw).content
      seen = await fileStamp(p)
      raw = null
      noFile = false
      await readSettingsFrom(root, true, undefined, (r) => (raw = r), () => (noFile = true))
      const sh = await readShared(root, 'settings')
      await withFileChanges(sh, noFile ? null : raw, await mtimeOf(p), since ?? valueOf(sh.all), settingsKeyOf)
      shared.sh = sh
      rawNext = valueOf(mergeLeaves(sh.others, sh.mine))
      merged = normalizeSettings(rawNext)
      await writeMine(root, 'settings', sh.mine, sh.others)
    }
    // Which space this window is in, and its open tabs, stay this window's while it is open: another
    // computer switching space or opening a note must not pull this one along (two copies open on one
    // folder, 2026-12-10). The file keeps the newest of each, so the next launch on either computer
    // carries on from wherever you were last, as before.
    const stays = merged.spaces.some((x) => x.folder === ours.activeSpaceFolder) || ours.activeSpaceFolder === merged.archive.folder
    next = { ...merged, session: ours.session, activeSpaceFolder: stays ? ours.activeSpaceFolder : merged.activeSpaceFolder }
  } else {
    next = normalizeSettings({ ...current, ...partial })
  }
  if (root === getVaultRoot()) setVersionCadence(versionEveryMs(next.versionEvery))
  // Only once it is on disk: a save that failed leaves the window's copy where it was.
  if (root && windowKeepsAnswer(partial)) handed.set(root, next)
  // The cache mirrors the ACTIVE space — that's what the user will see next
  // launch. Note this also means switching space refreshes the cache for free,
  // because a switch is a setSettings({activeSpaceFolder}) that lands here: don't
  // "optimise" this to fire only when the theme changed, or relaunching after a
  // switch paints the previous space's colours.
  const a = activeSpace(next)
  //
  // Guarded, though, on this write's vault still being the open one. The cache
  // is what `renderer/index.html` paints from before React exists, so it has to
  // describe the vault the user will actually reopen. A write belonging to the
  // vault they just left must not repaint the one they switched to — the same
  // "a write outlives its vault" hazard the captured `root` fixes for
  // settings.json, needing its own guard here because the cache is the one file
  // in this function NOT scoped by `root`. `===` rather than rule 7's
  // path.relative: both sides come from getVaultRoot(), so this is an identity
  // check on one stored string, not a comparison of two derived paths — the
  // same check workspace.ts makes against `latestRoot`.
  if (getVaultRoot() === root) {
    await writeThemeCache({
      theme: a.theme,
      density: a.density,
      textTone: a.textTone,
      buttonDefinition: a.buttonDefinition,
      corners: a.corners
    })
  }
  return next
}

/** Synchronous read of the pre-paint cache — called from the preload bridge
 *  (via sendSync) before the renderer's first paint, so it must not be async. */
export function readThemeCacheSync(): ThemeCache {
  try {
    let raw = readFileSync(themeCachePath(), 'utf8')
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1)
    // Its own validator, NOT normalizeSettings — the cache is a flat
    // {theme, density}, not an AppSettings, and running it through the settings
    // normaliser would read two keys that no longer exist there and silently
    // paint the default theme on every launch.
    return normalizeThemeCache(JSON.parse(raw))
  } catch {
    return normalizeThemeCache(null)
  }
}

async function writeThemeCache(c: ThemeCache): Promise<void> {
  try {
    await fs.writeFile(themeCachePath(), JSON.stringify(c, null, 2), 'utf8')
  } catch {
    /* non-fatal: a missed cache write only risks a one-frame flash next launch */
  }
}
