import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// The other computer on an OLDER version (before 1.8.0) writes settings.json / workspace.json whole. When
// its copy landed while this computer was part-way through a save — after the read, before the replace —
// the save wrote over it and that computer's change was gone for good: a Bin row, seen on a busy Windows PC
// (sharedFiles.test.ts "many quick changes…", 2026-12-12). A slow disk only widens the gap, so here the
// other computer writes at exactly that moment, every time: just after this computer's own sync file is
// written, which is between the two.

const userData = path.join(os.tmpdir(), `notealise-midsave-test-${process.pid}`)
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

/** Run once, inside the next save, between its read and its replace. */
let duringSave: (() => Promise<void>) | null = null
vi.mock('./syncFiles', async (importOriginal) => {
  const real = await importOriginal<typeof import('./syncFiles')>()
  return {
    ...real,
    writeMine: async (...a: Parameters<typeof real.writeMine>): Promise<void> => {
      await real.writeMine(...a)
      const f = duringSave
      duringSave = null
      if (f) await f()
    }
  }
})

const { setVaultRoot } = await import('./vault')
const { getSettingsForWindow, setSettings } = await import('./settings')
const { getWorkspace, resetWorkspaceForVaultSwitch, updateEntries } = await import('./workspace')
const { withSpacePatch } = await import('../shared/settings')

let root = ''
const mdnotes = (name: string): string => path.join(root, '.mdnotes', name)
const readJson = async (name: string): Promise<Record<string, any>> => JSON.parse(await fs.readFile(mdnotes(name), 'utf8'))
/** The older version: read the file, change it, write it back whole. */
const olderVersion = async (name: string, change: (f: Record<string, any>) => void): Promise<void> => {
  const f = await readJson(name)
  change(f)
  await fs.writeFile(mdnotes(name), JSON.stringify(f, null, 2))
}
const space = (f: Record<string, any>, folder: string): Record<string, any> =>
  f.spaces.find((s: { folder: string }) => s.folder === folder)
const binRow = (id: string, name: string): Record<string, unknown> => ({
  id,
  from: `Maths/${name}`,
  name,
  type: 'file',
  deletedAt: 1765300000000
})
const until = async (check: () => Promise<void>): Promise<void> => {
  const end = Date.now() + 4000
  for (;;) {
    try {
      return await check()
    } catch (e) {
      if (Date.now() > end) throw e
      await new Promise((r) => setTimeout(r, 50))
    }
  }
}

beforeEach(async () => {
  await fs.mkdir(userData, { recursive: true })
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'mdnotes-midsave-'))
  for (const d of ['Maths', 'Physics', '.mdnotes']) await fs.mkdir(path.join(root, d), { recursive: true })
  await fs.writeFile(
    mdnotes('settings.json'),
    JSON.stringify({ spaces: [{ folder: 'Maths', theme: 'dark' }, { folder: 'Physics', theme: 'dark' }], activeSpaceFolder: 'Maths' })
  )
  await resetWorkspaceForVaultSwitch()
  setVaultRoot(root)
  duringSave = null
})
afterEach(async () => {
  duringSave = null
  await fs.rm(root, { recursive: true, force: true })
})

describe('an older version on the other computer writes the file while a save here is out', () => {
  it('workspace.json: its Bin row and the pin made here both stay', async () => {
    await fs.writeFile(mdnotes('workspace.json'), JSON.stringify({ entries: {}, trash: [], recovery: [] }))
    await getWorkspace()
    await updateEntries(['Maths/A.md'], { pinned: true })
    await until(async () => expect((await readJson('workspace.json')).entries['Maths/A.md']?.pinned).toBe(true))
    let wrote = false
    duringSave = async () => {
      await olderVersion('workspace.json', (f) => f.trash.push(binRow('dddd0001', 'Gone.md')))
      wrote = true
    }
    await updateEntries(['Maths/B.md'], { pinned: true })
    await until(async () => {
      expect(wrote).toBe(true) // the test means something: the write landed inside the save
      const after = await readJson('workspace.json')
      expect(after.trash.map((t: { id: string }) => t.id)).toEqual(['dddd0001'])
      expect(after.entries['Maths/A.md']?.pinned).toBe(true)
      expect(after.entries['Maths/B.md']?.pinned).toBe(true)
    })
    // ...and the next save keeps both too
    await updateEntries(['Maths/C.md'], { pinned: true })
    await until(async () => {
      const after = await readJson('workspace.json')
      expect(after.entries['Maths/C.md']?.pinned).toBe(true)
      expect(after.trash.map((t: { id: string }) => t.id)).toEqual(['dddd0001'])
      expect(after.entries['Maths/B.md']?.pinned).toBe(true)
    })
  })

  it('settings.json: its look for one space and the look picked here for the other both stay', async () => {
    const mine = await getSettingsForWindow()
    let wrote = false
    duringSave = async () => {
      await olderVersion('settings.json', (f) => (space(f, 'Maths').theme = 'slate'))
      wrote = true
    }
    const answer = await setSettings(withSpacePatch(mine, 'Physics', { theme: 'light' }))
    expect(wrote).toBe(true)
    const after = await readJson('settings.json')
    expect(space(after, 'Maths').theme).toBe('slate')
    expect(space(after, 'Physics').theme).toBe('light')
    // the window is handed both
    expect(answer.spaces.find((s) => s.folder === 'Maths')?.theme).toBe('slate')
    // ...and the next save keeps both
    await setSettings({ dateFormat: 'ymd' })
    const later = await readJson('settings.json')
    expect(space(later, 'Maths').theme).toBe('slate')
    expect(space(later, 'Physics').theme).toBe('light')
  })
})
