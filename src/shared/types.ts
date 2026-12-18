// Shared contract between main, preload, and renderer.
// Pure types only — safe to import from any process.

import type { AppSettings } from './settings'
import type { PresetDraft, PresetImportResult, SpacePreset } from './presets'
import type { EntryMeta, MediaOrigin, RestoreResult, Workspace } from './workspace'
import type { LinkRow } from './links'
import type { LinkInfo } from './embeds'
import type { UpdatePrefs, UpdateStatus } from './update'
import type { VaultZipProgress, VaultZipResult } from './vaultZip'
import type {
  ImportFormat,
  ImportFormatInfo,
  ImportPickMode,
  ImportPreview,
  ImportProgress,
  ImportResult
} from './notesImport'
import type { EditBeside } from './sideBySide'
import type { DownloadFontResult, ImportCustomFontResult, InstalledFont } from './fonts'
import type {
  TransferExportSummary,
  TransferImportResult,
  TransferInventory
} from './transfer'
import type { PrintNoteRequest, PrintNoteResult, PrintPreviewResult } from './printNote'
import type { DocResult } from './docs'
import type { NoteVersion } from './noteVersions'

/** A node in the vault file tree. `path` is always vault-relative, POSIX-style
 *  ("/" separators), and "" denotes the vault root. */
export interface TreeNode {
  name: string
  /** vault-relative path, e.g. "notes/todo.md" ("" for the root) */
  path: string
  /** 'file' is a NOTE (.md). 'doc' is a document beside the notes — a PDF, a
   *  Word or Excel file, slides (shared/docs.ts) — listed so it can be opened in
   *  a tab or in its own app, and never treated as a note: no preview, no word
   *  count, no links, never written (docs/plans/file-tabs.md). */
  type: 'dir' | 'file' | 'doc'
  /** present only when type === 'dir' */
  children?: TreeNode[]
  /** folders only: set when the folder couldn't be read (no permission, or
   *  something else has hold of it). It is still listed, with no children, and
   *  the sidebar says so where its notes would be. Absent for an empty folder. */
  unreadable?: true
  /** files only: a short plain-text snippet of the note's opening, for the
   *  second line of a sidebar row. Absent when the file couldn't be read. */
  preview?: string
  /** files only, epoch ms. Absent when the file couldn't be stat'd — which is
   *  why the UI must treat them as optional rather than as "1970". */
  createdAt?: number
  updatedAt?: number
  /** documents only: the file's size in bytes */
  size?: number
}

/** Pushed to the renderer (debounced) when the watcher sees external changes.
 *  `paths` are vault-relative. The renderer re-fetches the tree; if the open
 *  note is among `paths` it re-reads it. */
export interface VaultChange {
  paths: string[]
}

/** Which computer the app is on, as far as a voice-note message needs to know:
 *  where the microphone switch lives differs (System Settings on a Mac,
 *  Settings on Windows), and so does which converter exists. */
export type VoicePlatform = 'darwin' | 'win32' | 'linux' | 'other'

/** `microphoneAccess()`'s answer. `denied` — the person said no, or switched the
 *  app off in the system's privacy settings; `restricted` — something above them
 *  (a work profile, parental controls) forbids it; `unavailable` — there is no
 *  microphone the system will hand over. */
export type MicAccess =
  | { ok: true }
  | { ok: false; reason: 'denied' | 'restricted' | 'unavailable'; platform: VoicePlatform }

/** What a recording kept as it is made says about itself. */
export interface RecordingInfo {
  /** the note it is being recorded into (vault path) */
  note: string
  /** when Start was pressed, ISO */
  startedAt: string
  /** the file type it will be saved as: 'm4a' */
  ext: string
}

/** A recording an earlier run left unfinished, now saved beside its note. */
export interface RecoveredRecording {
  note: string
  /** the recovered file (vault path) */
  file: string
  startedAt: string
}

/** `convertAudio()`'s answer. `unsupported` — this computer has no converter that
 *  reads this kind of file (a .wma on a Mac, anything on Linux without ffmpeg);
 *  `failed` — the converter ran and gave up (a damaged file); `too-big` — over
 *  the size limit main will take into memory. */
