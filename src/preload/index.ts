import { contextBridge, ipcRenderer } from 'electron'
import { CH } from '../shared/channels'
import type { TranscribeProgress, VaultApi, VaultChange } from '../shared/types'
import type { UpdateStatus } from '../shared/update'
import type { ImportProgress } from '../shared/notesImport'
import type { VaultZipProgress } from '../shared/vaultZip'

// The user's language + region main read from the OS and passed as a launch
// argument (main/index.ts). A plain string; intl.ts validates it before use.
const LOCALE_ARG = '--system-locale='
const systemLocale = process.argv.find((a) => a.startsWith(LOCALE_ARG))?.slice(LOCALE_ARG.length)

// The single, typed bridge between renderer and main. With contextIsolation the
// renderer can only reach the filesystem through these calls — every path is
// validated against the vault root in the main process.
const api: VaultApi = {
  systemLocale,
  getVault: () => ipcRenderer.invoke(CH.getVault),
  pickVault: () => ipcRenderer.invoke(CH.pickVault),
  listTree: () => ipcRenderer.invoke(CH.listTree),
  readNote: (p, opened) => ipcRenderer.invoke(CH.readNote, p, opened),
  readAsset: (p) => ipcRenderer.invoke(CH.readAsset, p),
  mediaUrl: (p) => ipcRenderer.invoke(CH.mediaUrl, p),
  writeAsset: (dir, filename, data) => ipcRenderer.invoke(CH.writeAsset, dir, filename, data),
  pickAttachment: (dir) => ipcRenderer.invoke(CH.pickAttachment, dir),
  writeNote: (p, content) => ipcRenderer.invoke(CH.writeNote, p, content),
  listVersions: (p) => ipcRenderer.invoke(CH.listVersions, p),
  readVersion: (p, token) => ipcRenderer.invoke(CH.readVersion, p, token),
  keepVersionNow: (p) => ipcRenderer.invoke(CH.keepVersionNow, p),
  createNote: (dir, name) => ipcRenderer.invoke(CH.createNote, dir, name),
  createFolder: (dir, name) => ipcRenderer.invoke(CH.createFolder, dir, name),
  untitledNames: (count) => ipcRenderer.invoke(CH.untitledNames, count),
  renameEntry: (from, to) => ipcRenderer.invoke(CH.renameEntry, from, to),
  moveEntryInto: (from, toDir) => ipcRenderer.invoke(CH.moveEntryInto, from, toDir),
  scanLinks: (paths) => ipcRenderer.invoke(CH.scanLinks, paths),
  notesMentioning: (needles) => ipcRenderer.invoke(CH.notesMentioning, needles),
  getSettings: () => ipcRenderer.invoke(CH.getSettings),
  setSettings: (partial, base) => ipcRenderer.invoke(CH.setSettings, partial, base),
  settingsHeld: () => ipcRenderer.invoke(CH.settingsHeld),
  listPresets: () => ipcRenderer.invoke(CH.listPresets),
  syncPresets: (drafts) => ipcRenderer.invoke(CH.syncPresets, drafts),
  renamePreset: (from, to, origin) => ipcRenderer.invoke(CH.renamePreset, from, to, origin),
  deletePreset: (id) => ipcRenderer.invoke(CH.deletePreset, id),
  exportPresets: (ids) => ipcRenderer.invoke(CH.exportPresets, ids),
  importPresets: (text) => ipcRenderer.invoke(CH.importPresets, text),
  exportTransfer: () => ipcRenderer.invoke(CH.exportTransfer),
  importTransfer: (text) => ipcRenderer.invoke(CH.importTransfer, text),
  transferInventory: () => ipcRenderer.invoke(CH.transferInventory),
  saveVaultZip: () => ipcRenderer.invoke(CH.saveVaultZip),
  revealVaultZip: () => ipcRenderer.invoke(CH.revealVaultZip),
  onVaultZipProgress: (cb) => {
    const listener = (_e: unknown, p: VaultZipProgress): void => cb(p)
    ipcRenderer.on(CH.vaultZipProgress, listener)
    return () => {
      ipcRenderer.removeListener(CH.vaultZipProgress, listener)
    }
  },
  printNote: (req) => ipcRenderer.invoke(CH.printNote, req),
  printPreview: (req) => ipcRenderer.invoke(CH.printPreview, req),
  listInstalledFonts: () => ipcRenderer.invoke(CH.listInstalledFonts),
  downloadFont: (id) => ipcRenderer.invoke(CH.downloadFont, id),
  importCustomFont: () => ipcRenderer.invoke(CH.importCustomFont),
  removeFont: (id) => ipcRenderer.invoke(CH.removeFont, id),
  getWorkspace: () => ipcRenderer.invoke(CH.getWorkspace),
  updateEntry: (p, partial) => ipcRenderer.invoke(CH.updateEntry, p, partial),
  updateEntries: (paths, partial) => ipcRenderer.invoke(CH.updateEntries, paths, partial),
  reorderEntries: (paths, sorted) => ipcRenderer.invoke(CH.reorderEntries, paths, sorted === true),
  trashEntries: (paths, origins) => ipcRenderer.invoke(CH.trashEntries, paths, origins),
  restoreEntries: (ids) => ipcRenderer.invoke(CH.restoreEntries, ids),
  purgeEntries: (ids) => ipcRenderer.invoke(CH.purgeEntries, ids),
  restoreRecoveryEntries: (ids) => ipcRenderer.invoke(CH.restoreRecoveryEntries, ids),
  purgeRecoveryEntries: (ids) => ipcRenderer.invoke(CH.purgeRecoveryEntries, ids),
  deleteSpace: (folder) => ipcRenderer.invoke(CH.deleteSpace, folder),
  getUpdateState: () => ipcRenderer.invoke(CH.getUpdateState),
  checkForUpdate: () => ipcRenderer.invoke(CH.checkForUpdate),
  downloadUpdate: () => ipcRenderer.invoke(CH.downloadUpdate),
  installUpdate: () => ipcRenderer.send(CH.installUpdate),
  revealUpdate: () => ipcRenderer.invoke(CH.revealUpdate),
  setAutoUpdate: (on) => ipcRenderer.invoke(CH.setAutoUpdate, on),
  openReleases: () => ipcRenderer.send(CH.openReleases),
  sendBugReport: (fromEmail, message) => ipcRenderer.invoke(CH.sendBugReport, fromEmail, message),
  sendFeatureRequest: (fromEmail, message) =>
    ipcRenderer.invoke(CH.sendFeatureRequest, fromEmail, message),
  openExternal: (url) => ipcRenderer.invoke(CH.openExternal, url),
  lookUpLink: (url) => ipcRenderer.invoke(CH.lookUpLink, url),
  linkThumb: (url) => ipcRenderer.invoke(CH.linkThumb, url),
  openVaultFile: (path) => ipcRenderer.invoke(CH.openVaultFile, path),
  docAppName: (path) => ipcRenderer.invoke(CH.docAppName, path),
  editBeside: (path) => ipcRenderer.invoke(CH.editBeside, path),
  undoEditBeside: () => ipcRenderer.invoke(CH.undoEditBeside),
  readDocument: (path) => ipcRenderer.invoke(CH.readDocument, path),
  writeTextDoc: (path, content) => ipcRenderer.invoke(CH.writeTextDoc, path, content),
  microphoneAccess: () => ipcRenderer.invoke(CH.microphoneAccess),
  convertAudio: (filename, data) => ipcRenderer.invoke(CH.convertAudio, filename, data),
  pickAudioFiles: () => ipcRenderer.invoke(CH.pickAudioFiles),
  recordingBegin: (id, info) => ipcRenderer.invoke(CH.recordingBegin, id, info),
  recordingAppend: (id, data) => ipcRenderer.invoke(CH.recordingAppend, id, data),
  recordingEnd: (id) => ipcRenderer.invoke(CH.recordingEnd, id),
  recordingsLeft: () => ipcRenderer.invoke(CH.recordingsLeft),
  transcribeAvailable: () => ipcRenderer.invoke(CH.transcribeAvailable),
  transcribeBegin: (recording) => ipcRenderer.invoke(CH.transcribeBegin, recording),
  transcribeAppend: (job, samples) => ipcRenderer.invoke(CH.transcribeAppend, job, samples),
  transcribeRun: (job) => ipcRenderer.invoke(CH.transcribeRun, job),
  transcribeCancel: (job) => ipcRenderer.invoke(CH.transcribeCancel, job),
  transcribeWordTimes: (recording) => ipcRenderer.invoke(CH.transcribeWordTimes, recording),
  accurateStatus: () => ipcRenderer.invoke(CH.accurateStatus),
  accurateDownload: () => ipcRenderer.invoke(CH.accurateDownload),
  accurateCancel: () => ipcRenderer.invoke(CH.accurateCancel),
  accurateRemove: () => ipcRenderer.invoke(CH.accurateRemove),
  onAccurateProgress: (cb) => {
    const listener = (_e: unknown, p: { received: number; total: number }): void => cb(p)
    ipcRenderer.on(CH.accurateProgress, listener)
    return () => {
      ipcRenderer.removeListener(CH.accurateProgress, listener)
    }
  },
  onTranscribeProgress: (cb) => {
    const listener = (_e: unknown, p: TranscribeProgress): void => cb(p)
    ipcRenderer.on(CH.transcribeProgress, listener)
    return () => {
      ipcRenderer.removeListener(CH.transcribeProgress, listener)
    }
  },
  vaultEstablished: () => ipcRenderer.invoke(CH.vaultEstablished),
  getOnboarded: () => ipcRenderer.invoke(CH.getOnboarded),
  setOnboarded: (value) => ipcRenderer.invoke(CH.setOnboarded, value),
  getOnboardingStep: () => ipcRenderer.invoke(CH.getOnboardingStep),
  setOnboardingStep: (step) => ipcRenderer.invoke(CH.setOnboardingStep, step),
  revealInFolder: (p) => ipcRenderer.invoke(CH.revealInFolder, p),
  bootInfo: () => ipcRenderer.invoke(CH.bootInfo),
  resetOnboardingTestVault: () => ipcRenderer.invoke(CH.resetOnboardingTestVault),
  importFormats: () => ipcRenderer.invoke(CH.importFormats),
  importPickSource: (format, mode) => ipcRenderer.invoke(CH.importPickSource, format, mode),
  importPrepare: (format, paths) => ipcRenderer.invoke(CH.importPrepare, format, paths),
  importPreview: (format, paths) => ipcRenderer.invoke(CH.importPreview, format, paths),
  importRun: (format, paths, spaceName) =>
    ipcRenderer.invoke(CH.importRun, format, paths, spaceName),
  importCancel: () => ipcRenderer.invoke(CH.importCancel),
  onImportProgress: (cb) => {
    const listener = (_e: unknown, p: ImportProgress): void => cb(p)
    ipcRenderer.on(CH.importProgress, listener)
    return () => {
      ipcRenderer.removeListener(CH.importProgress, listener)
    }
  },
  onUpdateStatus: (cb) => {
    const listener = (_e: unknown, status: UpdateStatus): void => cb(status)
    ipcRenderer.on(CH.updateStatus, listener)
    return () => {
      ipcRenderer.removeListener(CH.updateStatus, listener)
    }
  },
  onVaultChanged: (cb) => {
    const listener = (_e: unknown, change: VaultChange): void => cb(change)
    ipcRenderer.on(CH.changed, listener)
    return () => {
      ipcRenderer.removeListener(CH.changed, listener)
    }
  },
  onMenuCommand: (cb) => {
    const listener = (_e: unknown, cmd: string): void => cb(cmd)
    ipcRenderer.on(CH.menuCommand, listener)
    return () => {
      ipcRenderer.removeListener(CH.menuCommand, listener)
    }
  },
  onBeforeQuit: (cb) => {
    const listener = (): void => cb()
    ipcRenderer.on(CH.beforeQuit, listener)
    return () => {
      ipcRenderer.removeListener(CH.beforeQuit, listener)
    }
  },
  notifyFlushed: () => ipcRenderer.send(CH.flushed)
}

contextBridge.exposeInMainWorld('api', api)

// Fetched synchronously (before the renderer's first paint) so index.html can set
// [data-theme]/[data-density] on <html> immediately — no flash of the wrong theme.
type PaintCache = { theme: string; density: string; textTone: string; buttonDefinition: boolean; corners: string }
let themeCache: PaintCache = {
  theme: 'dark',
  density: 'cozy',
  textTone: 'grey',
  buttonDefinition: false,
  corners: 'rounded'
}
try {
  const c = ipcRenderer.sendSync(CH.settingsCache) as PaintCache | undefined
  if (c && typeof c === 'object') themeCache = c
} catch {
  /* main handler not ready — dark default is already applied statically */
}
contextBridge.exposeInMainWorld('mdnotesTheme', themeCache)
