import { promises as fs, realpathSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash, randomBytes } from 'node:crypto'
import type { TreeNode } from '../shared/types'
import { PREVIEW_BYTES, PREVIEW_CHARS, toPreviewLine } from '../shared/plainText'
import { indexLinks, stripMd, type LinkRow } from '../shared/links'
import { sanitizeFilename } from '../shared/filenames'
import { indexEmbeds, isDocFilename } from '../shared/attachments'
import { isListedDoc, isOfficeLockFile } from '../shared/docs'
import { isRecordingName } from './voice'
import { voiceFileName } from '../shared/voiceNote'
import { indexBlocks, indexHeadings } from '../shared/blocks'
import { heldPath, RECOVERY_DIR, TRASH_DIR } from '../shared/workspace'
import { UNTITLED_TAKE_MAX, untitledName, untitledNumber, voiceUntitledNumbers } from '../shared/untitled'
import type { NoteVersion } from '../shared/noteVersions'
import * as versions from './noteVersions'

// ---------------------------------------------------------------------------
// Vault state. This module is the ONLY place in the app that touches `fs`.
// ---------------------------------------------------------------------------
let vaultRoot: string | null = null

export function setVaultRoot(root: string): void {
  const abs = path.resolve(root)
  // Store the root with its own symlinks already resolved, because the boundary
  // check below compares against it in real-path space. Both sides have to be
  // resolved or neither: on macOS the root itself is routinely behind a link
  // (/tmp is really /private/tmp, and that is where the onboarding test vault
  // lives), so resolving only the incoming path would reject every path in a
  // perfectly ordinary vault.
  try {
    vaultRoot = realpathSync(abs)
  } catch {
    // Not there yet — a folder picked in the dialog and created on the way in.
    // The lexical path is still a correct boundary; `realInVault` re-resolves
    // per call once the folder exists.
    vaultRoot = abs
  }
}
export function getVaultRoot(): string | null {
  return vaultRoot
}

function requireVault(): string {
  if (!vaultRoot) throw new Error('No vault is open')
  return vaultRoot
}

// macOS (APFS) and Windows (NTFS) are case-insensitive but case-preserving, so
// name comparisons must fold case on both. Linux is case-sensitive.
const caseInsensitiveFs = process.platform === 'win32' || process.platform === 'darwin'
// A Mac disk also treats the two ways of writing an accent (é as one character,
// or e + a combining accent — Finder, zips and iCloud often write the second) as
// the SAME name, so on macOS those are folded together too. Without it a rename,
// archive or restore onto a "Café" written the other way replaced that note's
// text without a word (bug scan 2026-10-27). Windows keeps the two apart.
const foldCase = (s: string): string =>
  caseInsensitiveFs ? (process.platform === 'darwin' ? s.normalize('NFC') : s).toLowerCase() : s
/** Canonical comparison key for an absolute path. */
const key = (abs: string): string => foldCase(path.normalize(abs))

// ---------------------------------------------------------------------------
// The security boundary. Every incoming path is vault-relative; resolve it and
// refuse anything that escapes the vault root (../ traversal, absolute paths,
// Windows drive hops). THIS CHECK LIVES ONLY HERE, IN MAIN.
// ---------------------------------------------------------------------------
/** Does `rel` — the output of `path.relative(root, abs)` — leave the vault?
 *
 *  The first SEGMENT is compared against `..`, not the string's prefix. A prefix
 *  test also matches a file legitimately named `..todo.md`, which resolves to a
 *  perfectly ordinary path inside the vault: `path.relative` returns it as
 *  `..todo.md`, `startsWith('..')` says true, and the note becomes unopenable
 *  with a message claiming it escapes. It fails closed, so it was never a hole
 *  — but a note synced in from another tool, or made in Finder, could not be
 *  read at all. */
function escapesVault(rel: string): boolean {
  if (rel === '') return false // the root itself; individual callers decide
  if (path.isAbsolute(rel)) return true // a different drive, or a UNC path
  return rel.split(path.sep)[0] === '..'
}

function assertInVault(abs: string): void {
  if (escapesVault(path.relative(requireVault(), abs))) {
    throw new Error(`Path escapes the vault: ${abs}`)
  }
}
function resolveInVault(relPath: string): string {
  const abs = path.resolve(requireVault(), relPath)
  assertInVault(abs)
  return abs
}

/** Is `abs` the vault root itself? The boundary lets the root through by design
 *  — `listTree` and `scanLinks` need it — so every operation that WRITES or
 *  DELETES has to exclude it separately. This is that check, in one place,
 *  because having it spelled out per call site is how `purgeRecoveryItem` came
 *  to be the one destructive function without it. */
function isVaultRoot(abs: string): boolean {
  return path.relative(requireVault(), abs) === ''
}

/** The in-vault config folder is written by `settings.ts`, `workspace.ts` and
 *  the bin — each through its own validated shape. `writeNote` is a general
 *  "put this text at this path" primitive the renderer drives, so pointing it
 *  at `.mdnotes/` lets note-shaped input rewrite the organisation sidecar and
 *  the recovery records. That is not hypothetical plumbing: a recovery record
 *  is what aims the app's only hard delete (`purgeRecoveryItem`). `.mdnotes/`
 *  is also skipped by `ignored()` and by the watcher, so such a write shows up
 *  nowhere in the tree and raises no change event. */
function assertNotConfig(abs: string): void {
  const first = path.relative(requireVault(), abs).split(path.sep)[0]
  if (foldCase(first) === '.mdnotes') {
    throw new Error('That folder belongs to the app — notes cannot be written into it.')
  }
}

/** Resolve symlinks, then check the boundary.
 *
 *  `assertInVault` is lexical, and a lexical check cannot see a link: one at
 *  `<vault>/Attachments/id_rsa` pointing at `~/.ssh/id_rsa` reads as an ordinary
 *  in-vault path, and both reads and writes follow it straight out of the vault.
 *  Nothing in the app creates such a link, and the tree walks skip them
 *  (`isFile()`/`isDirectory()` are both false for a symlink) — but naming one is
 *  enough, and a note that merely says `![](Attachments/id_rsa)` does.
 *
 *  A path being CREATED does not exist yet and `realpath` would throw on it, so
 *  walk up to the deepest ancestor that DOES exist, resolve that, and re-attach
 *  the tail. That is sufficient: a path component that isn't there yet cannot
 *  itself be a link, and every directory it will be created under has been
 *  resolved and checked. */
async function realInVault(abs: string): Promise<string> {
  const tail: string[] = []
  let head = abs
  for (;;) {
    try {
      const real = await fs.realpath(head)
      const out = tail.length ? path.join(real, ...tail) : real
      assertInVault(out)
      return out
    } catch (e) {
      const err = e as NodeJS.ErrnoException
      // Anything other than "not there" is a real error — a permission problem
      // must surface, not be retried against the parent until it looks like an
      // escape. `assertInVault`'s own throw carries no `code`, so it lands here
      // and is re-thrown unchanged, which is what we want.
      if (err.code !== 'ENOENT') throw e
      const parent = path.dirname(head)
      if (parent === head) throw new Error(`Path escapes the vault: ${abs}`)
      tail.unshift(path.basename(head))
      head = parent
    }
  }
}

/** The whole boundary in one call: lexical check first (cheap, and it catches
 *  the `../` that never needs a stat), then symlink resolution. Every fs
 *  operation on a renderer-supplied path goes through this. */
async function resolveReal(relPath: string): Promise<string> {
  return realInVault(resolveInVault(relPath))
}

/** vault-relative, POSIX-style path for an absolute path inside the vault. */
function toRel(abs: string): string {
  return path.relative(requireVault(), abs).split(path.sep).join('/')
}

// Windows caps a full path at 260 chars unless long-path support is on. Check on
// every platform so a Mac user is warned before making a vault that breaks on Win.
function assertPathLength(abs: string): void {
  // 259, not the 260 the limit is usually quoted as: this is the full path
  // INCLUDING the file itself, and 260 is where Windows starts refusing it.
  // The message doesn't say "Windows" (docs/voice.md — plain, no jargon; a
  // Mac user reading a Windows-specific number mid-sentence is not calm
  // copy) even though the limit only bites there — every renamed vault has
  // to survive being opened on either OS (CLAUDE.md rule 7), so the rule is
  // enforced everywhere rather than only on the platform that needs it.
  if (abs.length > 259) {
    throw new Error('That name is too long — try something shorter, or a shallower folder.')
  }
}

/** Is a name already used in `dirAbs`, compared case-insensitively? `exceptAbs`
 *  (the entry being renamed) is not counted against itself. */
