import { app } from 'electron'
import { promises as fs, readFileSync } from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { getVaultRoot, renameWithRetry } from './vault'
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

/** Copy a settings.json that won't parse to `settings.damaged-<time>.json`, once
 *  per damaged file (a second read of the same bytes doesn't copy again). */
const keptDamaged = new Set<string>()
async function keepDamagedCopy(p: string): Promise<void> {
  try {
    const raw = await fs.readFile(p)
    const key = `${p}:${raw.length}:${raw.subarray(0, 64).toString('hex')}`
    if (keptDamaged.has(key)) return
    keptDamaged.add(key)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    await fs.writeFile(path.join(path.dirname(p), `settings.damaged-${stamp}.json`), raw)
  } catch {
    /* best effort — the copy must never stop the app opening */
  }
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
  onRaw?: (raw: unknown) => void
): Promise<AppSettings> {
  const p = settingsPathFor(root)
  if (p) {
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
    if (raw !== null) {
      try {
        if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1) // tolerate a UTF-8 BOM
        const parsed: unknown = JSON.parse(raw)
        onRaw?.(parsed)
        return normalizeSettings(parsed)
      } catch {
        // A file that EXISTS and won't parse (cut off by a crash or a sync
        // mid-write) is about to be overwritten by the first save, so keep a copy
        // of it beside it first: every space's look lives in there (bug scan
        // 2026-10-27).
        await keepDamagedCopy(p)
      }
    }
  }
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
  return s
}

/** Whether the window is showing stand-in settings for the open vault (see heldRoot). */
export function settingsHeld(): boolean {
  return heldRoot !== null && heldRoot === getVaultRoot()
}

async function readForVault(onHeld: () => void): Promise<AppSettings> {
  const root = getVaultRoot()
  const s = await readSettingsFrom(root, false, onHeld)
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
export function setSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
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
  const run = writeTail.then(() => applyWrite(root, partial))
  writeTail = run.catch(() => {})
  return run
}

async function applyWrite(root: string | null, partial: Partial<AppSettings>): Promise<AppSettings> {
  // `root` is used for both the read and the write. Resolving getVaultRoot()
  // separately either side of an await is a read-modify-write across a boundary
  // the vault can move under: a write in flight when the user switches folders
  // would read the OLD vault's settings and save them into the NEW vault's
  // settings.json — handing it the previous vault's `spaces` list, so the
  // sidebar shows spaces that don't exist there.
  if (heldRoot !== null && heldRoot === root) {
    throw new Error("Your settings couldn't be read yet (another program has the file open), so nothing was changed.")
  }
  // The file as it was read, for the settings a newer copy of the app added (withUnknownKeys).
  let raw: unknown = null
  const current = await readSettingsFrom(root, true, undefined, (r) => (raw = r))
  const next = normalizeSettings({ ...current, ...partial })
  if (root === getVaultRoot()) setVersionCadence(versionEveryMs(next.versionEvery))
  const p = settingsPathFor(root)
  if (p) {
    await fs.mkdir(path.dirname(p), { recursive: true })
    // Temp file + rename, like workspace.json: written in place, a crash or a
    // sync client mid-write left a cut-off file that the next launch couldn't read.
    const tmp = path.join(path.dirname(p), `.${SETTINGS_FILE}.${randomBytes(6).toString('hex')}.tmp`)
    // Settings a newer copy of the app added are written back as they were.
    await fs.writeFile(tmp, JSON.stringify(withUnknownKeys(next, raw), null, 2), 'utf8')
    await renameWithRetry(tmp, p)
  }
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
