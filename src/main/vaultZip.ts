// Settings → Data → Save a copy: the whole notes folder as one .zip, saved where
// the person chooses — the "easy way out" half of docs/plans/seamless-importing.md.
//
// What goes in: every file and folder in the vault, as it is, under one top
// folder named after the vault (so unzipping gives back one folder that the app
// can open as its source folder). That includes the hidden `.mdnotes/` folder —
// it holds the spaces, their looks and a voice note's words (`transcripts/`),
// none of which can be rebuilt from the notes — except three things that are not
// "your notes as they are": the bin, Recovery (both are things thrown away) and
// earlier versions (copies, and often the biggest thing in the folder).
//
// What stays out, as the sidebar's own walk does: links (a link can point
// anywhere on the computer, and following one would copy files from outside the
// vault), the computer's own litter (.DS_Store, Thumbs.db…) and the app's
// half-written temp files.
//
// Nothing here writes into the vault. The .zip is written beside where it is
// going under a temp name and renamed into place at the end, so a failure or a
// quit never leaves a cut-off .zip under the real name.
//
// JSZip writes no ZIP64, so one .zip holds at most 4 GB and 65,535 entries —
// checked BEFORE anything is written, and said plainly.

import { createWriteStream, promises as fs } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { Readable } from 'node:stream'
import { kindForExt } from '../shared/attachments'
import { RECOVERY_DIR, TRASH_DIR } from '../shared/workspace'
import { VERSIONS_DIR } from '../shared/noteVersions'
import type { VaultZipCounts, VaultZipProgress, VaultZipResult } from '../shared/vaultZip'

/** Under 4 GiB with room for the zip's own headers. */
export const ZIP_MAX_BYTES = 4_000_000_000
/** One under the old zip format's 65,535 entries, for the top folder. */
export const ZIP_MAX_ENTRIES = 65_000

// `.mdnotes/sync` (each computer's own copy of the settings and the Bin list — main/syncFiles.ts) is
// left out too: it would bring the Bin's rows back without their files. The copy's settings.json and
// workspace.json carry everything, and are read in as the starting point when it is opened.
const LEFT_OUT_DIRS = [TRASH_DIR, RECOVERY_DIR, VERSIONS_DIR, '.mdnotes/sync'].map((d) => d.toLowerCase())
/** The organising file, copied without the Bin's and Recovery's lists (workspaceForCopy). */
const WORKSPACE_REL = '.mdnotes/workspace.json'

/** The computer's own files, never the person's. */
function isLitter(name: string): boolean {
  const n = name.toLowerCase()
  if (n === '.ds_store' || n === 'thumbs.db' || n === 'desktop.ini' || name === 'Icon\r') return true
  if (name.startsWith('._')) return true // macOS's shadow copies on non-Mac disks
  if (name.startsWith('~$')) return true // Word/Excel's "this file is open" marker
  // atomicWrite / writeNote's half-written copy: `.<name>.<12 hex>.tmp`
  return /^\..+\.[0-9a-f]{12}\.tmp$/i.test(name)
}

export interface ZipEntry {
  /** vault-relative, '/'-separated */
  rel: string
  abs: string
  dir: boolean
  size: number
  mtime: Date
}

export interface VaultWalk {
  entries: ZipEntry[]
  bytes: number
  counts: VaultZipCounts
}

/** Every file and folder that goes in, with the counts the page shows. */
export async function walkVault(root: string): Promise<VaultWalk> {
  const entries: ZipEntry[] = []
  const counts: VaultZipCounts = { notes: 0, pictures: 0, voiceNotes: 0, videos: 0, otherFiles: 0, folders: 0 }
  let bytes = 0

  async function walk(absDir: string, relDir: string): Promise<void> {
    // A folder that can't be read fails the whole copy rather than going
    // quietly missing from it: a "copy of everything" that isn't is worse than
    // a message.
    const list = await fs.readdir(absDir, { withFileTypes: true })
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const d of list) {
      if (isLitter(d.name)) continue
      const rel = relDir ? `${relDir}/${d.name}` : d.name
      const abs = path.join(absDir, d.name)
      const inApp = rel.split('/')[0].toLowerCase() === '.mdnotes'
      if (d.isDirectory()) {
        if (LEFT_OUT_DIRS.includes(rel.toLowerCase())) continue
        const st = await fs.stat(abs)
        entries.push({ rel, abs, dir: true, size: 0, mtime: st.mtime })
        if (!inApp) counts.folders++
        await walk(abs, rel)
      } else if (d.isFile()) {
        const st = await fs.stat(abs)
        entries.push({ rel, abs, dir: false, size: st.size, mtime: st.mtime })
        bytes += st.size
        if (inApp) continue
        const ext = path.extname(d.name).slice(1).toLowerCase()
        const kind = kindForExt(ext)
        if (ext === 'md') counts.notes++
        else if (kind === 'image') counts.pictures++
        else if (kind === 'audio') counts.voiceNotes++
        else if (kind === 'video') counts.videos++
        else counts.otherFiles++
      }
      // anything else (a link, a socket) is left out — see the header
    }
  }

  await walk(root, '')
  return { entries, bytes, counts }
}

/** Already squeezed: zipping these again costs time and saves nothing. */
const STORED = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'mp4', 'webm', 'mov', 'm4v', 'ogv',
  'm4a', 'mp3', 'aac', 'ogg', 'oga', 'opus', 'flac', 'weba', 'wma', 'amr', 'awb', '3gp', '3ga', 'qta', 'm4b', 'mka', 'caf',
  'zip', 'gz', '7z', 'rar', 'docx', 'xlsx', 'pptx', 'pdf', 'heic', 'woff', 'woff2'
])