async function nameTaken(dirAbs: string, name: string, exceptAbs?: string): Promise<boolean> {
  let entries: string[]
  try {
    entries = await fs.readdir(dirAbs)
  } catch {
    return false
  }
  const target = foldCase(name)
  const except = exceptAbs ? key(exceptAbs) : null
  for (const e of entries) {
    if (foldCase(e) !== target) continue
    if (except && key(path.join(dirAbs, e)) === except) continue
    return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Line endings. CodeMirror normalises to LF internally, so to avoid silently
// rewriting every CRLF file a Windows user opens, we detect the dominant ending
// on read, remember it per file, and restore it on write.
// ---------------------------------------------------------------------------
const CR = String.fromCharCode(13)
const LF = String.fromCharCode(10)
const CRLF = CR + LF
const crlfByPath = new Map<string, boolean>()
/** A note saved with a byte-order mark at its start (Notepad does this). The editor is handed the text
 *  without it — with it, a heading on the first line read as plain text — and a save puts it back, so
 *  the file's bytes stay as they were (bug scan 2026-12-11, item 19). Remembered per file, like the
 *  line endings, and read off the file when not known (a note inside a renamed folder). */
const bomByPath = new Map<string, boolean>()
const BOM = String.fromCharCode(0xfeff)
async function resolveBom(abs: string): Promise<boolean> {
  const k = key(abs)
  if (bomByPath.has(k)) return bomByPath.get(k) as boolean
  try {
    return (await fs.readFile(abs, 'utf8')).startsWith(BOM)
  } catch {
    return false
  }
}

function isCrlfDominant(content: string): boolean {
  let crlf = 0
  let loneLf = 0
  for (let i = 0; i < content.length; i++) {
    if (content[i] !== LF) continue
    if (content[i - 1] === CR) crlf++
    else loneLf++
  }
  return crlf > loneLf
}
function applyEol(content: string, useCrlf: boolean): string {
  const lf = content.split(CRLF).join(LF) // normalise to LF first
  return useCrlf ? lf.split(LF).join(CRLF) : lf
}
/** applyEol for a CSV: only the breaks BETWEEN rows take the file's line ending; a break inside
 *  a quoted cell is written as it came. Excel writes rows with \r\n and a two-line address with a
 *  bare \n inside its quotes; turning that \n into \r\n handed Excel a cell with a hidden extra
 *  character after any edit (Windows pass 2026-12-09, bug scan 2026-12-07 item 29). csvText
 *  (shared/docs.ts) only ever opens a quote at a cell's start and doubles one inside, so a plain
 *  toggle on every `"` tracks whether we are inside a cell. */
export function applyCsvEol(content: string, useCrlf: boolean): string {
  const eol = useCrlf ? CRLF : LF
  let out = ''
  let quoted = false
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    if (ch === '"') quoted = !quoted
    if (!quoted && ch === CR && content[i + 1] === LF) continue // its \n below writes the ending
    out += !quoted && ch === LF ? eol : ch
  }
  return out
}
/** A CSV's own ending, counted only where rows end — outside quotes. Excel writes CRLF between rows and
 *  a bare LF inside a cell, so a sheet of addresses counted as mostly LF and one edit turned every row
 *  ending into LF (bug scan 2026-12-11, item 19). */
export function isCsvCrlf(content: string): boolean {
  let crlf = 0
  let loneLf = 0
  let quoted = false
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    if (ch === '"') quoted = !quoted
    if (quoted || ch !== LF) continue
    if (content[i - 1] === CR) crlf++
    else loneLf++
  }
  return crlf > loneLf
}
async function resolveEol(abs: string): Promise<boolean> {
  const k = key(abs)
  if (crlfByPath.has(k)) return crlfByPath.get(k) as boolean
  try {
    return isCrlfDominant(await fs.readFile(abs, 'utf8'))
  } catch {
    return os.EOL === CRLF
  }
}

// ---------------------------------------------------------------------------
// Renames, retried. On Windows a file can be briefly locked by something else
// holding a handle — OneDrive syncing it, an antivirus scanner, a search
// indexer — and `rename` then fails with EPERM/EACCES/EBUSY. It is transient:
// the lock is released in tens of milliseconds. Without this, an autosave onto
// a synced vault (a very normal setup) fails and the user's edit is lost, which
// is the worst bug this app could have. Retry with a short backoff, then give up
// and surface the real error.
//
// A DIRECTORY rename gets a much longer budget than a file. OneDrive, Google
// Drive and iCloud on Windows all implement folders as Cloud Files API reparse
// points, and renaming one can mean the sync client's filter driver holds the
// whole subtree — not one file — while it settles, which routinely outlasts
// the sub-second budget tuned for a single autosave. This is not a permissions
// problem the app can request its way out of; it's contention with the sync
// client, and it clears on its own if given enough time.
// ---------------------------------------------------------------------------
const TRANSIENT = new Set(['EPERM', 'EACCES', 'EBUSY'])
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------------------
// The app's OWN folder watcher is the most common thing holding a folder. On
// Windows a directory can't be renamed or moved while a handle is open on anything
// beneath it, and the watcher keeps one open on every folder in the vault — so
// renaming a folder that contains a folder was refused every time (EPERM), and
// the retry loop below could never win because the holder was this app. Found
// 2026-10-09, identical in v1.4.1. The watcher registers a function here that
// lets go of the vault for as long as the rename takes; it is only asked when a
// FOLDER's first attempt has already failed, so ordinary renames never pay for it.
// ---------------------------------------------------------------------------
type WatcherRelease = () => Promise<() => void>
let releaseWatcher: WatcherRelease | null = null
export function setWatcherRelease(fn: WatcherRelease | null): void {
  releaseWatcher = fn
}

export async function renameWithRetry(from: string, to: string, attempts = 6): Promise<void> {
  let resume: (() => void) | null = null
  try {
    for (let i = 0; ; i++) {
      try {
        await fs.rename(from, to)
        return
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code ?? ''
        if (!TRANSIENT.has(code)) throw e
        // First refusal on a folder: it may be our own watcher. Let go, try at once.
        if (i === 0 && !resume && releaseWatcher) {
          const isDir = await fs.stat(from).then((s) => s.isDirectory(), () => false)
          if (isDir) {
            resume = await releaseWatcher()
            continue
          }
        }
        if (i >= attempts - 1) {
          // Windows refuses to replace a read-only file with the same error a lock
          // gives, and "wait a moment" would never help that one.
          const readOnly = await fs.stat(to).then((s) => (s.mode & 0o200) === 0, () => false)
          throw new Error(
            readOnly
              ? 'This file is set to read-only. Turn that off in its Properties, then try again.'
              : 'Something else has it open (OneDrive or another sync app, an antivirus scan, or another program). Wait a moment, or close it, and try again.'
          )
        }
        await sleep(Math.min(1000, 30 * 2 ** i)) // 30, 60, 120, 240, 480, 960ms, then capped at 1s
      }
    }
  } finally {
    resume?.()
  }
}
// A whole-folder rename (a space) waits far longer than a single file before
// giving up — see the comment above. ~11s worst case, which only happens when
// the sync client genuinely hasn't let go; a normal transient lock clears in
// the first second or two, same as a file.
const DIR_RENAME_ATTEMPTS = 16

