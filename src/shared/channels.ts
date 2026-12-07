// IPC channel names shared by main (handlers) and preload (invokers), so the
// two can never drift apart.
export const CH = {
  getVault: 'vault:get',
  pickVault: 'vault:pick',
  listTree: 'vault:listTree',
  readNote: 'vault:readNote',
  writeNote: 'vault:writeNote',
  /** Earlier versions of a note (docs/plans/note-versions.md) */
  listVersions: 'vault:listVersions',
  readVersion: 'vault:readVersion',
  keepVersionNow: 'vault:keepVersionNow',
  createNote: 'vault:createNote',
  createFolder: 'vault:createFolder',
  untitledNames: 'vault:untitledNames',
  renameEntry: 'vault:renameEntry',
  moveEntryInto: 'vault:moveEntryInto',
  /** renderer -> main: raw bytes of a vault file, for showing an image inline */
  readAsset: 'vault:readAsset',
  /** renderer -> main: the address a vault picture or video is shown from
   *  (shared/mediaUrl.ts) — the file itself never crosses */
  mediaUrl: 'vault:mediaUrl',
  /** renderer -> main: bytes already in hand (paste/drop) to write beside a
   *  note, collision-safe-named. Returns the actual vault-relative path. */
  writeAsset: 'vault:writeAsset',
  /** renderer -> main: native picker filtered to images/video; each picked
   *  file is read and written beside the note in one round trip. */
  pickAttachment: 'vault:pickAttachment',
  /** renderer -> main: the [[wiki links]] of every note (or just the given ones) */
  scanLinks: 'vault:scanLinks',
  /** renderer -> main: which notes contain any of these strings (the first cut of
   *  "who links into the folder that just moved") */
  notesMentioning: 'vault:notesMentioning',
  /** renderer -> main: read/write appearance settings (.mdnotes/settings.json) */
  getSettings: 'settings:get',
  setSettings: 'settings:set',
  settingsHeld: 'settings:held',
  /** renderer(preload) -> main, SYNCHRONOUS: cached theme/density for pre-paint */
  settingsCache: 'settings:cache',
  /** renderer -> main: the space-preset library (see shared/presets.ts). It
   *  lives in the app itself (userData), never in a vault — which is what lets a
   *  look survive changing source folder with nothing to move and nothing to ask. */
  listPresets: 'presets:list',
  /** mirror the open vault's spaces into the library — no "save" button */
  syncPresets: 'presets:sync',
  renamePreset: 'presets:rename',
  deletePreset: 'presets:delete',
  /** write presets to a .mdpreset file the user picks — one look, or the lot */
  exportPresets: 'presets:export',
  /** read one back in: the button passes nothing and main opens a picker; a
   *  drag-and-drop passes the file's text, already read in the renderer */
  importPresets: 'presets:import',
  /** Settings → Transfer data. The whole "lives only on this machine" bundle
   *  (preset library + custom fonts + downloaded-font ids + the auto-update
   *  setting) — write it to a file, read one back, or just count what's on this
   *  machine now. See shared/transfer.ts and main/transfer.ts. */
  exportTransfer: 'transfer:export',
  importTransfer: 'transfer:import',
  transferInventory: 'transfer:inventory',
  /** Settings → Data → Save a copy: the whole notes folder as one .zip, saved
   *  where the person chooses (main/vaultZip.ts). Takes no path from the window. */
  saveVaultZip: 'vaultZip:save',
  /** Show the .zip just saved in Finder / File Explorer — main remembers which. */
  revealVaultZip: 'vaultZip:reveal',
  /** main -> renderer: how far through the .zip is */
  vaultZipProgress: 'vaultZip:progress',
  /** renderer -> main: a note, already turned into a page (shared/printNote.ts),
   *  to save as a PDF or send to the printer. See main/printNote.ts. */
  printNote: 'note:print',
  /** renderer -> main: the same page made into a PDF for the Save as window's
   *  preview only; null lets the last one go. */
  printPreview: 'note:print-preview',
  /** renderer -> main: fonts downloaded or imported on THIS install
   *  (userData/fonts/) — see shared/fonts.ts and main/fonts.ts */
  listInstalledFonts: 'fonts:listInstalled',
  downloadFont: 'fonts:download',
  importCustomFont: 'fonts:importCustom',
  removeFont: 'fonts:remove',
  /** renderer -> main: order/pins/archive/bin (.mdnotes/workspace.json) */
  getWorkspace: 'workspace:get',
  updateEntry: 'workspace:updateEntry',
  updateEntries: 'workspace:updateEntries',
  reorderEntries: 'workspace:reorder',
  trashEntries: 'workspace:trash',
  restoreEntries: 'workspace:restore',
  purgeEntries: 'workspace:purge',
  /** the 7-day safety net items purging the bin now land in, Settings-only */
  restoreRecoveryEntries: 'workspace:restoreRecovery',
  purgeRecoveryEntries: 'workspace:purgeRecovery',
  deleteSpace: 'workspace:deleteSpace',
  /** renderer -> main: in-app updates (electron-updater over the GitHub feed) */
  getUpdateState: 'update:get',
  checkForUpdate: 'update:check',
  downloadUpdate: 'update:download',
  installUpdate: 'update:install',
  setAutoUpdate: 'update:setAuto',
  openReleases: 'update:openReleases',
  /** macOS only: show the downloaded .dmg in Finder (it cannot self-install) */
  revealUpdate: 'update:reveal',
  getAppVersion: 'app:version',
  /** renderer -> main: does the OPEN vault already have a .mdnotes/settings.json?
   *  i.e. has this folder been set up with the app before — the signal the
   *  onboarding Vault step uses to offer "pick up where you left off" when this
   *  machine's own record was wiped. */
  vaultEstablished: 'app:vaultEstablished',
  /** renderer -> main: has this install ever finished onboarding? */
  getOnboarded: 'app:getOnboarded',
  /** renderer -> main: mark onboarding finished for good */
  setOnboarded: 'app:setOnboarded',
  /** renderer -> main: which step to resume onboarding at, if the app quit
   *  mid-flow. Null means none saved — start at 'welcome'. */
  getOnboardingStep: 'app:getOnboardingStep',
  /** renderer -> main: persist the current step (or clear it with null) */
  setOnboardingStep: 'app:setOnboardingStep',
  /** renderer -> main: reveal a vault-relative path in the OS file explorer,
   *  boundary-checked the same way every other vault path is */
  revealInFolder: 'vault:revealInFolder',
  // Deliberately a NEW channel rather than a field on an existing one: a main
  // process that predates this fix does not answer it at all, which is exactly
  // how the renderer detects that it is talking to a stale one. See boot.ts.
  bootInfo: 'app:bootInfo',
  /** renderer -> main: dev-only. Wipe the disposable onboarding-test vault,
   *  switch to it, and clear hasOnboarded — one click, never the real vault */
  resetOnboardingTestVault: 'app:resetOnboardingTestVault',
  /** renderer -> main: open the default mail app with a pre-filled bug report */
  sendBugReport: 'app:sendBugReport',
  /** renderer -> main: open the default mail app with a pre-filled feature request */
  sendFeatureRequest: 'app:sendFeatureRequest',
  /** renderer -> main: open a URL in the default browser (host-allowlisted) */
  openExternal: 'app:openExternal',
  /** renderer -> main: ask a website for a pasted address's title (and a
   *  video's picture). Only ever sent by a paste — see main/linkPreview.ts. */
  lookUpLink: 'app:lookUpLink',
  /** renderer -> main: the picture kept for a video, from disk only */
  linkThumb: 'app:linkThumb',
  /** renderer -> main: open a document the vault holds in its own app */
  openVaultFile: 'vault:openVaultFile',
  /** the app that would edit a PDF, Word or Excel file ("Excel") (main/sideBySide.ts) */
  docAppName: 'vault:docAppName',
  /** open a document in that app, lined up beside this window */
  editBeside: 'vault:editBeside',
  /** this window back to the size it was before `editBeside` */
  undoEditBeside: 'vault:undoEditBeside',
  /** a document's contents for its tab (main/docView.ts) — never a PDF, which is
   *  shown from its media address */
  readDocument: 'vault:readDocument',
  /** an edited text or CSV file saved back where it is (vault.ts writeTextDoc) */
  writeTextDoc: 'vault:writeTextDoc',
  /** renderer -> main: may the app use the microphone (asks once on macOS) */
  microphoneAccess: 'voice:microphoneAccess',
  /** renderer -> main: convert a recording the player can't play into .m4a */
  convertAudio: 'voice:convertAudio',
  /** renderer -> main: a native picker for recordings; returns names + bytes */
  pickAudioFiles: 'voice:pickAudioFiles',
  /** renderer -> main: save as you record (main/vault.ts "a recording kept as it
   *  is made") — open one, add a piece, finish it, list what a crash left */
  recordingBegin: 'voice:recordingBegin',
  recordingAppend: 'voice:recordingAppend',
  recordingEnd: 'voice:recordingEnd',
  recordingsLeft: 'voice:recordingsLeft',
  /** renderer -> main: Transcribe (main/transcribe.ts) — is the program here; open a
   *  job, send it 16 kHz samples in pieces, run it (resolves with the text), cancel */
  transcribeAvailable: 'voice:transcribeAvailable',
  transcribeBegin: 'voice:transcribeBegin',
  transcribeAppend: 'voice:transcribeAppend',
  transcribeRun: 'voice:transcribeRun',
  transcribeCancel: 'voice:transcribeCancel',
  /** renderer -> main: a recording's kept word times, or null (missing / recording changed) */
  transcribeWordTimes: 'voice:transcribeWordTimes',
  /** renderer -> main: "More accurate transcription" — status, one-time download, cancel, remove */
  accurateStatus: 'voice:accurateStatus',
  accurateDownload: 'voice:accurateDownload',
  accurateCancel: 'voice:accurateCancel',
  accurateRemove: 'voice:accurateRemove',
  /** renderer -> main: which import formats this build supports */
  importFormats: 'import:formats',
  /** renderer -> main: notes import — open a native picker scoped by format */
  importPickSource: 'import:pickSource',
  /** renderer -> main: unpack what was picked (a .zip) into a readable folder */
  importPrepare: 'import:prepare',
  /** renderer -> main: a lightweight summary, before anything is written */
  importPreview: 'import:preview',
  /** renderer -> main: run the import for real */
  importRun: 'import:run',
  /** renderer -> main: stop the running import at the next safe point */
  importCancel: 'import:cancel',
  /** main -> renderer: progress pushed during a run */
  importProgress: 'import:progress',
  /** main -> renderer: update progress/state changed */
  updateStatus: 'update:status',
  /** main -> renderer: how far a transcription has got */
  transcribeProgress: 'voice:transcribeProgress',
  /** main -> renderer: how far the "More accurate transcription" download has got */
  accurateProgress: 'voice:accurateProgress',
  /** main -> renderer: debounced external-change notification */
  changed: 'vault:changed',
  /** main -> renderer: an application-menu item was invoked */
  menuCommand: 'menu:command',
  /** main -> renderer: flush unsaved edits, we're about to quit */
  beforeQuit: 'app:before-quit',
  /** renderer -> main: flush done, safe to quit */
  flushed: 'app:flushed'
} as const
