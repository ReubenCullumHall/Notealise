import { app, BrowserWindow, shell } from 'electron'
import { spawn } from 'node:child_process'
import { accessSync, constants, existsSync } from 'node:fs'
import path from 'node:path'
import electronUpdater from 'electron-updater'
import { CH } from '../shared/channels'
import { getUpdatePrefs, saveUpdatePrefs } from './config'
import { RELEASES_URL, isNewerVersion, type FeedRelease, type UpdateStatus } from '../shared/update'
import { checkMacUpdate, downloadMacDmg } from './macUpdate'

/** An update error in words a person can act on (bug scan 2026-12-11, item 19): the raw message was
 *  shown — a disk-full code, or (Windows/Linux, while a release is still being published) a whole
 *  stack trace. `downloading`: it happened while fetching the update, not while checking. */
export function plainUpdateError(e: unknown, downloading = false): string {
  const err = e as { message?: unknown; code?: unknown } | null
  const full = String(err?.message ?? e ?? '')
  const first = full.split(/\r?\n/)[0].trim().slice(0, 160)
  let why: string
  if (/latest[\w.-]*\.yml|\b404\b/i.test(full)) why = 'the newest version is still being published — try again in a few minutes'
  else if (err?.code === 'ENOSPC' || /ENOSPC|no space left/i.test(full)) why = 'there isn’t enough free space on this computer'
  else why = first || 'unknown error'
  return downloading ? `Couldn’t download the update: ${why}` : why
}

// The only file that imports electron-updater. It reads the `latest.yml` that
// electron-builder already publishes beside Notes-Setup.exe on every GitHub
// release, verifies the sha512, and (thanks to the .blockmap) fetches only the
// changed chunks rather than the whole ~100 MB installer.
//
// Behaviour is "download quietly, install on quit": nothing ever interrupts
// writing. `autoInstallOnAppQuit` is electron-updater's default and we keep it.

// electron-updater ships as CommonJS; the named export isn't reachable through
// the ESM interop that electron-vite applies, so go through the default.
//
// `autoUpdater` is a LAZY GETTER: touching it constructs an NsisUpdater, which
// reads `electron.app` in its constructor. Destructuring it at module scope
// would therefore build the updater at import time — before `app.whenReady()`,
// and on every platform, defeating the guards below. So resolve it on first
// real use instead; in dev and on macOS it is never touched at all.
let cached: typeof electronUpdater.autoUpdater | null = null
function updater(): typeof electronUpdater.autoUpdater {
  if (!cached) cached = electronUpdater.autoUpdater
  return cached
}

/** Opt-in dev testing. `AppUpdater.js:278` enables the updater when
 *  `app.isPackaged || forceDevUpdateConfig`, falling back to `dev-app-update.yml`
 *  at `app.getAppPath()` — the repo root in dev. So `NOTES_TEST_UPDATER=1
 *  npm run dev` exercises the real check → download → sha512 verify path without
 *  packaging or publishing anything. Off by default: nobody wants a dev run
 *  quietly downloading 100 MB.
 *
 *  To see it actually FIND something, temporarily lower `version` in
 *  package.json — in dev the updater compares against that. */
const devTest = process.env.NOTES_TEST_UPDATER === '1'

/** Two reasons the app can't update itself, both of which must be reported
 *  rather than thrown:
 *   - dev: autoUpdater has no update config and throws if asked to check
 *     (unless devTest above supplies dev-app-update.yml).
 *   - macOS: the build is unsigned (electron-builder.yml `identity: null`) and
 *     Squirrel.Mac REFUSES to apply an unsigned update. That is a signature
 *     check, not a warning — it needs an Apple Developer ID + notarization. */