// ---------------------------------------------------------------------------
// Echo guard: paths the app itself just wrote, so the watcher can ignore its
// own writes and not loop. ~1.5s TTL.
// ---------------------------------------------------------------------------
// A second write to the same file restarts its clock: with one timer per write, the
// first write's timer cleared the mark ~1.5s in, while the second write's echo —
// slower to arrive on Windows — was still on its way, and reached the editor.
const recentWrites = new Map<string, NodeJS.Timeout>()
// What a note's own saves put in it during that window, so another program's save
// landing inside it isn't taken for ours and missed (Windows pass, 2026-11-22).
const recentNoteText = new Map<string, Set<string>>()
const fingerprint = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')
function markWrite(abs: string, noteText?: string): void {
  const k = key(abs)
  const earlier = recentWrites.get(k)
  if (earlier) clearTimeout(earlier)
  if (noteText === undefined) recentNoteText.delete(k)
  else recentNoteText.set(k, (recentNoteText.get(k) ?? new Set<string>()).add(fingerprint(noteText)))
  recentWrites.set(
    k,
    setTimeout(() => {
      recentWrites.delete(k)
      recentNoteText.delete(k)
    }, 1500).unref()
  )
}
export function wasRecentlyWritten(abs: string): boolean {
  return recentWrites.has(key(abs))
}
/** Inside the echo window: does this note now hold something none of our saves wrote? */
export async function changedByAnotherProgram(abs: string): Promise<boolean> {
  const ours = recentNoteText.get(key(abs))
  if (!ours) return false
  try {
    return !ours.has(fingerprint(await fs.readFile(abs)))
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Tree
// ---------------------------------------------------------------------------
function ignored(name: string): boolean {
  // dotfiles + dot-folders (covers .mdnotes/, and so the bin) and node_modules
  return name.startsWith('.') || name === 'node_modules'
}
function compareNodes(a: TreeNode, b: TreeNode): number {
  // Folders first; notes and documents together, by name.
  const da = a.type === 'dir' ? 0 : 1
  const db = b.type === 'dir' ? 0 : 1
  if (da !== db) return da - db
  return a.name.localeCompare(b.name)
}

// The second line of a sidebar row. Only the head of the file is read — a tree
// walk touches every note, so reading them whole would make a large vault crawl.
// How much, and how long the line is, are in shared/plainText.ts: the window works
// the same line out for a note it has just saved (`notePreview`).

/** Strip the markdown that would read as noise in a one-line preview, then
 *  collapse whitespace.
 *
 *  This used to carry its own copy of the strip list (ported from legacy's
 *  `preview()`, legacy/src/App.jsx:66). It now shares one with the renderer's
 *  word count — two answers to "what counts as text" is how the count came to
 *  disagree with the page (shared/plainText.ts). */
const toPreview = (raw: string): string => toPreviewLine(raw, PREVIEW_CHARS)

/** Read just the head of a note for its preview. Never throws — an unreadable
 *  file must not fail the whole tree, it just gets no second line. */
async function readPreview(abs: string): Promise<string | undefined> {
  let fh: Awaited<ReturnType<typeof fs.open>> | null = null
  try {
    fh = await fs.open(abs, 'r')
    const buf = Buffer.alloc(PREVIEW_BYTES)
    const { bytesRead } = await fh.read(buf, 0, PREVIEW_BYTES, 0)
    const text = toPreview(buf.subarray(0, bytesRead).toString('utf8'))
    return text || undefined
  } catch {
    return undefined
  } finally {
    await fh?.close().catch(() => {})
  }
}

async function readDir(absDir: string): Promise<TreeNode[]> {
  const entries = await fs.readdir(absDir, { withFileTypes: true })
  const nodes: TreeNode[] = []
  for (const e of entries) {
    if (ignored(e.name)) continue
    const abs = path.join(absDir, e.name)
    if (e.isDirectory()) {
      // A folder that can't be read (no permission, or something else has hold of
      // it) must not fail the whole walk: one such folder anywhere in the vault left
      // the app on "Loading…" for good (app check 2026-11-09). It stays in the tree,
      // shown empty — leaving a SPACE's folder out would have the spaces sync drop
      // that space and its look (shared/settings.ts `reconcileSpaces`). One that has
      // just gone (deleted between the two reads) is left out. The vault's own folder
      // is not covered: `listTree` still fails when THAT can't be read, and the window
      // falls back to the folder picker (App.tsx, the boot).
      // Marked `unreadable` so the sidebar can say why it looks empty (TreeView,
      // Sidebar) rather than pass it off as a folder with nothing in it.
      try {
        nodes.push({ name: e.name, path: toRel(abs), type: 'dir', children: await readDir(abs) })
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code
        if (code === 'ENOENT' || code === 'ENOTDIR') continue
        nodes.push({ name: e.name, path: toRel(abs), type: 'dir', children: [], unreadable: true })
      }
    } else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
      // One stat per note, for "made / last edited". The walk already opens and
      // reads the head of every file for its preview, so this is the cheaper
      // half of what this loop was already doing.
      // `birthtime` is not recorded by every filesystem — where it isn't, it
      // comes back as 0 or as the mtime; either way it is left off rather than
      // shown as 1970 (`|| undefined` below).
      const st = await fs.stat(abs).catch(() => null)
      nodes.push({
        name: e.name,
        path: toRel(abs),
        type: 'file',
        preview: await readPreview(abs),
        createdAt: st ? st.birthtimeMs || undefined : undefined,
        updatedAt: st ? st.mtimeMs || undefined : undefined
      })
    } else if (e.isFile() && isListedDoc(e.name) && !isOfficeLockFile(e.name)) {
      // A document beside the notes (shared/docs.ts): listed so it can be opened,
      // never read — one stat, no preview.
      const st = await fs.stat(abs).catch(() => null)
      nodes.push({
        name: e.name,
        path: toRel(abs),
        type: 'doc',
        createdAt: st ? st.birthtimeMs || undefined : undefined,
        updatedAt: st ? st.mtimeMs || undefined : undefined,
        size: st ? st.size : undefined
      })
    }
  }
  nodes.sort(compareNodes)
  return nodes
}
export async function listTree(): Promise<TreeNode[]> {
  return readDir(requireVault())
}

// ---------------------------------------------------------------------------
// The wiki-link scan
// ---------------------------------------------------------------------------
// The renderer needs to know which notes link to which, and it can't read files
// (rule 6). So main reads them and hands back only the LINKS — never the
// documents. A vault of a thousand notes is a thousand small arrays over the
// bridge, not a thousand documents.
//
// Main parses but deliberately does NOT resolve: which note `[[Waves]]` means
// depends on where the *linking* note sits, which space it's in and what the
// sidebar is showing — none of which are main's business. `shared/links.ts` is
// the parser both sides use, so the two can't disagree about what a link is.
//
// Nothing is written to disk. There is no index file, no cache, no database
// (rules 1 and 2): the vault's own text is the index, and this is just a read.

/** Every `.md` under `absDir`, depth first, honouring the same `ignored()` rule
 *  the tree walk uses so `.mdnotes/` and the bin never appear. */
async function listMarkdown(absDir: string, out: string[]): Promise<void> {
  const entries = await fs.readdir(absDir, { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    if (ignored(e.name)) continue
    const abs = path.join(absDir, e.name)
    if (e.isDirectory()) await listMarkdown(abs, out)
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(abs)
  }
}

/**
 * The outgoing links of every note in the vault, or of just `paths` when given.
 *
 * `paths` is the whole freshness story: the watcher reports what changed, and
 * only those notes are re-read. A note the user is *typing* in isn't re-read at
 * all — the renderer already holds that text and parses it in process.
 *
 * An unreadable file is skipped rather than failing the scan: one bad file in a
 * synced vault must not cost the user every backlink they have.
 */
export async function scanLinks(paths?: string[]): Promise<LinkRow[]> {
  const root = requireVault()
  let files: string[]
  if (paths) {
    // resolveReal, not the lexical check alone: a note that is a shortcut to a file outside the vault must not
    // be read and its headings and links handed to the window (security test, 2026-11-27). One that fails is left out.
    files = []
    for (const p of paths) {
      if (typeof p !== 'string' || !p.toLowerCase().endsWith('.md')) continue
      // Checked through the links, but kept under the name it was asked by, so each row's path is unchanged.
      if (await resolveReal(p).then(() => true, () => false)) files.push(resolveInVault(p))
    }
  } else {
    files = []
    await listMarkdown(root, files)
  }
  const rows: LinkRow[] = []
  for (const abs of files) {
    const text = await fs.readFile(abs, 'utf8').catch(() => null)
    if (text === null) continue // deleted between the watcher event and here, or unreadable
    rows.push({ path: toRel(abs), links: indexLinks(text), embeds: indexEmbeds(text), blocks: indexBlocks(text), headings: indexHeadings(text) })
  }
  return rows
}

// ---------------------------------------------------------------------------
// File operations
// ---------------------------------------------------------------------------
/** `opened`: the window is opening the note to show it (Earlier versions remembers what it says). */
export async function readNote(relPath: string, opened = false): Promise<string> {
  const abs = await resolveReal(relPath)
  const raw = await fs.readFile(abs, 'utf8')
  crlfByPath.set(key(abs), isCrlfDominant(raw))
  bomByPath.set(key(abs), raw.startsWith(BOM))
  const content = raw.startsWith(BOM) ? raw.slice(1) : raw
  if (opened) {
    try {
      versions.noteOpened(versionsCtx(), toRel(abs), raw)
    } catch (e) {
      console.error('could not note an opened note for earlier versions', e) // a safety net, never a failed read
    }
  }
  return content
}

/** Atomic write: temp file in the same directory, fsync, then rename over the
 *  target. A crash mid-write can never truncate the real note. The stored line
 *  ending is restored. The temp name is a dotfile, so the watcher and tree never
 *  see it. */
export async function writeNote(relPath: string, content: string): Promise<void> {
  const abs = await resolveReal(relPath)
  if (isVaultRoot(abs)) throw new Error('Cannot write the vault root')
  assertNotConfig(abs)
  // The only creating write that was missing this. A deep imported tree can
  // otherwise produce a note that writes on macOS and cannot be opened on
  // Windows, which is the exact case the check exists to prevent (rule 7).
  assertPathLength(abs)
  let data = applyEol(content, await resolveEol(abs))
  if (!data.startsWith(BOM) && (await resolveBom(abs))) data = BOM + data
  // Earlier versions: what is on disk now may be kept before it is replaced.
  await keepVersionBefore(abs, data)
  const dir = path.dirname(abs)
  const tmp = path.join(dir, `.${path.basename(abs)}.${randomBytes(6).toString('hex')}.tmp`)
  const fh = await fs.open(tmp, 'w')
  try {
    await fh.writeFile(data, 'utf8')
    await fh.sync()
  } finally {
    await fh.close()
  }
  markWrite(abs, data)
  markWrite(tmp)
  try {
    await renameWithRetry(tmp, abs)
  } catch (e) {
    // Don't leave the scratch file behind in the user's vault when the rename
    // loses — it's a dotfile so nothing shows it, and they accumulate silently.
    await fs.unlink(tmp).catch(() => {})
    throw e
  }
  // Earlier versions: what our save put there, should another program write over it.
  // A safety net — never a reason for a save that worked to report a failure.
  try {
    versions.noteSaved(versionsCtx(), toRel(abs), data)
  } catch (e) {
    console.error('could not note a save for earlier versions', e)
  }
}

/** Save an edited text or CSV file back where it is (docs/plans/file-tabs.md):
 *  the same atomic write as a note — temp file, fsync, rename — keeping the
 *  file's own line endings and its byte-order mark, if it had one. Only a file
 *  that is already there, and only these two kinds: a document's tab never
 *  makes a file, and Word, Excel and PDF files are never written. No earlier
 *  versions are kept: those are for notes (.mdnotes/versions/). */
export async function writeTextDoc(relPath: string, content: string): Promise<void> {
  if (typeof relPath !== 'string' || typeof content !== 'string') throw new Error('Not a text file')
  const editable = (p: string): boolean => /\.(txt|csv)$/i.test(p) && isListedDoc(p)
  if (!editable(relPath)) throw new Error('Not a text file')
  const abs = await resolveReal(relPath)
  if (!editable(abs)) throw new Error('Not a text file')
  assertNotConfig(abs)
  const before = await fs.readFile(abs) // throws if it has gone: never recreated
  const bom = before[0] === 0xef && before[1] === 0xbb && before[2] === 0xbf ? '﻿' : ''
  const csv = /\.csv$/i.test(abs)
  const crlf = csv ? isCsvCrlf(before.toString('utf8')) : isCrlfDominant(before.toString('utf8'))
  const data = bom + (csv ? applyCsvEol(content, crlf) : applyEol(content, crlf))
  const dir = path.dirname(abs)
  const tmp = path.join(dir, `.${path.basename(abs)}.${randomBytes(6).toString('hex')}.tmp`)
  const fh = await fs.open(tmp, 'w')
  try {
    await fh.writeFile(data, 'utf8')
    await fh.sync()
  } finally {
    await fh.close()
  }
  markWrite(abs)
  markWrite(tmp)
  try {
    await renameWithRetry(tmp, abs)
  } catch (e) {
    await fs.unlink(tmp).catch(() => {})
    throw e
  }
}

/** Atomic binary write: temp file + fsync + rename, same shape as writeNote but
 *  no EOL handling (binary data). Used by importers for images/attachments. */
export async function writeAsset(relPath: string, data: Buffer): Promise<void> {
  // On Windows `a:b.png` is not a file called that: it writes a hidden stream inside a file called `a`.
  // An imported picture keeps its own name (its note links to it), so such a name is refused — the
  // import reports "Could not copy" — rather than renamed (security test, 2026-11-27).
  if (process.platform === 'win32' && /:/.test(path.basename(String(relPath)))) {
    throw new Error('That name has a colon in it, which Windows cannot use in a file name')
  }
  const abs = await resolveReal(relPath)
  if (isVaultRoot(abs)) throw new Error('Cannot write the vault root')
  assertNotConfig(abs)
  assertPathLength(abs)
  const dir = path.dirname(abs)
  await fs.mkdir(dir, { recursive: true })
  const tmp = path.join(dir, `.${path.basename(abs)}.${randomBytes(6).toString('hex')}.tmp`)
  const fh = await fs.open(tmp, 'w')
  try {
    await fh.writeFile(data)
    await fh.sync()
  } finally {
    await fh.close()
  }
  markWrite(abs)
  markWrite(tmp)
  try {
    await renameWithRetry(tmp, abs)
  } catch (e) {
    await fs.unlink(tmp).catch(() => {})
    throw e
  }
}

/** Write attachment bytes (pasted, dropped, or picked from the renderer) into
 *  `dirPath`, giving them a collision-safe name derived from `filename`. Same
 *  shape as createNote/createFolder: the name is sanitised and de-duplicated,
 *  so the caller MUST use the returned vault-relative path, never the one it
 *  asked for. */
export async function writeAssetUnique(
  dirPath: string,
  filename: string,
  data: Buffer
): Promise<string> {
  const dirAbs = resolveInVault(dirPath)
  const safe = sanitizeFilename(filename).name
  const { name: stem, ext } = path.parse(safe)
  const fname = await uniqueName(dirAbs, stem, ext)
  const relPath = dirPath ? `${dirPath}/${fname}` : fname
  await writeAsset(relPath, data)
  return relPath
}

/** Stamp a note with the time it was really written.
 *
 *  Without this an import dates everything "now", so a decade of notes all
 *  claim to have been edited today and sorting by date says nothing. The tree
 *  reads `updatedAt` from `mtimeMs` (see `listTree`), which is exactly what
 *  this sets.
 *
 *  Only the modification time is restorable: a file's *creation* time can't be
 *  set from Node on any platform, so `createdAt` still shows the import. That's
 *  a real limitation, not an oversight — the edited date is the one the sidebar
 *  shows and sorts on. */
export async function setNoteTimes(relPath: string, modifiedMs: number): Promise<void> {
  if (!Number.isFinite(modifiedMs) || modifiedMs <= 0) return
  const abs = resolveInVault(relPath)
  const when = new Date(modifiedMs)
  markWrite(abs)
  await fs.utimes(abs, when, when).catch(() => {}) // a failed stamp must not fail the import
}

/** Raw bytes of a file in the vault, for showing an image in the editor.
 *  Goes through `resolveInVault` like every other read, so the vault root stays
 *  the boundary — the renderer can't reach a file outside it by writing
 *  `![](../../../etc/passwd)` in a note. Deliberately NOT a `file://` URL: in
 *  dev the renderer is served over http and can't load one, so an image would
 *  work in the packaged app and silently not in dev (or the reverse). */
export async function readAsset(relPath: string): Promise<Uint8Array> {
  const abs = await resolveReal(relPath)
  return new Uint8Array(await fs.readFile(abs))
}

/** A vault file to be read a piece at a time — how a picture or video is shown
 *  since 2026-11-11 (main/mediaProtocol.ts), where `readAsset` above
 *  hands the whole file across at once. Same boundary, checked once here:
 *  `resolveReal`, then it must be an ordinary file.
 *
 *  `read` opens and closes the file around each piece, deliberately. A player
 *  that has buffered enough simply stops asking, sometimes for minutes, and a
 *  file left open meanwhile would be a handle inside the vault — on Windows that
 *  refuses a rename or move of every folder above it (the folder-watcher gotcha
 *  in CLAUDE.md is the same refusal). */
export interface AssetFile {
  readonly size: number
  readonly mtimeMs: number
  /** Up to `length` bytes from `start`; fewer (or none) if the file has shrunk. */
  read(start: number, length: number): Promise<Uint8Array>
}

export async function openAsset(relPath: string): Promise<AssetFile> {
  if (typeof relPath !== 'string') throw new Error('Not a path')
  const abs = await resolveReal(relPath)
  const st = await fs.stat(abs)
  if (!st.isFile()) throw new Error('Not a file')
  return {
    size: st.size,
    mtimeMs: st.mtimeMs,
    read: async (start, length) => {
      const fh = await fs.open(abs, 'r')
      try {
        const buf = new Uint8Array(length)
        let got = 0
        // One read may return less than it was asked for; keep going to the
        // length or the end of the file, whichever comes first.
        while (got < length) {
          const { bytesRead } = await fh.read(buf, got, length - got, start + got)
          if (bytesRead === 0) break
          got += bytesRead
        }
        return got === length ? buf : buf.subarray(0, got)
      } finally {
        await fh.close()
      }
    }
  }
}

/** First available "<stem><ext>" in `dirAbs`; suffixes " (2)", " (3)"... on a
 *  collision rather than failing. Shared by createNote/createFolder (there's
 *  no user-typed name to collide with any more — creating one is a single
 *  click) and by restoreEntry (whose original name may have been retaken
 *  since deletion). */
async function uniqueName(dirAbs: string, stem: string, ext: string): Promise<string> {
  let candidate = `${stem}${ext}`
  for (let n = 2; await nameTaken(dirAbs, candidate); n++) {
    candidate = `${stem} (${n})${ext}`
  }
  return candidate
}

// ---------------------------------------------------------------------------
// "Untitled 17" — one count for the whole vault (shared/untitled.ts)
// ---------------------------------------------------------------------------
// The next number is kept in `.mdnotes/untitled.json` ({"next": 18}) so it travels with the
// notes. Losable (rule 2): the first ask after a vault opens also looks at what is really there
// — note and folder names, voice-note names inside the notes, names in the bin — and starts past
// the highest, so a lost or out-of-date file can never hand out a number twice.

const UNTITLED_FILE = 'untitled.json'
let untitledCount: { root: string; next: number } | null = null
let untitledChain: Promise<unknown> = Promise.resolve()

async function storedUntitledNext(root: string): Promise<number> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(root, '.mdnotes', UNTITLED_FILE), 'utf8')) as { next?: unknown }
    const n = Number(raw?.next)
    return Number.isInteger(n) && n > 0 ? n : 1
  } catch {
    return 1
  }
}

