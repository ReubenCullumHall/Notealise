// The vault path boundary — the check `vault.ts`'s own header calls the one that
// "LIVES ONLY HERE, IN MAIN". It had no tests until 2026-09-04, and the two most
// serious findings in the security audit that day were both inside it.
//
// This runs against a REAL temporary directory rather than a mocked fs, because
// two of the things being asserted are properties of the filesystem and not of
// the code: that a symlink is followed unless something stops it, and that
// macOS resolves /var and /tmp through links of its own (which is exactly why
// the root has to be realpath'd too — resolving one side and not the other
// rejects every path in an ordinary vault).
//
// `vault.ts` is importable here because it only reaches Electron through
// `await import('electron')` inside the two functions that need `shell`. Keep it
// that way: a top-level electron import would take this whole file out.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promises as fs, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  createFolder,
  createNote,
  listTree,
  moveEntryInto,
  notesMentioning,
  purgeRecoveryItem,
  readNote,
  renameEntry,
  renameWithRetry,
  scanLinks,
  setVaultRoot,
  setWatcherRelease,
  trashEntry,
  wasRecentlyWritten,
  writeAsset,
  changedByAnotherProgram,
  writeNote
} from './vault'
import { RECOVERY_DIR, heldPath, isSafeHeldSegment } from '../shared/workspace'

let root = ''
let outside = ''

/** Can this process create a symlink at all?
 *
 *  On Windows `fs.symlink` needs Developer Mode or an elevated process. Without
 *  one it fails with `EPERM: operation not permitted, symlink` while BUILDING
 *  THE FIXTURE — so the two tests below went red on a stock Windows 11 box
 *  (confirmed 2026-09-05) reporting a broken vault boundary when what actually
 *  broke was the setup. A red test that means "your OS would not let me try" is
 *  worse than useless: it is the same colour as a real escape.
 *
 *  Probed rather than inferred from `process.platform`, because a Windows box
 *  WITH Developer Mode on can create links — and that is the configuration
 *  where this half of the boundary genuinely does get covered.
 *
 *  This is a gap, not a pass. Where it skips, the symlink half of the boundary
 *  is UNVERIFIED on that machine; the tests carry the reason so nobody reads a
 *  green run as proof. CI is `ubuntu-latest`, so the case is always covered
 *  somewhere. */
const CAN_SYMLINK = ((): boolean => {
  const probe = mkdtempSync(path.join(os.tmpdir(), 'vault-symlink-probe-'))
  try {
    writeFileSync(path.join(probe, 'target'), 'x')
    symlinkSync(path.join(probe, 'target'), path.join(probe, 'link'))
    return true
  } catch {
    return false
  } finally {
    rmSync(probe, { recursive: true, force: true })
  }
})()

const NO_SYMLINK_REASON =
  'this process cannot create symlinks (on Windows that needs Developer Mode or ' +
  'elevation) — the vault boundary is NOT verified against symlinks here'

beforeEach(async () => {
  // realpath the base once: on macOS os.tmpdir() is /var/folders/..., and /var
  // is a symlink to /private/var. Tests that compare paths have to compare the
  // resolved form or they fail for a reason that has nothing to do with them.
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'vault-test-')))
  root = path.join(base, 'vault')
  outside = path.join(base, 'outside')
  await fs.mkdir(root)
  await fs.mkdir(outside)
  await fs.writeFile(path.join(outside, 'secret.txt'), 'PRIVATE KEY', 'utf8')
  setVaultRoot(root)
})

afterEach(async () => {
  await fs.rm(path.dirname(root), { recursive: true, force: true }).catch(() => {})
})

const read = (rel: string): Promise<string> => fs.readFile(path.join(root, rel), 'utf8')
const exists = async (abs: string): Promise<boolean> =>
  fs
    .stat(abs)
    .then(() => true)
    .catch(() => false)