export type ConvertedAudio =
  | { ok: true; name: string; data: Uint8Array }
  | { ok: false; reason: 'unsupported' | 'failed' | 'too-big'; platform: VoicePlatform }

/** `pickAudioFiles()`'s answer: the chosen recordings' names and bytes, and the
 *  names of any left out for being over the size limit. */
export interface PickedAudio {
  files: { name: string; data: Uint8Array }[]
  tooBig: string[]
}

/** How far a transcription has got (main -> renderer). `waiting` — how many are
 *  ahead of it in line (0 = running now); `etaMs` — the guess at what's left, null
 *  while it is too early to say. */
export interface TranscribeProgress {
  job: string
  percent: number
  etaMs: number | null
  waiting: number
  /** true while the Base file's one-time download runs (percent is the download's) */
  preparing?: boolean
}

/** One word and when it was said, in ms from the recording's start. */
export interface WordTime {
  text: string
  from: number
  to: number
}

/** "More accurate transcription" (Whisper Turbo, a one-time 550 MB download). */
export interface AccurateStatus {
  state: 'none' | 'downloading' | 'ready'
  received: number
  total: number
}
/** `accurateDownload()`'s answer. `offline` — no connection, or it stalled; `damaged` —
 *  the file didn't match its fingerprint and was thrown away; `no-space` — not enough room
 *  on the disk; `busy` — a download is already going. */
export type AccurateDownload =
  | { ok: true }
  | { ok: false; reason: 'offline' | 'damaged' | 'no-space' | 'failed' | 'cancelled' | 'busy' }

/** `transcribeRun()`'s answer. `unavailable` — this copy of the app has no Whisper
 *  program; `empty` — no words were heard; `failed` — the program stopped with an
 *  error (or got stuck); `cancelled` — Cancel, or the window closed. */
export type TranscribeResult =
  | {
      ok: true
      paragraphs: string[]
      /** every word and when it was said (ms from the recording's start) — for the clip
       *  editor's "edit by the words"; the note itself stores only the text */
      words: WordTime[]
      language: string | null
      /** true when Whisper Turbo did the transcribing ("More accurate transcription") */
      accurate: boolean
    }
  | { ok: false; reason: 'unavailable' | 'empty' | 'failed' | 'cancelled' | 'offline' | 'no-space' }

/** The typed API exposed on `window.api` by the preload bridge. Every path
 *  argument is vault-relative and validated against the vault root in main. */