function unsupportedReason(): string | null {
  if (!app.isPackaged && !devTest) return 'Updates are disabled in development builds.'
  if (process.platform === 'darwin') {
    // Still true, and still why nothing here can install itself. What changed
    // on 2026-08-25 is that this no longer ends the story: `macUpdate.ts` reads
    // the releases feed and fetches the .dmg, so a Mac user is at least TOLD.
    // Callers that can do the manual flow check `isMac` first and never reach
    // this; the ones that genuinely cannot (electron-updater's own paths) still
    // get an honest reason.
    return 'Automatic updates need a signed macOS build. Download the new version instead.'
  }
  if (process.platform === 'linux' && app.isPackaged) {
    // Linux updates by replacing the downloaded Notealise.AppImage where it
    // sits, and the AppImage runtime is what says where that is ($APPIMAGE).
    // Without it electron-updater does nothing at all — no event, no error —
    // so the page would sit on its first state for ever. Said here instead.
    const appImage = process.env.APPIMAGE
    if (!appImage || !path.isAbsolute(appImage)) {
      return 'This copy was not opened from Notealise.AppImage, so it cannot update itself. Download the new version instead.'
    }
    // Replacing the file means deleting it from its folder, which needs that
    // folder to be writable. Saved somewhere only an administrator can change
    // (/opt, say), every update would download and then fail on quit.
    try {
      accessSync(path.dirname(appImage), constants.W_OK)
    } catch {
      return 'Notealise cannot update itself in the folder it is saved in. Move Notealise.AppImage into your Home folder, or download the new version instead.'
    }
  }
  // `npm run package:dir` (gate 1) produces a genuinely packaged app — isPackaged
  // is true — but electron-builder only writes app-update.yml when it builds an
  // installer target, so there is no feed to read. Without this the gate-1 smoke
  // test shows a scary "Cannot find app-update.yml" error that means nothing.
  if (app.isPackaged && !existsSync(path.join(process.resourcesPath, 'app-update.yml'))) {
    return 'This is an unpackaged test build (package:dir), so it has no update feed.'
  }
  return null
}

let status: UpdateStatus = { state: 'idle' }
let wired = false

export function currentStatus(): UpdateStatus {
  return status
}

function setStatus(next: UpdateStatus): void {
  status = next
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) win.webContents.send(CH.updateStatus, next)
  }
}

/** Wire the autoUpdater events onto our flat status union. Called once, lazily,
 *  and only when updating is actually possible. */
function wire(): void {
  if (wired) return
  wired = true

  const au = updater()
  au.autoInstallOnAppQuit = true
  au.channel = 'latest'
  // `allowDowngrade` is what makes the rollback in docs/release-checklist.md
  // work: when a bad release is demoted to prerelease, `releases/latest` falls
  // back and installs move *down* onto the last good version. Was previously a
  // side effect of setting `au.channel` in the now-removed beta-channel code.
  au.allowDowngrade = true
  au.logger = null
  // `&& !app.isPackaged` matters: in a packaged build this would send
  // electron-updater looking for dev-app-update.yml *inside the asar*, where it
  // does not exist, silently breaking updates for anyone who happened to have
  // the variable set in their environment.
  if (devTest && !app.isPackaged) au.forceDevUpdateConfig = true

  // A download that is finished and waiting for a restart stays 'ready' through
  // a later check: the every-6-hours check (or "Check for updates") used to turn
  // it into 'checking', then 'error' when offline — and the "Restart to update"
  // button went with it (bug scan 2026-11-19, item 21; the Mac's `checkMac`
  // already guards this). Only a NEWER release moves it on.
  const ready = (): boolean => status.state === 'ready'
  au.on('checking-for-update', () => {
    if (!ready()) setStatus({ state: 'checking' })
  })
  au.on('update-not-available', () => {
    if (!ready()) setStatus({ state: 'none' })
  })
  au.on('update-available', (info) => {
    if (ready() && info.version === status.version) return
    setStatus({
      // With auto-download on, electron-updater starts fetching immediately, so
      // report `downloading` straight away rather than flashing `available`.
      state: au.autoDownload ? 'downloading' : 'available',
      version: info.version,
      percent: 0
    })
  })
  au.on('download-progress', (p) => {
    if (!ready()) setStatus({ state: 'downloading', version: status.version, percent: Math.round(p.percent) })
  })
  au.on('update-downloaded', (info) => setStatus({ state: 'ready', version: info.version }))
  au.on('error', (err) => {
    if (!ready()) setStatus({ state: 'error', message: plainUpdateError(err) })
  })
}