describe('the vault boundary', () => {
  it('reads and writes an ordinary note', async () => {
    await writeNote('note.md', 'hello')
    expect(await read('note.md')).toBe('hello')
    expect(await readNote('note.md')).toBe('hello')
  })

  it.each([
    ['a parent-directory climb', '../escape.md'],
    ['a climb that dips into a subfolder first', 'sub/../../escape.md'],
    ['an absolute path', '/etc/passwd'],
    ['the parent itself', '..']
  ])('refuses %s', async (_label, rel) => {
    await expect(writeNote(rel, 'x')).rejects.toThrow(/escapes the vault/)
  })

  it('refuses a sibling directory whose name merely starts with the vault path', async () => {
    // The prefix-collision case: /…/vault vs /…/vault-evil. A `startsWith(root)`
    // check passes this and writes outside the vault; `path.relative` does not.
    // Rule 7 in CLAUDE.md exists because of exactly this shape.
    const evil = `${root}-evil`
    await fs.mkdir(evil)
    await expect(writeNote('../vault-evil/secret.md', 'x')).rejects.toThrow(/escapes the vault/)
    expect(await exists(path.join(evil, 'secret.md'))).toBe(false)
  })

  it('ALLOWS a note whose name begins with two dots', async () => {
    // Not a traversal — `..todo.md` is a perfectly ordinary filename, and
    // `path.relative` returns it unchanged. The old check tested the string's
    // prefix rather than its first segment, so a file made in Finder or synced
    // in from another tool was unopenable, reporting that it escaped the vault.
    // It failed closed, so it was never a hole; it was a note the user could
    // see in the sidebar and could not read.
    await writeNote('..todo.md', 'still mine')
    expect(await read('..todo.md')).toBe('still mine')
    expect(await readNote('..todo.md')).toBe('still mine')
  })
})