export interface VaultApi {
  /** The user's own language and region ("fr-FR", "en-GB"), for formatting dates
   *  and numbers — not the interface language, which is English. Read by main
   *  from `app.getPreferredSystemLanguages()`; absent in the browser preview. Use
   *  `userLocale` from renderer/src/intl.ts rather than reading this directly. */
  readonly systemLocale?: string
  /** Current vault path, or null if none is set / the saved one is gone. */
  getVault(): Promise<string | null>
  /** Open the OS folder picker; persists and returns the chosen path, or null
   *  if the user cancelled. */
  pickVault(): Promise<string | null>
  /** Recursive tree of the vault (folders first, then alphabetical). */
  listTree(): Promise<TreeNode[]>
  /** `opened`: read to show it in a tab (Earlier versions then remembers what it said). */
  readNote(path: string, opened?: boolean): Promise<string>
  /** Raw bytes of a vault file, for rendering an image inline in the editor. */
  readAsset(path: string): Promise<Uint8Array>
  /** The address to give an <img> or <video> for a vault file — main
   *  serves it a piece at a time, so the file is never held in the window
   *  (shared/mediaUrl.ts). Rejects when the file isn't there. */
  mediaUrl(path: string): Promise<string>
  /** Write bytes already in the renderer's hand (a pasted or dropped file)
   *  into `dirPath`, named after `filename` and de-duplicated. ALWAYS use the
   *  returned vault-relative path, never the one asked for. */
  writeAsset(dirPath: string, filename: string, data: Uint8Array): Promise<string>
  /** Open a native picker filtered to images/video, read and write each
   *  chosen file into `dirPath` in one round trip. Null if cancelled. */
  pickAttachment(dirPath: string): Promise<{ path: string; kind: 'image' | 'video' }[] | null>
  writeNote(path: string, content: string): Promise<void>
  /** Earlier versions of a note, newest first (docs/plans/note-versions.md). */
  listVersions(path: string): Promise<NoteVersion[]>
  /** The text of one earlier version — `token` from `listVersions`. */
  readVersion(path: string, token: string): Promise<string>
  /** Keep the note as it is on disk now as a version, before a restore replaces it. */
  keepVersionNow(path: string): Promise<void>
  /** Create `<dirPath>/<name>.md` ("" = vault root; with no name, the vault's next "Untitled N"),
   *  or "<name> (2).md" etc. if that name's taken. The name is sanitised, so
   *  ALWAYS use the vault-relative path this returns rather than the one asked
   *  for. */
  createNote(dirPath: string, name?: string): Promise<string>
  /** Create a folder inside `dirPath`, named `name` (or the vault's next
   *  "Untitled N" when omitted), suffixed " (2)" etc. if taken. The name is sanitised, so ALWAYS
   *  use the vault-relative path this returns rather than the one asked for. */
  createFolder(dirPath: string, name?: string): Promise<string>
  /** The next `count` names from the vault's one "Untitled N" count (shared/untitled.ts) —
   *  for voice notes made without a name. A number is never given out twice. */
  untitledNames(count: number): Promise<string[]>
  /** Rename/move; target segment sanitised. Migrates the entry's workspace.json
   *  key (and its descendants'). Returns the actual new rel path. */
  renameEntry(from: string, to: string): Promise<string>
  /** Move an entry into the folder `toDir`, keeping its name — the archive's
   *  way in and Put back's way out. The folder is made if it isn't there, and a
   *  name already taken in it is suffixed (" (2)") rather than refused. Migrates
   *  the workspace.json key like `renameEntry`. Returns the actual new rel path. */
  moveEntryInto(from: string, toDir: string): Promise<string>
  /** Every note's outgoing [[wiki links]], for the backlink half of the links
   *  block. Pass `paths` to rescan only those notes (what the watcher reports);
   *  omit it for the whole vault. Returns links only — never note contents. */
  scanLinks(paths?: string[]): Promise<LinkRow[]>
  /** Vault paths of the notes whose text contains any of `needles`. A first cut
   *  for "which notes link into the folder that just moved" — the caller still
   *  has to look at each one. */
  notesMentioning(needles: string[]): Promise<string[]>
  /** Appearance settings for the active vault (or cached defaults if none). */
  getSettings(): Promise<AppSettings>
  /** Merge a partial settings change; persists and returns the full result. `base`: the window's copy the
   *  change was worked out from, when it may not have caught up with the last save's answer yet. */
  setSettings(partial: Partial<AppSettings>, base?: AppSettings): Promise<AppSettings>
  /** True while the open vault's settings.json exists but couldn't be read, so the window was
   *  handed stand-in settings: every save is refused until getSettings reads the real file. */
  settingsHeld(): Promise<boolean>

  // --- space presets (userData/presets.json) --------------------------------
  // The library that outlives the open vault, which is exactly why it is not
  // stored in one. See shared/presets.ts.
  /** Every saved look, newest first. */
  listPresets(): Promise<SpacePreset[]>
  /** Mirror the open vault's spaces into the library and return it. Writes only
   *  what actually changed, so it is safe to call on every settings change.
   *  Never deletes: a preset whose space is gone is the point of the feature. */
  syncPresets(drafts: PresetDraft[]): Promise<SpacePreset[]>
  /** Follow a space's folder rename, so the library keeps one row for it. */
  renamePreset(from: string, to: string, origin: string): Promise<SpacePreset[]>
  /** Remove one saved preset for good. */
  deletePreset(id: string): Promise<SpacePreset[]>
  /** Write presets to a `.mdpreset` file the user chooses — `ids` for a
   *  selection, null for the whole library. Returns the path, or null if
   *  cancelled. */
  exportPresets(ids: string[] | null): Promise<string | null>
  /** Add presets from a file. Pass nothing and main opens a picker; pass the
   *  file's text (what a drag-and-drop already has) and it reads that. Always
   *  ADDS — an imported look never overwrites one of yours. */
  importPresets(text?: string): Promise<PresetImportResult>