async function writeUntitledNext(root: string, next: number): Promise<void> {
  const dir = path.join(root, '.mdnotes')
  await fs.mkdir(dir, { recursive: true })
  const tmp = path.join(dir, `.${UNTITLED_FILE}.${randomBytes(6).toString('hex')}.tmp`)
  await fs.writeFile(tmp, JSON.stringify({ next }), 'utf8')
  await renameWithRetry(tmp, path.join(dir, UNTITLED_FILE))
}

/** The highest "Untitled N" anywhere in the vault: note and folder names, the voice notes
 *  named inside notes, and what is in the bin and Recovery (put back, it would clash). */
async function highestUntitled(root: string): Promise<number> {
  let max = 0
  const see = (n: number | null): void => {
    if (n && n > max) max = n
  }
  const walk = async (abs: string, readNotes: boolean): Promise<void> => {
    const entries = await fs.readdir(abs, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      if (ignored(e.name)) continue
      const child = path.join(abs, e.name)
      if (e.isDirectory()) {
        see(untitledNumber(e.name))
        await walk(child, readNotes)
      } else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
        see(untitledNumber(e.name))
        if (readNotes) {
          const text = await fs.readFile(child, 'utf8').catch(() => '')
          for (const n of voiceUntitledNumbers(text)) see(n)
        }
      }
    }
  }
  await walk(root, true)
  for (const held of [TRASH_DIR, RECOVERY_DIR]) await walk(path.join(root, ...held.split('/')), false)
  return max
}