/** True when this build should use the manual macOS flow: read the feed, fetch
 *  the .dmg, hand it over. A dev run is excluded — it has nothing to update. */
const isMac = (): boolean => process.platform === 'darwin' && (app.isPackaged || devTest)

/** MAC_UNSIGNED_WORKAROUND
 *
 *  Whether this platform can replace its own binary. False on macOS and only
 *  because the build is unsigned — Squirrel.Mac refuses an unsigned update, a
 *  signature check rather than a warning. The renderer needs the answer BEFORE
 *  the first check has run (that is when it decides whether to show the
 *  "Update automatically" toggle at all), which `UpdateStatus.manual` cannot
 *  give it — `manual` only appears once a check has produced a status.
 *
 *  Deliberately a capability, not a platform string: when the Apple Developer
 *  ID is bought this returns true everywhere, every consumer of it collapses to
 *  its Windows branch, and the whole macOS half of this feature is deletable.
 *  See docs/feature-updates.md. */
export function canSelfInstall(): boolean {
  return process.platform !== 'darwin'
}

/** The release the manual flow last found, so `downloadUpdate` knows what to
 *  fetch without asking GitHub a second time. */
let macFound: FeedRelease | null = null

/** macOS: ask the feed directly. electron-updater is never touched — it cannot
 *  help here — so this is a plain read of the same information Windows gets.
 *
 *  Two guards, not one, and the first version of this shipped with only the
 *  second and it still lost. Declining outright while a download is already
 *  running (guard 1) misses the case where a check starts first and a
 *  download finishes WHILE it is still waiting on the network — so the
 *  result is also re-checked against the CURRENT status once the round trip
 *  answers (guard 2). The bug that made both necessary: this function used
 *  to call `setStatus({state:'checking'})` unconditionally as its first act,
 *  which overwrote a `ready` status the instant a check began — so by the
 *  time a "don't downgrade ready" check ran after the network call, `ready`
 *  had already been erased and there was nothing left to protect. A
 *  three-download-plus-a-check race confirmed this 2026-08-26: the checking
 *  overwrite fired before the guard could see what state it was destroying,
 *  and a perfectly good downloaded file was reported as merely `available`
 *  again. Fixed by never touching status with `checking` in the first place
 *  when a finished download is already sitting there — nothing about a
 *  redundant check needs to interrupt that with a flicker. */
async function checkMac(): Promise<UpdateStatus> {
  if (macDownload) return status
  // A finished download only counts while its file is still there — deleted from Downloads, the
  // status sat on "ready" for good (bug scan 2026-12-11, item 19).
  const stillThere = (s: UpdateStatus): boolean => !s.filePath || existsSync(s.filePath)
  const readyBefore = status.state === 'ready' && stillThere(status) ? status : null
  if (!readyBefore) setStatus({ state: 'checking', manual: true })
  const found = await checkMacUpdate()
  if (macDownload) return status
  // Re-read NOW, not just what was captured before the network round trip —
  // a download that started AFTER this check began could have finished
  // during the await, and its `ready` deserves the same protection.
  const readyNow = readyBefore ?? (status.state === 'ready' && stillThere(status) ? status : null)
  if (readyNow?.version) {
    // Only a genuinely NEWER release may override — not "the same version
    // again" (a plain `!==` would treat that as different) and not "nothing
    // at all" (found === null, e.g. a rate limit or a dropped connection on
    // THIS check, which says nothing about the file already on disk).
    if (!found || !isNewerVersion(found.version, readyNow.version)) return status
  }
  macFound = found
  if (!found) {
    // Also the offline answer. Saying "you are up to date" when the check
    // never happened would be a lie, so the message carries the doubt rather
    // than the state pretending to certainty.
    setStatus({
      state: 'none',
      manual: true,
      message: 'No newer version found. If you are offline, this only means the check could not run.'
    })
  } else {
    setStatus({ state: 'available', version: found.version, manual: true })
  }
  return status
}