  // --- transfer data: the "lives only on this machine" bundle ---------------
  // See shared/transfer.ts. Everything visual already travels inside the vault
  // folder; this is the preset library + custom fonts + downloaded-font list +
  // the auto-update setting, none of which do.
  /** Write the bundle to a `.notealisedata` file the user picks. Returns the
   *  path and a count of what went in, or null if the save dialog was
   *  cancelled. */
  exportTransfer(): Promise<{ path: string; summary: TransferExportSummary } | null>
  /** Read a bundle back in. Pass nothing and main opens a picker; pass the
   *  file's text (drag-and-drop) and it reads that. Presets and fonts ADD, never
   *  overwrite; downloaded catalogue fonts are re-fetched best-effort; the
   *  auto-update setting is only reported back, for the page's explicit "Apply". */
  importTransfer(text?: string): Promise<TransferImportResult>
  /** Live counts for the "on this machine now" panel. */
  transferInventory(): Promise<TransferInventory>

  // --- save a copy of everything (shared/vaultZip.ts) ------------------------
  /** Ask where to save, then write the whole notes folder there as one .zip. */
  saveVaultZip(): Promise<VaultZipResult>
  /** Show the .zip saved last in the computer's own file window. */
  revealVaultZip(): Promise<void>
  /** Subscribe to progress while the .zip is written; returns an unsubscribe. */
  onVaultZipProgress(cb: (p: VaultZipProgress) => void): () => void

  // --- print / save as PDF (shared/printNote.ts) -----------------------------
  /** Send a note, already turned into a page, to the printer or a PDF file.
   *  Main builds the sealed page, asks where to save (PDF) and does the job. */
  printNote(req: PrintNoteRequest): Promise<PrintNoteResult>
  /** The page as a PDF for the Save as window's preview; null forgets the last one. */
  printPreview(req: PrintNoteRequest | null): Promise<PrintPreviewResult>

  // --- fonts: downloaded or user-imported on THIS install (userData/fonts/) -
  // Bundled fonts (Inter/OpenDyslexic/JetBrains Mono/Fraunces) need none of
  // this — they're already real @font-face rules in theme.css. This is only
  // for the rest of shared/fonts.ts's catalogue, plus anything a user brings
  // in themselves. See shared/fonts.ts and main/fonts.ts.
  /** Everything installed so far, downloaded bytes included — read once at
   *  startup so the renderer can inject a @font-face for each. */
  listInstalledFonts(): Promise<InstalledFont[]>
  /** Fetch a catalogue font's woff2 from its `cdnUrl` and cache it in
   *  userData/fonts/downloaded/. Requires network; the app works offline
   *  otherwise. */
  downloadFont(id: string): Promise<DownloadFontResult>
  /** Open a native picker for a .ttf/.otf/.woff/.woff2 file and copy it into
   *  userData/fonts/custom/. The display name is derived from the filename. */
  importCustomFont(): Promise<ImportCustomFontResult>
  /** Take a font out of the collection — a downloaded catalogue font or a
   *  custom import alike; main tells them apart from the id. Any space still
   *  pointing at its id just falls back to the built-in default, the same way
   *  an unrecognised font id always has. */
  removeFont(id: string): Promise<void>