/** The next `count` names from the vault's one count — "Untitled 17", "Untitled 18"… Never
 *  the same number twice; one ask at a time, so two quick New notes can't share one. */
export function takeUntitled(count = 1): Promise<string[]> {
  const n = Math.max(1, Math.min(UNTITLED_TAKE_MAX, Math.floor(Number(count)) || 1))
  const job = untitledChain.then(async () => {
    const root = requireVault()
    const stored = await storedUntitledNext(root) // another computer may have taken some since
    if (!untitledCount || untitledCount.root !== root) {
      untitledCount = { root, next: Math.max(stored, (await highestUntitled(root)) + 1) }
    } else {
      untitledCount.next = Math.max(untitledCount.next, stored)
    }
    const names: string[] = []
    for (let i = 0; i < n; i++) names.push(untitledName(untitledCount.next++))
    // A failed write only costs the shortcut: the next launch looks at the vault again.
    await writeUntitledNext(root, untitledCount.next).catch((e) => console.error('untitled.json write failed', e))
    return names
  })
  untitledChain = job.catch(() => {})
  return job
}

/** A free "Untitled N" in `dirAbs` (`ext` ".md" for a note, "" for a folder). A number whose
 *  name is somehow already there (made by hand, say) is skipped, not doubled. */
async function untitledIn(dirAbs: string, ext: string): Promise<string> {
  for (let tries = 0; tries < 50; tries++) {
    const [name] = await takeUntitled(1)
    if (!(await nameTaken(dirAbs, name + ext))) return name + ext
  }
  return uniqueName(dirAbs, 'Untitled', ext)
}

/** Create `<dirPath>/<name>.md` (dirPath "" = vault root), defaulting to
 *  the vault's next "Untitled N" (takeUntitled), or `name` with " (2)" etc. if that's taken. Returns the actual
 *  rel path it landed at — the name is sanitised, so it may not be the one asked
 *  for, and the caller must use what comes back.
 *
 *  `name` exists for clicking an unwritten `[[link]]`: creating and then renaming
 *  would be two fs operations, two watcher events, and a window in which the
 *  wrong filename is on disk. */
export async function createNote(dirPath: string, name?: string): Promise<string> {
  // Make the folder if it isn't there yet. `[[Ideas/Big idea]]` is a perfectly
  // ordinary thing to write before the Ideas folder exists, and clicking it used
  // to answer with a raw `ENOENT: no such file or directory` naming the user's
  // full disk path (Reuben, 2026-09-19). Bounded like every other path here —
  // `resolveInVault` refuses anything outside the vault, and `recursive` makes
  // an existing folder a no-op rather than a collision.
  await fs.mkdir(resolveInVault(dirPath), { recursive: true })
  const dirAbs = await resolveReal(dirPath)
  const fname = name ? await uniqueName(dirAbs, sanitizeFilename(stripMd(name)).name, '.md') : await untitledIn(dirAbs, '.md')
  const abs = path.join(dirAbs, fname)
  // Re-check after the join, the way `renameEntry` does. `sanitizeFilename` is
  // what normally makes this redundant — but it is one function away, and a
  // boundary that depends on a sanitiser staying correct is not a boundary.
  assertInVault(abs)
  assertPathLength(abs)
  markWrite(abs)
  const fh = await fs.open(abs, 'wx') // 'wx' throws if the exact name already exists
  await fh.close()
  return toRel(abs)
}

/** Create a folder inside `dirPath` ("" = vault root), named `name` (or
 *  the vault's next "Untitled N" when the caller has no name in mind), suffixing
 *  " (2)" etc. to a given name if that's taken. Returns the actual rel path it landed at — the name is
 *  sanitised, so the caller must use what comes back.
 *
 *  `name` exists for the same reason `createNote`'s does, and the importers are
 *  what proved it: creating "New folder" and renaming it afterwards is two fs
 *  operations with a window in between where the wrong name is on disk — and
 *  `syncSpaces` runs on every tree load, so the watcher can bind that temporary
 *  name as a real space mid-import. The rename could also collide and throw,
 *  which aborted an entire 150-page import. Creating with the final name in one
 *  `mkdir` removes both. */
export async function createFolder(dirPath: string, name?: string): Promise<string> {
  const dirAbs = await resolveReal(dirPath)
  const fname = name ? await uniqueName(dirAbs, sanitizeFilename(name).name, '') : await untitledIn(dirAbs, '')
  const abs = path.join(dirAbs, fname)
  // See createNote. This is the one that was actually reachable: `name` arrives
  // over IPC, structured clone carries an ARRAY through intact, and
  // `sanitizeFilename` iterating a non-string yields whole elements — so
  // `['../../evil']` survived it with its separators, and the mkdir landed
  // outside the vault. The type coercion in `filenames.ts` closes that too;
  // this closes the class.
  assertInVault(abs)
  assertPathLength(abs)
  markWrite(abs)
  await fs.mkdir(abs)
  return toRel(abs)
}

/** Rename/move an entry. The target's final segment is sanitised. Handles a
 *  case-only rename (Note.md -> note.md) via a temp name so case-insensitive
 *  filesystems don't no-op or error. Returns the actual new rel path. */
export async function renameEntry(fromPath: string, toPath: string): Promise<string> {
  const fromAbs = resolveInVault(fromPath)
  const toRaw = resolveInVault(toPath)
  const dir = path.dirname(toRaw)
  const { name: safe } = sanitizeFilename(path.basename(toRaw))
  const toAbs = path.join(dir, safe)
  assertInVault(toAbs)
  // The app's own folder (bin, Recovery, earlier versions) is never renamed or moved by a request from the window.
  assertNotConfig(fromAbs)
  assertNotConfig(toAbs)
  assertPathLength(toAbs)

  const caseOnly = key(fromAbs) === key(toAbs) && fromAbs !== toAbs
  if (!caseOnly && (await nameTaken(dir, safe, fromAbs))) {
    throw new Error('A note or folder with that name already exists')
  }

  const fromStat = await fs.stat(fromAbs).catch(() => null)
  const attempts = fromStat?.isDirectory() ? DIR_RENAME_ATTEMPTS : undefined

  markWrite(fromAbs)
  markWrite(toAbs)
  if (caseOnly) {
    const tmp = path.join(dir, `.${safe}.${randomBytes(6).toString('hex')}.casetmp`)
    markWrite(tmp)
    await renameWithRetry(fromAbs, tmp, attempts)
    await renameWithRetry(tmp, toAbs, attempts)
  } else {
    await renameWithRetry(fromAbs, toAbs, attempts)
  }

  // carry the remembered line-ending across the rename
  const fk = key(fromAbs)
  if (crlfByPath.has(fk)) {
    crlfByPath.set(key(toAbs), crlfByPath.get(fk) as boolean)
    crlfByPath.delete(fk)
  }
  if (bomByPath.has(fk)) {
    bomByPath.set(key(toAbs), bomByPath.get(fk) as boolean)
    bomByPath.delete(fk)
  }
  await versionsFollow(fromAbs, toAbs)
  await recordingsFollow(toRel(fromAbs), toRel(toAbs))
  return toRel(toAbs)
}

/** Move an entry INTO the folder `toDir`, keeping its name — how a note or
 *  folder goes into the archive, and how Put back brings it out again. Two
 *  differences from `renameEntry`, both on purpose:
 *  - the folder is made if it isn't there (the archive's folder doesn't exist
 *    until the first thing goes in; the place a note is put back to may have
 *    been emptied and removed since), and
 *  - a name already taken there is suffixed (" (2)") rather than refused — an
 *    archive collects from every space, and two notes called "Notes" must both
 *    be able to go in. The same rule `restoreHeldEntry` uses for the bin.
 *  Returns the vault-relative path it actually landed at. */