/** The in-flight download, so a second call joins it instead of starting a
 *  race. Neither the sidebar strip's button nor the Settings one disables
 *  itself between click and response — a real double-click, or clicking both
 *  at once, reaches here as two calls with nothing in the renderer stopping
 *  them. Confirmed 2026-08-26: without this, two `downloadMacDmg` calls wrote
 *  the same `.part` path concurrently, and the second's `fs.rename` failed
 *  with ENOENT because the first had already moved it — which overwrote a
 *  genuine `ready` with a scary error the user had no reason to hit. */
let macDownload: Promise<UpdateStatus> | null = null

/** macOS: fetch the .dmg into Downloads, then report where it landed. */
async function downloadMac(): Promise<UpdateStatus> {
  if (macDownload) return macDownload
  const run = downloadMacOnce()
  macDownload = run.finally(() => {
    macDownload = null
  })
  return macDownload
}

async function downloadMacOnce(): Promise<UpdateStatus> {
  const target = macFound
  if (!target) {
    await checkMac()
    if (!macFound) return status
    return downloadMacOnce()
  }
  setStatus({ state: 'downloading', version: target.version, percent: 0, manual: true })
  try {
    const filePath = await downloadMacDmg(target, (percent) => {
      // Only while this download is still the current one — a status that has
      // moved on (an error, or the user checking again) must not be dragged
      // back to `downloading` by a late progress event.
      if (status.state === 'downloading') {
        setStatus({ state: 'downloading', version: target.version, percent, manual: true })
      }
    })
    setStatus({ state: 'ready', version: target.version, manual: true, filePath })
  } catch (e) {
    setStatus({ state: 'error', manual: true, message: plainUpdateError(e, true) })
  }
  return status
}

/** macOS `ready`: show the finished .dmg in Finder. The app cannot open it for
 *  them — replacing a running application is the user's job on macOS, and the
 *  Finder window is where that job starts. */
export async function revealUpdate(): Promise<void> {
  if (status.state !== 'ready' || !status.filePath) return
  if (!existsSync(status.filePath)) {
    // Gone from Downloads: offer it again rather than pointing Finder at nothing.
    setStatus({ state: 'available', version: status.version, manual: true })
    return
  }
  shell.showItemInFolder(status.filePath)
}

/** Prepare the updater and start the background schedule. Safe to call in dev;
 *  on macOS it takes the manual route instead.
 *
 *  **The check always runs — the `autoUpdate` pref does not gate it** (changed
 *  2026-08-27). It used to return early when the pref was off, on both
 *  platforms, so turning the toggle off meant the app never asked GitHub
 *  anything and nothing was ever surfaced: an install could sit months behind
 *  and look identical to an up-to-date one. That silence is the bug this
 *  feature exists to fix, and a preference about *installing* was never a
 *  reasonable place to also switch off *knowing*.
 *
 *  So the pref now governs exactly one thing: whether Windows downloads and
 *  stages an available update in the background (`autoDownload`). Nothing is
 *  ever downloaded on macOS without a click regardless, which is why there is
 *  no equivalent line in that branch — and why Settings hides the toggle there
 *  (see canSelfInstall). */
export async function initUpdater(): Promise<void> {
  if (isMac()) {
    // MAC_UNSIGNED_WORKAROUND — reads the releases feed directly; see macUpdate.ts.
    // Same cadence as Windows: late enough not to compete with first paint,
    // then every six hours for a window left open.
    setTimeout(() => void checkMac(), 10_000).unref()
    setInterval(() => void checkMac(), 6 * 60 * 60 * 1000).unref()
    return
  }
  const reason = unsupportedReason()
  if (reason) {
    setStatus({ state: 'unsupported', message: reason })
    return
  }
  wire()
  const { autoUpdate } = await getUpdatePrefs()
  updater().autoDownload = autoUpdate

  // Delayed so a check never competes with first paint, then every 6 hours for
  // a long-running window.
  setTimeout(() => void checkNow(), 10_000).unref()
  setInterval(() => void checkNow(), 6 * 60 * 60 * 1000).unref()
}

/** Manual "Check now". Reports errors as status rather than throwing, so the
 *  button can never take the renderer down with it. */