  // --- workspace: order / pins / archive / bin (.mdnotes/workspace.json) -----
  /** The whole organisation sidecar for the active vault. */
  getWorkspace(): Promise<Workspace>
  /** Merge a partial change into one entry's metadata (pin, archive, collapse);
   *  persists (debounced, atomic) and returns the full workspace. */
  updateEntry(path: string, partial: EntryMeta): Promise<Workspace>
  /** Merge a partial change into many entries at once — one write for a whole
   *  multi-select action, instead of one per row. */
  updateEntries(paths: string[], partial: EntryMeta): Promise<Workspace>
  /** Record a new sibling order: each path is assigned its index. Notes and
   *  folders share one sequence per parent. */
  /** `sorted`: save it as the Mix-off order (`sortedOrder`) rather than the Mix-on one. */
  reorderEntries(paths: string[], sorted?: boolean): Promise<Workspace>
  /** Move entries into the recoverable bin (<vault>/.mdnotes/trash/). */
  /** `origins` is vault path → where inside a note that photo/video sat, so a
   *  later Restore can put the note back and not only the file. Only the
   *  editor's grip-delete has one to give; everything else omits it. */
  trashEntries(paths: string[], origins?: Record<string, MediaOrigin>): Promise<Workspace>
  /** Put binned items back where they came from, by trash id. */
  /** Returns where each one actually landed as well as the new workspace — a
   *  name taken since is suffixed, not overwritten, so `from` is a promise the
   *  restore may not have been able to keep. */
  restoreEntries(ids: string[]): Promise<RestoreResult>
  /** Move binned items into the 7-day recovery safety net — nothing is
   *  actually deleted yet. Pass no ids to empty the bin entirely. */
  purgeEntries(ids?: string[]): Promise<Workspace>
  /** Put an item from the recovery safety net back where it came from. Not
   *  surfaced in the normal bin UI — reachable only from Settings. */
  restoreRecoveryEntries(ids: string[]): Promise<RestoreResult>
  /** Force-delete recovery items right now instead of waiting out the 7-day
   *  window — for content sensitive enough that even that's too long. No ids
   *  clears the whole safety net. This IS the permanent, unrecoverable delete. */
  purgeRecoveryEntries(ids?: string[]): Promise<Workspace>
  /** Delete a space's folder straight to the OS trash — deliberately bypasses
   *  the app's own bin (a space is a different level of the hierarchy from the
   *  notes/folders trashed individually). Still recoverable, just from the
   *  OS's own Recycle Bin/Trash rather than in-app. */
  deleteSpace(folder: string): Promise<Workspace>

