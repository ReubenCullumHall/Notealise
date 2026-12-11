import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// A computer's own file in .mdnotes/sync that is THERE but held at launch (OneDrive or antivirus has it,
// or it is cloud-only while offline) was read as "no file": this computer's looks and Bin rows were then
// written over, and an unreadable file from the other computer reset every space's look on both
// (bug scan 2026-12-11, items 1 and 2). chmod 000 stands in for the hold — on Windows it only sets
// "read-only", so these run on a Mac or Linux; the Windows hand check is OneDrive holding the file.

const userData = path.join(os.tmpdir(), `notealise-syncheld-test-${process.pid}`)
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

const { setVaultRoot } = await import('./vault')
const { getSettingsForWindow, setSettings, settingsHeld } = await import('./settings')
const { getWorkspace, resetWorkspaceForVaultSwitch, trashEntries, updateEntries } = await import('./workspace')
const { reconcileSpaces, withSpacePatch } = await import('../shared/settings')
const sync = await import('./syncFiles')

let root = ''
const md = (n: string): string => path.join(root, '.mdnotes', n)
const readJson = async (n: string): Promise<Record<string, any>> => JSON.parse(await fs.readFile(md(n), 'utf8'))
const themeOf = (f: Record<string, any>, folder: string): string | undefined =>
  f.spaces.find((s: { folder: string }) => s.folder === folder)?.theme
const until = async (check: () => Promise<void>): Promise<void> => {
  const end = Date.now() + 5000
  for (;;) {
    try {
      return await check()
    } catch (e) {
      if (Date.now() > end) throw e
      await new Promise((r) => setTimeout(r, 50))
    }
  }
}
/** Quit and open the app again: nothing kept in main. */
const relaunch = async (): Promise<void> => {
  await resetWorkspaceForVaultSwitch()
  sync.resetSyncForTests()
  setVaultRoot(root)
}

beforeEach(async () => {
  await fs.mkdir(userData, { recursive: true })
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'mdnotes-syncheld-'))
  for (const d of ['Maths', 'Physics', '.mdnotes/sync']) await fs.mkdir(path.join(root, d), { recursive: true })
  await fs.writeFile(
    md('settings.json'),
    JSON.stringify({ spaces: [{ folder: 'Maths', theme: 'dark' }, { folder: 'Physics', theme: 'dark' }], activeSpaceFolder: 'Maths' })
  )
  await relaunch()
})
afterEach(async () => {
  for (const f of await fs.readdir(md('sync')).catch(() => [] as string[])) await fs.chmod(path.join(md('sync'), f), 0o644).catch(() => {})
  await fs.rm(root, { recursive: true, force: true })
})

describe.skipIf(process.platform === 'win32')('a computer’s sync file held at launch', () => {
  it('this computer’s own settings file: saves wait, and the look changed here last session is kept', async () => {
    await setSettings(withSpacePatch(await getSettingsForWindow(), 'Physics', { theme: 'light' }))
    // The other computer, on this version, changes something — so there are leaves besides ours.
    const other = 'bbbbbbbbbbbb'
    await fs.writeFile(
      md(`sync/${other}.settings.json`),
      JSON.stringify({ v: 1, device: other, leaves: [['["k:dateFormat"]', { t: Date.now(), d: other, v: 'ymd' }]] })
    )
    const ownFile = md(`sync/${await sync.deviceId()}.settings.json`)
    await relaunch()
    await fs.chmod(ownFile, 0o000)
    await getSettingsForWindow()
    expect(settingsHeld()).toBe(true)
    await expect(setSettings({ numberFormat: 'comma' })).rejects.toThrow()
    await fs.chmod(ownFile, 0o644) // released
    await getSettingsForWindow() // the window's next try
    expect(settingsHeld()).toBe(false)
    await setSettings({ numberFormat: 'comma' })
    const file = await readJson('settings.json')
    expect(themeOf(file, 'Physics')).toBe('light')
    expect(file.dateFormat).toBe('ymd')
  })

  it('the other computer’s settings file: binding the spaces at launch doesn’t reset their looks', async () => {
    // The other computer moved to this version first: its file has every look. This one has made one
    // change of its own since, so it has a file too.
    const other = 'aaaaaaaaaaaa'
    const t0 = Date.now() - 86_400_000
    const leaves = [
      ['["k:spaces","o:"]', { t: t0, d: '', v: ['Maths', 'Physics'] }],
      ['["k:spaces","i:Maths","x:"]', { t: t0, d: '', v: true }],
      ['["k:spaces","i:Maths","k:folder"]', { t: t0, d: '', v: 'Maths' }],
      ['["k:spaces","i:Maths","k:theme"]', { t: t0, d: '', v: 'black' }],
      ['["k:spaces","i:Physics","x:"]', { t: t0, d: '', v: true }],
      ['["k:spaces","i:Physics","k:folder"]', { t: t0, d: '', v: 'Physics' }],
      ['["k:spaces","i:Physics","k:theme"]', { t: t0, d: '', v: 'slate' }],
      ['["k:activeSpaceFolder"]', { t: t0, d: '', v: 'Maths' }]
    ]
    const otherFile = md(`sync/${other}.settings.json`)
    await fs.writeFile(otherFile, JSON.stringify({ v: 1, device: other, leaves }))
    const me = await sync.deviceId()
    await fs.writeFile(
      md(`sync/${me}.settings.json`),
      JSON.stringify({ v: 1, device: me, leaves: [['["k:dateFormat"]', { t: t0 + 1000, d: me, v: 'ymd' }]] })
    )
    await fs.writeFile(
      md('settings.json'),
      JSON.stringify(sync.withMark({ spaces: [{ folder: 'Maths', theme: 'black' }, { folder: 'Physics', theme: 'slate' }], activeSpaceFolder: 'Maths', dateFormat: 'ymd' }))
    )
    await relaunch()
    await fs.chmod(otherFile, 0o000)
    const shown = await getSettingsForWindow()
    const bind = reconcileSpaces(shown, ['Maths', 'Physics']) // the launch binding spaces to folders
    if (bind) await setSettings(bind).catch(() => {})
    await fs.chmod(otherFile, 0o644)
    const s = await getSettingsForWindow()
    expect(s.spaces.map((x) => x.theme)).toEqual(['black', 'slate'])
  })

  it('this computer’s own Bin list file: a note binned here last session stays in the Bin', async () => {
    await fs.writeFile(md('workspace.json'), JSON.stringify({ entries: {}, trash: [], recovery: [] }))
    await fs.writeFile(path.join(root, 'Maths', 'A.md'), 'a')
    await getWorkspace()
    await trashEntries(['Maths/A.md'])
    const other = 'bbbbbbbbbbbb'
    await fs.writeFile(
      md(`sync/${other}.workspace.json`),
      JSON.stringify({ v: 1, device: other, leaves: [['["k:entries","k:Physics/X.md","k:pinned"]', { t: Date.now(), d: other, v: true }]] })
    )
    const ownFile = md(`sync/${await sync.deviceId()}.workspace.json`)
    await relaunch()
    await fs.chmod(ownFile, 0o000)
    const ws = await getWorkspace()
    expect(ws.trash.map((t) => t.from)).toEqual(['Maths/A.md'])
    await fs.chmod(ownFile, 0o644)
    await updateEntries(['Maths/B.md'], { pinned: true })
    await until(async () => {
      const after = await readJson('workspace.json')
      expect(after.entries['Maths/B.md']?.pinned).toBe(true)
      expect(after.trash.map((t: { from: string }) => t.from)).toEqual(['Maths/A.md'])
    })
  })
})