export async function moveEntryInto(fromPath: string, toDir: string): Promise<string> {
  if (typeof fromPath !== 'string' || typeof toDir !== 'string') throw new Error('Bad path')
  const fromAbs = await resolveReal(fromPath)
  if (isVaultRoot(fromAbs)) throw new Error('Cannot move the vault root')
  assertNotConfig(fromAbs)
  const stat = await fs.stat(fromAbs)
  // Resolved BEFORE anything is made, so a link on the way can't have the
  // mkdir create folders outside the vault; then made, then resolved again.
  const dirWanted = await resolveReal(toDir)
  assertNotConfig(dirWanted)
  // Into itself, or into something inside itself, would orphan the branch.
  const inside = path.relative(fromAbs, dirWanted)
  if (inside === '' || !escapesVault(inside)) {
    throw new Error("A folder can't be moved inside itself")
  }
  if (key(path.dirname(fromAbs)) === key(dirWanted)) return toRel(fromAbs) // already there
  markWrite(dirWanted)
  await fs.mkdir(dirWanted, { recursive: true })
  const dirAbs = await resolveReal(toDir)

  const name = path.basename(fromAbs)
  // A folder's name has no extension, whatever dots it holds ("Term 1.2").
  const ext = stat.isDirectory() ? '' : path.extname(name)
  const stem = ext ? name.slice(0, -ext.length) : name
  const toAbs = path.join(dirAbs, await uniqueName(dirAbs, stem, ext))
  assertInVault(toAbs)
  assertPathLength(toAbs)
  markWrite(fromAbs)
  markWrite(toAbs)
  await renameWithRetry(fromAbs, toAbs, stat.isDirectory() ? DIR_RENAME_ATTEMPTS : undefined)

  const fk = key(fromAbs)
  if (crlfByPath.has(fk)) {
    crlfByPath.set(key(toAbs), crlfByPath.get(fk) as boolean)
    crlfByPath.delete(fk)
  }
  if (bomByPath.has(fk)) {
    bomByPath.set(key(toAbs), bomByPath.get(fk) as boolean)
    bomByPath.delete(fk)
  }
  await versionsFollow(fromAbs, toAbs)
  await recordingsFollow(toRel(fromAbs), toRel(toAbs))
  return toRel(toAbs)
}

/** The notes whose text contains any of `needles` — which notes MIGHT point at
 *  something, as a first cut, never an answer.
 *
 *  What a folder move needs: every note OUTSIDE the folder that links to a photo,
 *  video or document inside it names the folder somewhere in that link (a relative
 *  path to a file in a folder has to pass through the folder's name), so the folder's
 *  name is a cheap, exact-enough net — the renderer then looks at each catch properly
 *  (`repointFileLinks`). Reads the vault's own text and keeps nothing (rules 1 and
 *  2); an unreadable file is skipped, as `scanLinks` does. */
export async function notesMentioning(needles: string[]): Promise<string[]> {
  const want = needles.filter((n) => typeof n === 'string' && n.length > 0)
  if (want.length === 0) return []
  const files: string[] = []
  await listMarkdown(requireVault(), files)
  const out: string[] = []
  // A few at a time: a vault of thousands of notes is a read each, and one after
  // another is needlessly slow.
  for (let i = 0; i < files.length; i += 32) {
    await Promise.all(
      files.slice(i, i + 32).map(async (abs) => {
        const text = await fs.readFile(abs, 'utf8').catch(() => null)
        if (text !== null && want.some((n) => text.includes(n))) out.push(toRel(abs))
      })
    )
  }
  return out.sort()
}

// ---------------------------------------------------------------------------
// The bin. Deleting moves an entry into <vault>/.mdnotes/trash/ rather than
// handing it to the OS, so it stays recoverable in-app the way localhost's bin
// is. `.mdnotes/` is already skipped by `ignored()` and by the watcher, so a
// binned entry leaves the tree for free. Emptying the bin (or force-deleting
// one item from it) does NOT reach the OS trash — see the recovery block
// below, which is where that now goes instead.
// ---------------------------------------------------------------------------
// The layout itself is shared (shared/workspace.ts) so the renderer can point
// at a held file without re-deriving where main put it.

/** Absolute path of a binned entry. The id prefix keeps two notes of the same
 *  name from colliding in the flat trash folder. */
function trashAbs(id: string, name: string): string {
  return resolveInVault(heldPath(TRASH_DIR, id, name))
}

/** Move an entry into the bin. Returns the id needed to restore it. */
export async function trashEntry(
  relPath: string
): Promise<{ id: string; type: 'dir' | 'file'; name: string }> {
  const abs = await resolveReal(relPath)
  if (isVaultRoot(abs)) throw new Error('Cannot delete the vault root')
  // Binning the app's own folder would quietly take away Recovery and earlier versions.
  assertNotConfig(abs)
  const stat = await fs.stat(abs)
  const id = randomBytes(6).toString('hex')
  // Returned as well as used, so the bin record is keyed on the name the file
  // actually landed under rather than on a second derivation from the caller's
  // string. See `trashEntries` in workspace.ts.
  const name = path.basename(abs)
  const dest = trashAbs(id, name)
  await fs.mkdir(path.dirname(dest), { recursive: true })
  markWrite(abs)
  markWrite(dest)
  await renameWithRetry(abs, dest)
  await versionsFollow(abs, dest)
  return { id, type: stat.isDirectory() ? 'dir' : 'file', name }
}

/** Move a held-aside entry back to `to`, wherever it was being held. Its
 *  original parent may have been deleted or renamed since, so the folder is
 *  recreated; a name collision is resolved by suffixing rather than failing, so
 *  Restore always succeeds. Returns the actual rel path it landed at.
 *
 *  Shared by both restore paths — out of the bin, and out of the recovery net
 *  one step later — because they are the same operation from a different
 *  holding folder. The collision handling and the Windows path-length check are
 *  both cross-platform-sensitive, so they get exactly one home. */
async function restoreHeldEntry(src: string, name: string, to: string): Promise<string> {
  const destRaw = await resolveReal(to)
  const dir = path.dirname(destRaw)
  await fs.mkdir(dir, { recursive: true })

  // A folder's name has no extension, whatever dots it holds ("Term 1.2") — as in
  // `moveEntryInto`. Put back beside a taken name it became "Term 1 (2).2" (bug
  // scan 2026-11-19, item 24).
  const ext = (await fs.stat(src)).isDirectory() ? '' : path.extname(name)
  const stem = ext ? name.slice(0, -ext.length) : name
  const candidate = path.join(dir, await uniqueName(dir, stem, ext))
  assertInVault(candidate)
  assertPathLength(candidate)
  markWrite(src)
  markWrite(candidate)
  await renameWithRetry(src, candidate)
  await versionsFollow(src, candidate)
  return toRel(candidate)
}

/** Put a binned entry back at `to`. */
export async function restoreEntry(id: string, name: string, to: string): Promise<string> {
  return restoreHeldEntry(trashAbs(id, name), name, to)
}

/** Move a binned entry out of the bin and into the recovery safety net,
 *  rather than handing it to the OS trash — see the recovery block below.
 *
 *  Returns **false** when there was nothing to move: already gone (bin emptied
 *  outside the app, or a failed earlier move), so the caller drops the record
 *  and the bin doesn't keep a dead row. Every OTHER failure — a permission
 *  error, a locked file, a full disk — **throws**, because the file is still
 *  sitting in `trash/` and writing a recovery record for it would put a live
 *  7-day countdown in Settings against something that can never be restored.
 *  Distinguishing the two is the whole point of the boolean: swallowing both
 *  alike is what made the UI promise a recoverability that wasn't real. */