  // --- in-app updates -------------------------------------------------------
  /** This build's version, the current update state + preference, and whether
   *  this platform can replace its own binary at all (`selfInstall` is false on
   *  the unsigned macOS build — see main/updater.ts's canSelfInstall). */
  getUpdateState(): Promise<{
    version: string
    status: UpdateStatus
    prefs: UpdatePrefs
    selfInstall: boolean
  }>
  /** Ask the GitHub feed whether a newer version exists. */
  checkForUpdate(): Promise<UpdateStatus>
  /** Download an offered update (used when auto-download is off). On macOS this
   *  fetches the .dmg into Downloads instead of staging it — nothing there can
   *  self-install, so the download is as far as the app can take it. */
  downloadUpdate(): Promise<UpdateStatus>
  /** Apply a staged update: flushes, quits, runs the installer, relaunches.
   *  Windows only; on macOS the equivalent is `revealUpdate`. */
  installUpdate(): void
  /** macOS: show the downloaded .dmg in Finder. Replacing a running app is the
   *  user's job there, and the Finder window is where that job starts. */
  revealUpdate(): Promise<void>
  /** Turn background auto-update on/off; persisted in userData. Governs only
   *  whether an available update is DOWNLOADED and staged in the background —
   *  the check itself always runs, on every launch, on both platforms. */
  setAutoUpdate(on: boolean): Promise<UpdateStatus>
  /** Open the GitHub releases page in the default browser. */
  openReleases(): void
  /** Does the OPEN vault already carry a `.mdnotes/settings.json` — i.e. has
   *  this folder been set up with the app before? The onboarding Vault step
   *  asks this so a returning user whose machine was wiped (app-cleaner, new
   *  Mac) can skip straight past the flow instead of being walked through it. */
  vaultEstablished(): Promise<boolean>
  /** Has this install ever finished the onboarding flow? App-level, like
   *  vaultPath — not "is a vault currently open". */
  getOnboarded(): Promise<boolean>
  /** Set or clear it — clearing is the dev "replay onboarding" hook. */
  setOnboarded(value: boolean): Promise<void>
  /** Which step to resume onboarding at if the app quit mid-flow. Null means
   *  none saved — start at 'welcome'. */
  getOnboardingStep(): Promise<string | null>
  /** Persist the current step, or clear it with null. */
  setOnboardingStep(step: string | null): Promise<void>
  /** Reveal a vault-relative path in the OS file explorer, selected. */
  revealInFolder(path: string): Promise<void>
  /** When the MAIN process started, and the app version. Used only to notice
   *  that this window is newer than the process behind it — see boot.ts. */
  bootInfo(): Promise<{ startedAt: number; version: string }>
  /** Dev-only. Wipes the disposable onboarding-test vault, switches to it,
   *  and clears `hasOnboarded`. Returns the new vault path. Never touches
   *  the real vault. */
  resetOnboardingTestVault(): Promise<string>
  /** Opens the user's default mail app with a bug report pre-addressed to the
   *  support inbox. Returns false if no mail client could be opened. */
  sendBugReport(fromEmail: string, message: string): Promise<boolean>
  /** Opens the user's default mail app with a feature request pre-addressed
   *  to the features inbox. Returns false if no mail client could be opened. */
  sendFeatureRequest(fromEmail: string, message: string): Promise<boolean>
  /** Open a URL in the default browser; false if its host isn't allowlisted. */
  openExternal(url: string): Promise<boolean>
  /** Ask the website behind a pasted address for its title (and, for a video,
   *  keep its picture). Resolves with nothing filled in rather than failing —
   *  offline, a slow site and a private address all just mean "no title". */
  lookUpLink(url: string): Promise<LinkInfo>
  /** The picture kept for a video by `lookUpLink`; null if there isn't one.
   *  Disk only — never asks the network. */
  linkThumb(url: string): Promise<Uint8Array | null>
  /** Open a document in the vault (PDF, Word, Excel…) in the program the
   *  computer uses for it. False if it isn't a document we open, isn't there, or
   *  the system couldn't. Main decides what counts — see `openVaultFile`. */
  openVaultFile(path: string): Promise<boolean>
  /** The app that would edit this PDF, Word or Excel file ("Excel"); null for any
   *  other kind, or when nothing on this computer opens it. */
  docAppName(path: string): Promise<string | null>
  /** Open the file in that app and line its window up beside this one. */
  editBeside(path: string): Promise<EditBeside>
  /** Put this window back to the size it was before `editBeside`. */
  undoEditBeside(): Promise<void>
  /** A Word, Excel, CSV or text file as its tab shows it (main/docView.ts). Never
   *  rejects: a file that can't be shown comes back as `{ kind: 'error' }`. */
  readDocument(path: string): Promise<DocResult>
  /** Save an edited .txt or .csv back where it is. Rejects for any other file. */
  writeTextDoc(path: string, content: string): Promise<void>