describe('the echo guard', () => {
  it('a second save keeps the file marked for a full 1.5s of its own', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const abs = path.join(root, 'echo.md')
      await writeNote('echo.md', 'one')
      await vi.advanceTimersByTimeAsync(1200)
      await writeNote('echo.md', 'two')
      // 1.6s after the first save: its own timer would have cleared the mark by now,
      // but the second save's echo (slow to arrive on Windows) has not come yet.
      await vi.advanceTimersByTimeAsync(400)
      expect(wasRecentlyWritten(abs)).toBe(true)
      await vi.advanceTimersByTimeAsync(1200)
      expect(wasRecentlyWritten(abs)).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('tells another program’s save from our own, inside that window', async () => {
    const abs = path.join(root, 'echo-other.md')
    await writeNote('echo-other.md', 'ours')
    expect(await changedByAnotherProgram(abs)).toBe(false)
    await fs.writeFile(abs, 'theirs')
    expect(await changedByAnotherProgram(abs)).toBe(true)
  })
})

describe('symlinks', () => {
  it('refuses to read through a link that points out of the vault', async (ctx) => {
    ctx.skip(!CAN_SYMLINK, NO_SYMLINK_REASON)
    await fs.symlink(path.join(outside, 'secret.txt'), path.join(root, 'innocent.md'))
    // The lexical check sees an ordinary in-vault path here — `innocent.md` has
    // no `..` in it and resolves inside the root. Only resolving the link first
    // tells the two apart, which is why the boundary realpaths before checking.
    await expect(readNote('innocent.md')).rejects.toThrow(/escapes the vault/)
  })

  it('refuses to write through a linked FOLDER, not just a linked file', async (ctx) => {
    ctx.skip(!CAN_SYMLINK, NO_SYMLINK_REASON)
    // The subtler half: the link is a directory component partway along the
    // path, and the file at the end does not exist yet — so `realpath` on the
    // whole path throws ENOENT and the check has to resolve the deepest
    // existing ancestor instead of giving up.
    await fs.symlink(outside, path.join(root, 'Attachments'))
    await expect(writeNote('Attachments/planted.md', 'x')).rejects.toThrow(/escapes the vault/)
    expect(await exists(path.join(outside, 'planted.md'))).toBe(false)
  })

  it('still writes a note that does not exist yet inside a real folder', async () => {
    // The control for the two above: resolving the deepest existing ancestor
    // must not break the ordinary case of creating a file in a real directory.
    await fs.mkdir(path.join(root, 'Space'))
    await writeNote('Space/new.md', 'fresh')
    expect(await read('Space/new.md')).toBe('fresh')
  })
})

describe('the in-vault config folder', () => {
  it('refuses a note write into .mdnotes', async () => {
    // `.mdnotes/` holds settings.json, the organisation sidecar and the bin's
    // index — each written by its own module through its own validated shape.
    // `writeNote` is a general "put this text here" primitive the renderer
    // drives, and `.mdnotes/` is skipped by both `ignored()` and the watcher, so
    // a write into it is invisible in the tree and raises no change event.
    await expect(writeNote('.mdnotes/workspace.json', '{}')).rejects.toThrow(/belongs to the app/)
  })

  it('still allows an ordinary dotfile elsewhere in the vault', async () => {
    await writeNote('.hidden.md', 'fine')
    expect(await read('.hidden.md')).toBe('fine')
  })
})

describe('createFolder and createNote', () => {
  it('keeps a folder inside the vault when the name is an ARRAY, not a string', async () => {
    // Reachable over IPC: structured clone carries an array across the bridge
    // intact, and `for (const ch of raw)` over one yields whole ELEMENTS, so
    // `FORBIDDEN.has('../../evil')` was false and every separator survived
    // `sanitizeFilename`. The mkdir then landed outside the vault. The type
    // annotation was the only thing saying this couldn't happen.
    const rel = await createFolder('', ['../../pwned'] as unknown as string)
    // The dots are not the problem and must not be "fixed" — `..-..-pwned` is a
    // perfectly legal folder name. What matters is that no SEPARATOR survived,
    // so the result is one segment inside the vault rather than a path out of it.
    // (Its `_` is the leading-dot rule, bug scan 2026-12-11 item 13: a dot-name is hidden.)
    expect(path.isAbsolute(rel)).toBe(false)
    expect(rel).toBe('_..-..-pwned')
    expect(rel.split(/[/\\]/)).toHaveLength(1)
    expect(await exists(path.join(path.dirname(root), 'pwned'))).toBe(false)
    expect(await exists(path.join(root, rel))).toBe(true)
  })

  it('sanitises a separator in a note name rather than treating it as a folder', async () => {
    const rel = await createNote('', 'a/b')
    expect(rel).toBe('a-b.md')
  })
})

describe('the recovery net', () => {
  it('refuses a held-item name that resolves to the vault root', async () => {
    // The critical one. `heldPath` interpolates `name` into a path, the boundary
    // lets the vault root through by design (listTree needs it), and
    // `purgeRecoveryItem` is the app's only hard `fs.rm` — recursive, force, and
    // NOT to the OS trash. It ran unattended from the launch sweep, so a
    // recovery record named "/../../.." deleted every note the user had.
    await writeNote('keepme.md', 'precious')
    await expect(purgeRecoveryItem('x', '/../../..')).rejects.toThrow()
    expect(await read('keepme.md')).toBe('precious')
    expect(await exists(root)).toBe(true)
  })

  it('refuses a held-item name aimed at an ordinary note', async () => {
    await fs.mkdir(path.join(root, 'Notes'), { recursive: true })
    await writeNote('Notes/essay.md', 'months of work')
    await expect(purgeRecoveryItem('x', '/../../../Notes')).rejects.toThrow()
    expect(await read('Notes/essay.md')).toBe('months of work')
  })

  it('still purges a genuine recovery file', async () => {
    // The control: the guard must not break the feature it protects.
    const held = path.join(root, RECOVERY_DIR, 'abc123-old.md')
    await fs.mkdir(path.dirname(held), { recursive: true })
    await fs.writeFile(held, 'expired', 'utf8')
    await purgeRecoveryItem('abc123', 'old.md')
    expect(await exists(held)).toBe(false)
  })
})

describe('isSafeHeldSegment', () => {
  it('accepts the filenames people actually have', () => {
    for (const name of ['note.md', 'My Essay (2).md', 'Ünïcödé.md', '..todo.md', 'a.b.c.md']) {
      expect(isSafeHeldSegment(name)).toBe(true)
    }
  })

  it('rejects anything that would leave the holding folder', () => {
    for (const name of ['/../../..', '..', '.', 'a/b', `a${String.fromCharCode(92)}b`, '']) {
      expect(isSafeHeldSegment(name)).toBe(false)
    }
  })

  it('throws from heldPath rather than building the path anyway', () => {
    expect(() => heldPath(RECOVERY_DIR, 'x', '/../../..')).toThrow(/Unsafe held-item path/)
    expect(heldPath(RECOVERY_DIR, 'x', 'note.md')).toBe(`${RECOVERY_DIR}/x-note.md`)
  })
})

describe('the ordinary paths still work', () => {
  it('lists a tree and bins an entry without tripping any of the new guards', async () => {
    await writeNote('one.md', 'a')
    await createFolder('', 'Folder')
    await writeNote('Folder/two.md', 'b')
    const tree = await listTree()
    expect(tree.map((n) => n.name).sort()).toEqual(['Folder', 'one.md'])
    const { id, type } = await trashEntry('one.md')
    expect(type).toBe('file')
    expect(await exists(path.join(root, 'one.md'))).toBe(false)
    expect(await exists(path.join(root, '.mdnotes/trash', `${id}-one.md`))).toBe(true)
  })
})

describe('which notes mention a folder (who might link into it)', () => {
  it('finds notes by any of the strings, anywhere in the vault, and only those', async () => {
    await createFolder('', 'Notes')
    await createFolder('Notes', 'Photos')
    await writeNote('Notes/A.md', '![](../Photos/pic.png)')
    await writeNote('Notes/B.md', 'nothing relevant')
    await writeNote('C.md', '[Slides](My%20Photos/s.pdf)')
    await writeNote('Notes/Photos/Inside.md', 'a note inside it')
    expect(await notesMentioning(['Photos'])).toEqual(['C.md', 'Notes/A.md'])
    expect(await notesMentioning(['My%20Photos', 'nothing'])).toEqual(['C.md', 'Notes/B.md'])
  })

  it('returns nothing for no needles, an empty one, or a string that is nowhere', async () => {
    await writeNote('A.md', 'text')
    expect(await notesMentioning([])).toEqual([])
    expect(await notesMentioning([''])).toEqual([])
    expect(await notesMentioning(['zzz'])).toEqual([])
  })

  it('does not read the config folder or the bin', async () => {
    await writeNote('A.md', 'Photos')
    await fs.mkdir(path.join(root, '.mdnotes', 'trash'), { recursive: true })
    await fs.writeFile(path.join(root, '.mdnotes', 'trash', 'old.md'), 'Photos', 'utf8')
    expect(await notesMentioning(['Photos'])).toEqual(['A.md'])
  })
})

// The archive's way in, and Put back's way out (2026-10-08). Against the real
// disk for the same reason as the rest of this file: "the folder is made",
// "a taken name gets (2)" and "a folder can't go inside itself" are things the
// file system decides, not the code.
describe('moveEntryInto', () => {
  it('makes the folder it moves into when that folder is not there yet', async () => {
    await fs.mkdir(path.join(root, 'Revision/Physics'), { recursive: true })
    await fs.writeFile(path.join(root, 'Revision/Physics/Waves.md'), 'waves', 'utf8')
    expect(await moveEntryInto('Revision/Physics/Waves.md', 'Archive')).toBe('Archive/Waves.md')
    expect(await read('Archive/Waves.md')).toBe('waves')
    expect(await exists(path.join(root, 'Revision/Physics/Waves.md'))).toBe(false)
  })

  it('gives a name already taken there a (2), rather than refusing or overwriting', async () => {
    await fs.mkdir(path.join(root, 'A'))
    await fs.mkdir(path.join(root, 'Archive'))
    await fs.writeFile(path.join(root, 'A/Notes.md'), 'new', 'utf8')
    await fs.writeFile(path.join(root, 'Archive/Notes.md'), 'old', 'utf8')
    expect(await moveEntryInto('A/Notes.md', 'Archive')).toBe('Archive/Notes (2).md')
    expect(await read('Archive/Notes.md')).toBe('old')
    expect(await read('Archive/Notes (2).md')).toBe('new')
  })

  it('moves a whole folder, and treats the dots in a folder name as part of the name', async () => {
    await fs.mkdir(path.join(root, 'A/Term 1.2'), { recursive: true })
    await fs.mkdir(path.join(root, 'Archive/Term 1.2'), { recursive: true })
    await fs.writeFile(path.join(root, 'A/Term 1.2/x.md'), 'x', 'utf8')
    expect(await moveEntryInto('A/Term 1.2', 'Archive')).toBe('Archive/Term 1.2 (2)')
    expect(await read('Archive/Term 1.2 (2)/x.md')).toBe('x')
  })

  it('puts back into a folder that has since gone, making it again', async () => {
    await fs.mkdir(path.join(root, 'Archive'))
    await fs.writeFile(path.join(root, 'Archive/Waves.md'), 'w', 'utf8')
    expect(await moveEntryInto('Archive/Waves.md', 'Revision/Physics')).toBe('Revision/Physics/Waves.md')
  })

  it('leaves an entry where it is when it is already in that folder', async () => {
    await fs.mkdir(path.join(root, 'Archive'))
    await fs.writeFile(path.join(root, 'Archive/Waves.md'), 'w', 'utf8')
    expect(await moveEntryInto('Archive/Waves.md', 'Archive')).toBe('Archive/Waves.md')
  })

  it('refuses to move a folder inside itself', async () => {
    await fs.mkdir(path.join(root, 'A/B'), { recursive: true })
    await expect(moveEntryInto('A', 'A/B')).rejects.toThrow()
    await expect(moveEntryInto('A', 'A')).rejects.toThrow()
    expect(await exists(path.join(root, 'A/B'))).toBe(true)
  })

  it('refuses the vault itself, the config folder, and anywhere outside the vault', async () => {
    await fs.writeFile(path.join(root, 'n.md'), 'n', 'utf8')
    await expect(moveEntryInto('', 'Archive')).rejects.toThrow()
    await expect(moveEntryInto('n.md', '.mdnotes')).rejects.toThrow()
    await expect(moveEntryInto('n.md', '../outside')).rejects.toThrow()
    expect(await read('n.md')).toBe('n')
  })
})

// Windows refuses to rename a folder while the app's own watcher holds a handle on
// a folder inside it. The rename lets the watcher go after its first refusal, tries
// again at once, then lets it start again (found 2026-10-09; same in v1.4.1).
describe('renameWithRetry and the folder watcher', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    setWatcherRelease(null)
  })
  const eperm = (): NodeJS.ErrnoException => Object.assign(new Error('EPERM'), { code: 'EPERM' })

  it('releases the watcher once when a FOLDER is refused, retries, and resumes it', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdnotes-ren-'))
    try {
      await fs.mkdir(path.join(dir, 'a', 'b'), { recursive: true })
      const real = fs.rename.bind(fs)
      let calls = 0
      vi.spyOn(fs, 'rename').mockImplementation(async (a, b) => {
        if (calls++ === 0) throw eperm()
        return real(a, b)
      })
      const resume = vi.fn()
      const release = vi.fn(async () => resume)
      setWatcherRelease(release)
      await renameWithRetry(path.join(dir, 'a'), path.join(dir, 'c'))
      expect(release).toHaveBeenCalledTimes(1)
      expect(resume).toHaveBeenCalledTimes(1)
      expect((await fs.stat(path.join(dir, 'c', 'b'))).isDirectory()).toBe(true)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('says a read-only file is read-only, rather than blaming another program', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdnotes-ren-'))
    const target = path.join(dir, 'locked.md')
    try {
      await fs.writeFile(path.join(dir, 'n.md'), 'x')
      await fs.writeFile(target, 'y')
      await fs.chmod(target, 0o444)
      vi.spyOn(fs, 'rename').mockRejectedValue(eperm())
      await expect(renameWithRetry(path.join(dir, 'n.md'), target, 2)).rejects.toThrow(/read-only/)
    } finally {
      await fs.chmod(target, 0o644).catch(() => {})
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('does not touch the watcher for a FILE, and resumes it if the rename still fails', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdnotes-ren-'))
    try {
      await fs.writeFile(path.join(dir, 'n.md'), 'x')
      vi.spyOn(fs, 'rename').mockRejectedValue(eperm())
      const release = vi.fn(async () => () => {})
      setWatcherRelease(release)
      await expect(renameWithRetry(path.join(dir, 'n.md'), path.join(dir, 'm.md'), 2)).rejects.toThrow(
        /Something else has it open/
      )
      expect(release).not.toHaveBeenCalled()

      await fs.mkdir(path.join(dir, 'f'))
      const resume = vi.fn()
      setWatcherRelease(async () => resume)
      await expect(renameWithRetry(path.join(dir, 'f'), path.join(dir, 'g'), 2)).rejects.toThrow()
      expect(resume).toHaveBeenCalledTimes(1)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})

// Security test, 2026-11-27: the window can no longer bin, move or rename the app's own folder, and the link
// scanner reads a note only after following its shortcuts.
describe('the app folder and shortcuts (security test 2026-11-27)', () => {
  it('refuses to bin, move or rename anything in .mdnotes', async () => {
    await fs.mkdir(path.join(root, '.mdnotes', 'versions'), { recursive: true })
    await fs.mkdir(path.join(root, 'Folder'))
    await expect(trashEntry('.mdnotes/versions')).rejects.toThrow(/belongs to the app/)
    await expect(moveEntryInto('.mdnotes/versions', 'Folder')).rejects.toThrow(/belongs to the app/)
    await expect(renameEntry('.mdnotes/versions', 'gone')).rejects.toThrow(/belongs to the app/)
    await expect(renameEntry('Folder', '.mdnotes/Folder')).rejects.toThrow(/belongs to the app/)
    expect(await exists(path.join(root, '.mdnotes', 'versions'))).toBe(true)
    // An ordinary folder still goes to the bin.
    await expect(trashEntry('Folder')).resolves.toMatchObject({ type: 'dir' })
  })

  // Windows only: 'a:b.png' there writes a hidden stream inside a file called 'a', not a picture.
  it.runIf(process.platform === 'win32')('refuses a colon in a picture name on Windows', async () => {
    await expect(writeAsset('pics/a:b.png', Buffer.from('x'))).rejects.toThrow(/colon/)
    expect(await exists(path.join(root, 'pics', 'a'))).toBe(false)
    await expect(writeAsset('pics/ab.png', Buffer.from('x'))).resolves.toBeUndefined()
  })

  it('scanLinks skips a note that is a shortcut to a file outside the vault', async (ctx) => {
    if (!CAN_SYMLINK) ctx.skip(NO_SYMLINK_REASON)
    await fs.writeFile(path.join(outside, 'secret.md'), '# Private heading\n[[Bank details]]', 'utf8')
    symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'link.md'))
    await writeNote('real.md', '# Mine\n[[Other]]')
    const rows = await scanLinks(['link.md', 'real.md', '../escape.md'])
    expect(rows.map((r) => r.path)).toEqual(['real.md'])
    expect(rows[0].headings?.length).toBe(1)
  })
})