/** A file read only when the zip reaches it — opening every file up front runs
 *  out of file handles in a big vault. */
function lazyFile(abs: string): Readable {
  return Readable.from(
    (async function* () {
      const fh = await fs.open(abs, 'r')
      try {
        const buf = Buffer.allocUnsafe(1024 * 1024)
        for (;;) {
          const { bytesRead } = await fh.read(buf, 0, buf.length, null)
          if (bytesRead === 0) break
          yield Buffer.from(buf.subarray(0, bytesRead))
        }
      } finally {
        await fh.close()
      }
    })(),
    { objectMode: false }
  )
}

/** The copy's workspace.json: everything kept (order, pins, where archived notes came from)
 *  except the Bin's and Recovery's lists — their files are left out of the zip (LEFT_OUT_DIRS),
 *  so the unzipped copy showed "Bin · 1 item" that Put back could never restore (bug scan
 *  2026-12-07, item 10). A file that won't read as JSON goes in as it is. */
export function workspaceForCopy(raw: Buffer): Buffer {
  try {
    const text = raw.toString('utf8').replace(/^\uFEFF/, '')
    const ws = JSON.parse(text) as unknown
    if (!ws || typeof ws !== 'object' || Array.isArray(ws)) return raw
    return Buffer.from(JSON.stringify({ ...(ws as Record<string, unknown>), trash: [], recovery: [] }, null, 2), 'utf8')
  } catch {
    return raw
  }
}

/** Is `target` (a path about to be written) inside the vault? Both sides are
 *  resolved through links first, and compared by segment (CLAUDE.md, rule 7). */
export async function isInsideVault(root: string, target: string): Promise<boolean> {
  const realRoot = await fs.realpath(root).catch(() => root)
  const realDir = await fs.realpath(path.dirname(target)).catch(() => path.dirname(target))
  const fold = (s: string): string =>
    process.platform === 'win32' || process.platform === 'darwin' ? s.normalize('NFC').toLowerCase() : s
  const rel = path.relative(fold(realRoot), fold(realDir))
  if (rel === '') return true
  if (path.isAbsolute(rel)) return false
  return rel.split(path.sep)[0] !== '..'
}

/** Write the walk to `target`. Throws on failure, having removed its temp file. */
export async function writeVaultZip(
  root: string,
  walked: VaultWalk,
  target: string,
  onProgress?: (p: VaultZipProgress) => void
): Promise<number> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const top = path.basename(root) || 'Notes'
  for (const e of walked.entries) {
    const name = `${top}/${e.rel}`
    if (e.dir) {
      zip.file(name, null, { dir: true, date: e.mtime })
    } else if (e.rel.toLowerCase() === WORKSPACE_REL) {
      zip.file(name, workspaceForCopy(await fs.readFile(e.abs)), { binary: true, date: e.mtime })
    } else {
      const ext = path.extname(e.rel).slice(1).toLowerCase()
      zip.file(name, lazyFile(e.abs), {
        binary: true,
        date: e.mtime,
        compression: STORED.has(ext) ? 'STORE' : 'DEFLATE',
        compressionOptions: { level: 6 }
      })
    }
  }

  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${randomBytes(6).toString('hex')}.tmp`)
  let last = -1
  try {
    await new Promise<void>((resolve, reject) => {
      const ws = createWriteStream(tmp)
      ws.on('error', reject)
      ws.on('finish', () => resolve())
      zip
        .generateNodeStream({ type: 'nodebuffer', streamFiles: true }, (meta) => {
          const pct = Math.floor(meta.percent)
          if (pct !== last) {
            last = pct
            onProgress?.({ percent: pct })
          }
        })
        .on('error', (err: Error) => {
          ws.destroy()
          reject(err)
        })
        .pipe(ws)
    })
    const { size } = await fs.stat(tmp)
    await fs.rename(tmp, target)
    return size
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw e
  }
}

/** The plain sentence for a failure — the file it was reading, if there was one. */
export function failureReason(e: unknown, root: string): string {
  const err = e as NodeJS.ErrnoException
  const where = typeof err?.path === 'string' ? path.relative(root, err.path) : ''
  const named = where && !where.startsWith('..') && !path.isAbsolute(where) ? ` (${where.split(path.sep).join('/')})` : ''
  switch (err?.code) {
    case 'ENOSPC':
      return 'There isn’t enough room on that disk.'
    case 'EACCES':
    case 'EPERM':
      return named ? `A file couldn’t be read${named}.` : 'That place can’t be saved to — try another folder.'
    case 'ENOENT':
      return `A file moved or was deleted while the copy was being made${named}. Try again.`
    default:
      return err?.message || String(e)
  }
}

/** The whole job, minus the dialog: walk, check the limits, write. */
export async function saveVaultZip(
  root: string,
  target: string,
  onProgress?: (p: VaultZipProgress) => void,
  limits = { bytes: ZIP_MAX_BYTES, entries: ZIP_MAX_ENTRIES }
): Promise<VaultZipResult> {
  if (await isInsideVault(root, target)) return { ok: 'inside' }
  let walked: VaultWalk
  try {
    walked = await walkVault(root)
  } catch (e) {
    return { ok: 'failed', reason: failureReason(e, root) }
  }
  if (walked.bytes > limits.bytes || walked.entries.length > limits.entries) {
    const files = walked.entries.filter((e) => !e.dir).length
    return { ok: 'too-big', bytes: walked.bytes, files }
  }
  try {
    const bytes = await writeVaultZip(root, walked, target, onProgress)
    return { ok: 'saved', path: target, bytes, counts: walked.counts }
  } catch (e) {
    return { ok: 'failed', reason: failureReason(e, root) }
  }
}