  // --- voice notes (docs/feature-editor.md "Voice notes") ------------------
  /** Make sure the app may use the microphone. On a Mac this asks the system
   *  the first time (its own "Notealise would like to access the microphone"
   *  box); after that, and on Windows and Linux, it only reports. Call it just
   *  before recording — never at launch. */
  microphoneAccess(): Promise<MicAccess>
  /** Turn a recording the player can't play (a .wma, an Apple Lossless .m4a, an
   *  .amr…) into an .m4a with the computer's own converter. Writes nothing into
   *  the vault: the caller saves the result like any pasted file. */
  convertAudio(filename: string, data: Uint8Array): Promise<ConvertedAudio>
  /** A native picker filtered to recordings. Returns their names and bytes
   *  (nothing is written to the vault — the voice-note path checks and saves
   *  them), or null if the picker was cancelled. */
  pickAudioFiles(): Promise<PickedAudio | null>
  /** Save as you record (Reuben, 2026-11-06): the recording's pieces are kept in
   *  `.mdnotes/recording/` as they arrive, so a crash mid-recording loses at most
   *  the last second. `recordingEnd` throws them away once the recording is safely
   *  saved (or discarded). `recordingsLeft` answers what an earlier run left
   *  unfinished — each moved beside its note as a recovered recording (the saved
   *  path is in `file`), or null for none. */
  recordingBegin(id: string, info: RecordingInfo): Promise<boolean>
  recordingAppend(id: string, data: Uint8Array): Promise<boolean>
  recordingEnd(id: string): Promise<void>
  recordingsLeft(): Promise<RecoveredRecording[]>
  /** Transcribe (docs/plans/transcribe.md): worked out on this computer by the Whisper
   *  program inside the app — nothing goes online. Open a job, send the recording as
   *  16 kHz mono 16-bit samples in pieces (at most 2 hours in all), then run it; the
   *  answer is the words as paragraphs. Writes nothing into the vault. */
  transcribeAvailable(): Promise<boolean>
  /** `recording` — the voice note's file (vault path), so its word times can be kept for the
   *  clip editor; leave it out for a recording that isn't in the vault yet. */
  transcribeBegin(recording?: string): Promise<string>
  transcribeAppend(job: string, samples: Int16Array): Promise<void>
  transcribeRun(job: string): Promise<TranscribeResult>
  transcribeCancel(job: string): Promise<void>
  onTranscribeProgress(cb: (p: TranscribeProgress) => void): () => void
  /** The word times kept when this recording was transcribed, or null when there are none or
   *  the recording has changed since (moved, renamed, edited). Never transcribes by itself. */
  transcribeWordTimes(recording: string): Promise<WordTime[] | null>
  accurateStatus(): Promise<AccurateStatus>
  /** The one-time Turbo download, only on the user's click. Resolves when it ends. */
  accurateDownload(): Promise<AccurateDownload>
  accurateCancel(): Promise<void>
  /** Back to Base: deletes the download. `ok: false` while a transcription is running. */
  accurateRemove(): Promise<{ ok: boolean }>
  onAccurateProgress(cb: (p: { received: number; total: number }) => void): () => void
  /** Subscribe to update state changes; returns an unsubscribe function. */
  onUpdateStatus(cb: (status: UpdateStatus) => void): () => void

  // --- notes import ------------------------------------------------------
  /** Formats this build can import — Apple Notes only exists on macOS — and,
   *  for each, which source-picking dialogs to offer on this platform. */
  importFormats(): Promise<ImportFormatInfo[]>
  /** Opens a native picker scoped to the format and mode. `mode` must be one
   *  the format reported in `importFormats`; anything else falls back to its
   *  first. Null if cancelled. */
  importPickSource(format: ImportFormat, mode: ImportPickMode): Promise<string[] | null>
  /** Unpacks what was picked (a .zip) into a folder the importer can read.
   *  Separate from the picker because it can take minutes on a big export. */
  importPrepare(format: ImportFormat, paths: string[]): Promise<string[]>
  /** A lightweight summary (counts/warnings) without writing anything. */
  importPreview(format: ImportFormat, paths: string[]): Promise<ImportPreview>
  /** Runs the import for real; everything lands in one new space. */
  importRun(format: ImportFormat, paths: string[], spaceName: string): Promise<ImportResult>
  /** Stop the running import at the next note boundary. What's already been
   *  written stays, in its own space, for you to keep or delete. */
  importCancel(): Promise<void>
  /** Subscribe to progress pushed during a run; returns an unsubscribe function. */
  onImportProgress(cb: (p: ImportProgress) => void): () => void

  /** Subscribe to external-change events; returns an unsubscribe function. */
  onVaultChanged(cb: (change: VaultChange) => void): () => void
  /** Subscribe to application-menu commands (e.g. "new-note"); returns unsubscribe. */
  onMenuCommand(cb: (cmd: string) => void): () => void
  /** Subscribe to the pre-quit flush request; returns unsubscribe. */
  onBeforeQuit(cb: () => void): () => void
  /** Tell main that unsaved edits are flushed and it may quit. */
  notifyFlushed(): void
}