export async function checkNow(): Promise<UpdateStatus> {
  if (isMac()) return checkMac()
  const reason = unsupportedReason()
  if (reason) {
    setStatus({ state: 'unsupported', message: reason })
    return status
  }
  wire()
  try {
    await updater().checkForUpdates()
  } catch (e) {
    if (status.state !== 'ready') setStatus({ state: 'error', message: plainUpdateError(e) })
  }
  return status
}

/** Explicit download, for when auto-download is off and the user opts in. */
export async function downloadUpdate(): Promise<UpdateStatus> {
  if (isMac()) return downloadMac()
  if (unsupportedReason()) {
    await shell.openExternal(RELEASES_URL)
    return status
  }
  wire()
  try {
    setStatus({ state: 'downloading', version: status.version, percent: 0 })
    await updater().downloadUpdate()
  } catch (e) {
    setStatus({ state: 'error', message: plainUpdateError(e, true) })
  }
  return status
}

/** Apply a staged update now. Quits the app; the before-quit flush in index.ts
 *  still runs first, so unsaved edits are written before the installer starts. */
export function installNow(): void {
  if (status.state !== 'ready') return
  // A dev run can download and verify an update but cannot replace itself — the
  // installer needs a real install to write over. Say so rather than failing
  // somewhere confusing inside Squirrel.
  if (!app.isPackaged) {
    setStatus({
      state: 'error',
      message: 'Downloaded and verified, but a dev build cannot install itself. Use a packaged build.'
    })
    return
  }
  if (process.platform === 'linux') {
    // Not quitAndInstall: see relaunchWhenGone. Quitting is enough to install —
    // wire() keeps autoInstallOnAppQuit on, so electron-updater's quit handler
    // swaps the new file in once the flush in index.ts has run.
    const appImage = process.env.APPIMAGE
    if (appImage && path.isAbsolute(appImage)) relaunchWhenGone(appImage)
    app.quit()
    return
  }
  // isSilent=false so the NSIS installer shows its progress; isForceRunAfter=true
  // so the app comes back up on the new version.
  updater().quitAndInstall(false, true)
}

/** Linux only: open Notealise.AppImage again once this copy has fully exited.
 *
 *  electron-updater's own restart (`quitAndInstall(…, true)`) starts the new
 *  file straight away, while this copy is still closing and still holds the
 *  single-instance lock (index.ts). The new copy finds the lock taken and
 *  quits, and the user is left with no window at all. Windows never meets this:
 *  its installer waits for the app to close before starting it again.
 *
 *  So a small shell waits for this process to be gone (giving up after 30s),
 *  then opens whatever sits at the AppImage's path — by then the new version,
 *  swapped in by the quit handler. /bin/sh rather than app.relaunch(): the
 *  relauncher Electron would use is this same binary, inside this AppImage's
 *  mount, and that mount is taken down as this copy exits. */
function relaunchWhenGone(appImage: string): void {
  const env = { ...process.env }
  // The new copy's runtime sets APPDIR afresh; one pointing at this copy's
  // mount could only ever be wrong.
  delete env.APPDIR
  const script =
    'i=0; while kill -0 "$1" 2>/dev/null && [ "$i" -lt 300 ]; do sleep 0.1; i=$((i+1)); done; exec "$2"'
  spawn('/bin/sh', ['-c', script, 'notealise-restart', String(process.pid), appImage], {
    detached: true,
    stdio: 'ignore',
    env
  }).unref()
}

// Both setters read-modify-write the whole prefs object. Saving a single field
// would drop the other one — the same clobber that used to live in saveVault.

export async function setAutoUpdate(on: boolean): Promise<UpdateStatus> {
  const prefs = await getUpdatePrefs()
  await saveUpdatePrefs({ ...prefs, autoUpdate: on })
  if (isMac()) {
    if (on) void checkMac()
    return status
  }
  if (!unsupportedReason()) {
    wire()
    updater().autoDownload = on
    if (on) void checkNow()
  }
  return status
}

/** Open the releases page — the fallback when the app can't update itself. */
export async function openReleasesPage(): Promise<void> {
  await shell.openExternal(RELEASES_URL)
}