export async function purgeTrashItem(id: string, name: string): Promise<boolean> {
  const src = trashAbs(id, name)
  const dest = recoveryAbs(id, name)
  await fs.mkdir(path.dirname(dest), { recursive: true })
  markWrite(src)
  markWrite(dest)
  try {
    await renameWithRetry(src, dest)
  } catch (e) {
    // dest's parent was just created, so ENOENT here can only mean the source
    // is missing — the one case that is genuinely nothing to worry about.
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
  await versionsFollow(src, dest)
  return true
}

/** Send a LIVE entry straight to the OS trash, bypassing `.mdnotes/trash`
 *  entirely. Used only for deleting a space: a space is a different level of
 *  the hierarchy from the notes and folders inside it, and putting a deleted
 *  space in the same bin as an individual trashed note conflates the two. The
 *  two-step "click again to delete" button is the confirmation; this is still
 *  recoverable, just from the OS's own Recycle Bin/Trash rather than in-app
 *  or the 7-day recovery net below — a deliberate, product-level choice to
 *  keep deleting a whole space a heavier, differently-recoverable action. */
export async function trashEntryToOS(relPath: string): Promise<void> {
  const abs = await resolveReal(relPath)
  if (isVaultRoot(abs)) throw new Error('Cannot delete the vault root')
  assertNotConfig(abs)
  markWrite(abs)
  const { shell } = await import('electron')
  await shell.trashItem(abs)
}

/** Open the OS file explorer with `relPath` selected — onboarding's disk-proof
 *  step ("Show me the file"). Goes through the same vault-boundary check as
 *  every other path (rule 6): the renderer sends a vault-relative path, never
 *  one it constructed itself. */
export async function revealInFolder(relPath: string): Promise<void> {
  const abs = await resolveReal(relPath)
  const { shell } = await import('electron')
  shell.showItemInFolder(abs)
}

/** Open a document the vault holds (a PDF, a Word file…), or a recording, in the
 *  program the computer uses for it — what a click on a file link in a note
 *  does, and a voice note's "Open in its own app".
 *
 *  This hands a file to the operating system to OPEN, which for the wrong kind
 *  of file is the same as running it, and a note can come from someone else. So
 *  it is an allow-list — documents (`isDocFilename`, shared/attachments.ts) and
 *  recordings (`isRecordingName`, voice.ts: sound files, and the four video
 *  containers a voice note can arrive in; a player opens them, nothing runs
 *  them) — and it is checked here, in main, not trusted from the renderer: first
 *  the name asked for, then the file REALLY there after symlinks are followed — a
 *  link called `Slides.pdf` that points at something else is refused — and it
 *  must be inside the vault (rule 6) and a plain file. Returns whether the
 *  system took it. */
const opensInItsOwnApp = (name: string): boolean => isDocFilename(name) || isRecordingName(name)

/** A document the window may READ for its tab (main/docView.ts): the same checks
 *  as opening one in its own app — a document's name, as asked for AND as it
 *  really is after links are followed, inside the vault, a plain file. */
export async function resolveDocFile(relPath: string): Promise<string> {
  if (typeof relPath !== 'string' || !isListedDoc(relPath)) throw new Error('Not a document')
  const abs = await resolveReal(relPath)
  if (!isListedDoc(abs)) throw new Error('Not a document')
  const st = await fs.stat(abs)
  if (!st.isFile()) throw new Error('Not a file')
  return abs
}

export async function openableFile(relPath: string): Promise<string | null> {
  if (typeof relPath !== 'string' || !opensInItsOwnApp(relPath)) return null
  const abs = await resolveReal(relPath)
  if (!opensInItsOwnApp(abs)) return null
  const st = await fs.stat(abs).catch(() => null)
  return st?.isFile() ? abs : null
}

export async function openVaultFile(relPath: string): Promise<boolean> {
  const abs = await openableFile(relPath)
  if (!abs) return false
  const { shell } = await import('electron')
  return (await shell.openPath(abs)) === ''
}

// ---------------------------------------------------------------------------
// The recovery safety net. Emptying the bin, or force-deleting one item from
// it, no longer hands off to the OS trash (see purgeTrashItem above) — it
// moves the entry into <vault>/.mdnotes/recovery/ instead, where it sits for
// RECOVERY_TTL_MS before the app deletes it for real. purgeRecoveryItem below
// is the ONLY place this module ever hard-unlinks a note; every other "delete"
// in this file is a move. Deliberately absent from the normal bin UI —
// reachable only from Settings, since arriving here means delete was already
// confirmed twice.
// ---------------------------------------------------------------------------
function recoveryAbs(id: string, name: string): string {
  return resolveInVault(heldPath(RECOVERY_DIR, id, name))
}

/** Put a recovery item back where it came from — restoreEntry's situation one
 *  step later, so it goes through the same restoreHeldEntry. */
export async function restoreFromRecovery(id: string, name: string, to: string): Promise<string> {
  return restoreHeldEntry(recoveryAbs(id, name), name, to)
}

/** The real, permanent delete — called by the 7-day sweep, or by a manual
 *  "delete now" from the recovery panel in Settings. */
export async function purgeRecoveryItem(id: string, name: string): Promise<void> {
  const abs = await realInVault(recoveryAbs(id, name))
  // The one hard `fs.rm` in the app, and until 2026-09-04 the one destructive
  // function with no root guard — every other one has carried its own since it
  // was written. `heldPath` builds this path by interpolating `id` and `name`,
  // the boundary lets the vault root through by design, and the sweep runs
  // unattended at launch: a recovery record named `/../../..` therefore aimed a
  // recursive delete at the whole vault. `isSafeHeldSegment` now stops such a
  // record being built or read at all; this is the second lock on the same door,
  // because the cost of it being wrong is every note the user has.
  if (isVaultRoot(abs)) throw new Error('Cannot delete the vault root')
  const rel = path.relative(requireVault(), abs)
  if (foldCase(rel.split(path.sep).slice(0, 2).join('/')) !== RECOVERY_DIR) {
    throw new Error(`Not a recovery file: ${rel}`)
  }
  markWrite(abs)
  await fs.rm(abs, { recursive: true, force: true })
  // Gone for good, so its earlier versions go too.
  await versions.forget(versionsCtx(), toRel(abs)).catch((e) => console.error('could not remove earlier versions', e))
}

// ---------------------------------------------------------------------------
// Earlier versions of a note (main/noteVersions.ts, docs/plans/note-versions.md).
// Copies live in <vault>/.mdnotes/versions/ and are kept from `writeNote`, the
// one step every note's text is saved through. All of it is a safety net: a
// failure is logged, never thrown into a save or a move.
// ---------------------------------------------------------------------------
function versionsCtx(): versions.Ctx {
  return { root: requireVault(), fold: foldCase }
}

/** Before `writeNote` replaces a note: hand what is on disk now to the keeper,
 *  which decides whether this one is worth a copy. */
async function keepVersionBefore(abs: string, next: string): Promise<void> {
  try {
    let before: string | null = null
    try {
      before = await fs.readFile(abs, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
    await versions.keepBeforeSave(versionsCtx(), toRel(abs), before, next)
  } catch (e) {
    console.error('could not keep an earlier version', e)
  }
}

/** A note or folder moved; its copies follow it. */
async function versionsFollow(fromAbs: string, toAbs: string): Promise<void> {
  try {
    await versions.followMove(versionsCtx(), toRel(fromAbs), toRel(toAbs))
  } catch (e) {
    console.error('could not move earlier versions', e)
  }
}

/** A note or folder moved: a recording being kept as it is made (`recordingBegin`)
 *  for a note in it now names the note's NEW path. Its `.json` said where the note
 *  was when recording began, so after a rename and a crash the recovered recording
 *  was saved under the old name and never reached the note (bug scan 2026-11-19,
 *  item 20). Best effort, like the copies. */
async function recordingsFollow(fromRel: string, toPath: string): Promise<void> {
  const dir = path.join(requireVault(), '.mdnotes', 'recording')
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch {
    return
  }
  const from = fromRel.toLowerCase()
  for (const n of names) {
    if (!/^[a-z0-9]{6,40}\.json$/.test(n)) continue
    const p = path.join(dir, n)
    try {
      const info = JSON.parse(await fs.readFile(p, 'utf8')) as { note?: unknown }
      if (typeof info.note !== 'string') continue
      const note = info.note.toLowerCase()
      if (note !== from && !note.startsWith(from + '/')) continue
      info.note = toPath + info.note.slice(fromRel.length)
      await fs.writeFile(p, JSON.stringify(info), 'utf8')
    } catch (e) {
      console.warn('[voice] could not move a kept recording to its renamed note', e)
    }
  }
}

/** Every earlier version of a note, newest first. */
export async function listVersions(relPath: string): Promise<NoteVersion[]> {
  const abs = await resolveReal(relPath)
  assertNotConfig(abs)
  return versions.list(versionsCtx(), toRel(abs))
}

/** The text of one earlier version of a note (`token` from `listVersions`). */
export async function readVersion(relPath: string, token: string): Promise<string> {
  const abs = await resolveReal(relPath)
  assertNotConfig(abs)
  return versions.read(versionsCtx(), toRel(abs), token)
}

/** Keep the note as it is on disk now, before a restore or a Put back replaces
 *  it — so that can itself be taken back. */
export async function keepVersionNow(relPath: string): Promise<void> {
  // Notes only. A document's tab closing asks too, from the same path as a note's
  // (App.tsx, "When you close the note"), and a PDF or Word file read as text
  // and kept as a "note version" is nonsense (docs/plans/file-tabs.md).
  if (typeof relPath !== 'string' || !/\.md$/i.test(relPath)) return
  const abs = await resolveReal(relPath)
  assertNotConfig(abs)
  const text = await fs.readFile(abs, 'utf8')
  await versions.keepNow(versionsCtx(), toRel(abs), text)
}

/** The folder watcher saw another program change or add the note at `relPath`
 *  (Cowork, Obsidian, the other computer): keep what our saves had put there,
 *  and the other program's text once it settles. Notes only; a safety net. */
export async function keepVersionsOfOutsideChange(relPath: string): Promise<void> {
  if (!vaultRoot || typeof relPath !== 'string' || !/\.md$/i.test(relPath)) return
  try {
    const abs = await resolveReal(relPath)
    assertNotConfig(abs)
    await versions.keepOutsideChange(versionsCtx(), toRel(abs))
  } catch (e) {
    console.error('could not keep an earlier version', e)
  }
}

/** Tidy away versions that have aged out. Safe with no vault open. */
export async function sweepVersions(): Promise<void> {
  if (!vaultRoot) return
  await versions.sweep(versionsCtx())
}

// ---------------------------------------------------------------------------
// Word times for a transcribed recording (docs/plans/transcribe.md "Word times").
// The clip editor's "edit by the words" needs when each word was said; the note
// keeps only the text. So they live in <vault>/.mdnotes/transcripts/, one small
// file per recording, named by a hash of its path (no awkward names, no long
// paths). LOSABLE (rule 2): without it the editor re-transcribes for the times.
// Stamped with the recording's size and modified time when Transcribe STARTED, so
// a recording changed since (a clip edit, a sync) is a miss, never stale times.
// A moved or renamed recording is a miss too — cheap, agreed with the editor.
// ---------------------------------------------------------------------------
export interface RecordingStamp {
  size: number
  mtimeMs: number
}

export interface WordTime {
  text: string
  from: number
  to: number
}

function timesFile(rel: string): string {
  const name = createHash('sha256').update(foldCase(rel)).digest('hex').slice(0, 32)
  return path.join(requireVault(), '.mdnotes', 'transcripts', `${name}.json`)
}

/** The recording's size and modified time now, or null if it isn't a file in the vault. */
export async function recordingStamp(relPath: string): Promise<RecordingStamp | null> {
  try {
    const st = await fs.stat(await resolveReal(relPath))
    return st.isFile() ? { size: st.size, mtimeMs: Math.round(st.mtimeMs) } : null
  } catch {
    return null
  }
}

/** Keep a recording's word times. A failure is swallowed: it only costs speed later. */
export async function writeWordTimes(relPath: string, stamp: RecordingStamp, words: WordTime[]): Promise<void> {
  try {
    const rel = toRel(await resolveReal(relPath))
    const file = timesFile(rel)
    await fs.mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
    await fs.writeFile(tmp, JSON.stringify({ v: 1, path: rel, ...stamp, words }), 'utf8')
    markWrite(file)
    markWrite(tmp)
    await renameWithRetry(tmp, file).catch(async (e) => {
      await fs.unlink(tmp).catch(() => {})
      throw e
    })
  } catch (e) {
    console.warn('[transcribe] word times not kept:', e)
  }
}

/** A recording's word times, or null when there are none, or the recording has
 *  changed since they were made (the editor decides whether to re-transcribe). */
export async function readWordTimes(relPath: string): Promise<WordTime[] | null> {
  try {
    const abs = await resolveReal(relPath)
    const rel = toRel(abs)
    const st = await fs.stat(abs)
    const raw = JSON.parse(await fs.readFile(timesFile(rel), 'utf8')) as {
      v?: unknown
      path?: unknown
      size?: unknown
      mtimeMs?: unknown
      words?: unknown
    }
    if (raw.v !== 1 || typeof raw.path !== 'string' || foldCase(raw.path) !== foldCase(rel)) return null
    if (raw.size !== st.size || raw.mtimeMs !== Math.round(st.mtimeMs)) return null
    if (!Array.isArray(raw.words)) return null
    const words: WordTime[] = []
    for (const w of raw.words) {
      const o = w as Partial<WordTime> | null
      if (typeof o?.text !== 'string' || !Number.isFinite(o.from) || !Number.isFinite(o.to)) return null
      words.push({ text: o.text, from: o.from as number, to: o.to as number })
    }
    return words
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// A recording kept as it is made — save as you record (Reuben, 2026-11-06: "all"
// to the ideas, "a crash mid-lecture keeps everything up to that second").
// While a voice note records, each second of it is appended to
// <vault>/.mdnotes/recording/<id>.part, with <id>.json saying which note it is
// for. Saved (or discarded) normally, both go. Left behind by a crash, the next
// time the vault opens they become a recording beside their note
// (`recordingsLeft`), and the renderer adds it to the note. LOSABLE (rule 2):
// delete the folder and the worst lost is an unfinished recording.
// The renderer only ever names an id (checked here) — never a path.
// ---------------------------------------------------------------------------
const RECORDING_ID = /^[a-z0-9]{6,40}$/
/** One piece is a second of sound (~8 KB); anything near this is not a piece. */
const MAX_PIECE = 16 * 1024 * 1024
/** ~35 hours at the recorder's 64 kbps — past it, the file stops growing. */
const MAX_KEPT = 1024 * 1024 * 1024
/** A recording whose file grew this recently is still being recorded (another
 *  window of this app on the same folder): never "recovered" from under it. */
const STILL_GROWING_MS = 15_000

const recordingOk = (id: unknown): id is string => typeof id === 'string' && RECORDING_ID.test(id)

function keptRecording(id: string): { part: string; info: string } {
  const dir = path.join(requireVault(), '.mdnotes', 'recording')
  return { part: path.join(dir, `${id}.part`), info: path.join(dir, `${id}.json`) }
}

export async function recordingBegin(id: unknown, info: unknown): Promise<boolean> {
  if (!recordingOk(id)) return false
  const i = info as { note?: unknown; startedAt?: unknown; ext?: unknown } | null
  if (
    !i ||
    typeof i.note !== 'string' ||
    i.note.length > 4096 ||
    typeof i.startedAt !== 'string' ||
    i.startedAt.length > 64 ||
    typeof i.ext !== 'string' ||
    !/^[a-z0-9]{1,8}$/.test(i.ext)
  )
    return false
  try {
    const p = keptRecording(id)
    await fs.mkdir(path.dirname(p.part), { recursive: true })
    await fs.writeFile(p.info, JSON.stringify({ v: 1, note: i.note, startedAt: i.startedAt, ext: i.ext }), 'utf8')
    await fs.writeFile(p.part, new Uint8Array(0))
    return true
  } catch (e) {
    console.warn('[voice] could not keep the recording as it is made', e)
    return false
  }
}

export async function recordingAppend(id: unknown, data: unknown): Promise<boolean> {
  if (!recordingOk(id) || !(data instanceof Uint8Array) || data.byteLength > MAX_PIECE) return false
  try {
    const p = keptRecording(id)
    const st = await fs.stat(p.part) // only one that was begun
    if (st.size + data.byteLength > MAX_KEPT) return false
    await fs.appendFile(p.part, data)
    return true
  } catch {
    return false
  }
}

export async function recordingEnd(id: unknown): Promise<void> {
  if (!recordingOk(id)) return
  const p = keptRecording(id)
  await fs.unlink(p.part).catch(() => {})
  await fs.unlink(p.info).catch(() => {})
}

/** Every recording an earlier run left unfinished, saved beside its note as
 *  "Voice note … (recovered).m4a" (at the vault's top when its folder has gone)
 *  and its kept pieces removed. The renderer puts each into its note. */
export async function recordingsLeft(): Promise<{ note: string; file: string; startedAt: string }[]> {
  const dir = path.join(requireVault(), '.mdnotes', 'recording')
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch {
    return []
  }
  const out: { note: string; file: string; startedAt: string }[] = []
  for (const n of names) {
    const m = /^([a-z0-9]{6,40})\.json$/.exec(n)
    if (!m) continue
    const id = m[1]
    const p = keptRecording(id)
    try {
      const st = await fs.stat(p.part).catch(() => null)
      if (!st || st.size === 0) {
        await recordingEnd(id)
        continue
      }
      if (Date.now() - st.mtimeMs < STILL_GROWING_MS) continue
      const info = JSON.parse(await fs.readFile(p.info, 'utf8')) as { note?: unknown; startedAt?: unknown; ext?: unknown }
      const note = typeof info.note === 'string' ? info.note : ''
      const startedAt = typeof info.startedAt === 'string' ? info.startedAt : new Date(st.mtimeMs).toISOString()
      const ext = typeof info.ext === 'string' && /^[a-z0-9]{1,8}$/.test(info.ext) ? info.ext : 'm4a'
      let folder = note.includes('/') ? note.slice(0, note.lastIndexOf('/')) : ''
      try {
        if (folder && !(await fs.stat(resolveInVault(folder))).isDirectory()) folder = ''
      } catch {
        folder = ''
      }
      const when = new Date(startedAt)
      const name = voiceFileName(Number.isNaN(when.getTime()) ? new Date(st.mtimeMs) : when, ext).replace(/\.([^.]+)$/, ' (recovered).$1')
      const file = await writeAssetUnique(folder, name, await fs.readFile(p.part))
      await recordingEnd(id)
      out.push({ note, file, startedAt })
    } catch (e) {
      console.warn('[voice] could not recover an unfinished recording', e)
    }
  }
  return out
}
