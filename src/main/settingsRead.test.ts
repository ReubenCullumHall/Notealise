import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userData = path.join(os.tmpdir(), `notealise-settings-test-${process.pid}`)
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

const { setVaultRoot } = await import('./vault')
const { getSettings, getSettingsForWindow, setSettings, settingsHeld } = await import('./settings')

// Bug scan 2026-11-19, item 7: a settings.json that EXISTS but can't be read for a
// moment (OneDrive or antivirus holding it, a cloud copy not downloaded yet) was
// read as "no settings", and the next save wrote the defaults over every space's look.
// chmod 000 makes a file unreadable on a Mac or Linux only — on Windows it just sets
// "read-only", which still reads. The Windows pass checks this with the file held
// open by another program instead (docs/bug-scan-2026-11-19.md, "Windows checks").
describe.skipIf(process.platform === 'win32')('a settings.json that cannot be read', () => {
  let root = ''
  const file = (): string => path.join(root, '.mdnotes', 'settings.json')

  beforeEach(async () => {
    await fs.mkdir(userData, { recursive: true })
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'mdnotes-settings-'))
    await fs.mkdir(path.join(root, '.mdnotes'), { recursive: true })
    setVaultRoot(root)
    await setSettings({ dateFormat: 'ymd' })
  })
  afterEach(async () => {
    await fs.chmod(file(), 0o644).catch(() => {})
    await fs.rm(root, { recursive: true, force: true })
  })

  it('a save is refused rather than writing the defaults over it', async () => {
    const before = await fs.readFile(file(), 'utf8')
    await fs.chmod(file(), 0o000)
    await expect(setSettings({ numberFormat: 'comma' })).rejects.toThrow()
    await fs.chmod(file(), 0o644)
    expect(await fs.readFile(file(), 'utf8')).toBe(before)
  })

  it('a plain read still answers (the defaults), so the app opens', async () => {
    await fs.chmod(file(), 0o000)
    await expect(getSettings()).resolves.toBeTruthy()
  })

  it('a save goes through once the file can be read again', async () => {
    await fs.chmod(file(), 0o000)
    setTimeout(() => void fs.chmod(file(), 0o644), 120)
    const s = await setSettings({ numberFormat: 'comma' })
    expect(s.dateFormat).toBe('ymd')
  })
  // Bug scan 2026-12-07, item 3: held at LAUNCH, the window got stand-ins; by the time it bound
  // the spaces to their folders the file read again, and the stand-in spaces went over it.
  it('a window handed stand-ins can save nothing until it has read the real file', async () => {
    await fs.chmod(file(), 0o000)
    await getSettingsForWindow()
    expect(settingsHeld()).toBe(true)
    await fs.chmod(file(), 0o644)
    const before = await fs.readFile(file(), 'utf8')
    await expect(setSettings({ spaces: [] })).rejects.toThrow(/couldn.t be read yet/)
    await getSettings() // main's own read doesn't count: the window still has stand-ins
    expect(settingsHeld()).toBe(true)
    expect(await fs.readFile(file(), 'utf8')).toBe(before)
    const real = await getSettingsForWindow()
    expect(settingsHeld()).toBe(false)
    expect(real.dateFormat).toBe('ymd')
    await expect(setSettings({ numberFormat: 'comma' })).resolves.toMatchObject({ dateFormat: 'ymd', numberFormat: 'comma' })
  })
})

// Bug scan 2026-12-07, item 6: one notes folder on two computers, one not yet updated — any
// save there (even a space switch) rewrote the whole file and dropped what the newer version
// had added. Settings this version doesn't know are now written back as they were.
describe('settings a newer copy of the app added', () => {
  let root = ''
  const file = (): string => path.join(root, '.mdnotes', 'settings.json')
  beforeEach(async () => {
    await fs.mkdir(userData, { recursive: true })
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'mdnotes-settings-'))
    await fs.mkdir(path.join(root, 'Biology'), { recursive: true })
    await fs.mkdir(path.join(root, '.mdnotes'), { recursive: true })
    setVaultRoot(root)
  })
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  it('survive a save made by this one — at the top, on a space and on the archive', async () => {
    await setSettings({ dateFormat: 'ymd' })
    const written = JSON.parse(await fs.readFile(file(), 'utf8'))
    written.futureAppWide = { on: true }
    written.spaces[0].futureSpaceThing = 'kept'
    written.archive.futureArchiveThing = 3
    await fs.writeFile(file(), JSON.stringify(written))

    await setSettings({ numberFormat: 'comma' })
    const after = JSON.parse(await fs.readFile(file(), 'utf8'))
    expect(after.futureAppWide).toEqual({ on: true })
    expect(after.spaces[0].futureSpaceThing).toBe('kept')
    expect(after.archive.futureArchiveThing).toBe(3)
    expect(after.numberFormat).toBe('comma')
    expect(after.dateFormat).toBe('ymd')
    // ...and they never reach the app's own idea of the settings
    expect((await getSettings()) as unknown as Record<string, unknown>).not.toHaveProperty('futureAppWide')
  })

  it('a setting this version knows always takes this version’s value, and old migrated keys go', async () => {
    await setSettings({ dateFormat: 'ymd' })
    const written = JSON.parse(await fs.readFile(file(), 'utf8'))
    written.lastNotePath = 'Old.md'
    written.showPath = true
    await fs.writeFile(file(), JSON.stringify(written))
    await setSettings({ dateFormat: 'dmy' })
    const after = JSON.parse(await fs.readFile(file(), 'utf8'))
    expect(after.dateFormat).toBe('dmy')
    expect(after).not.toHaveProperty('lastNotePath')
    expect(after).not.toHaveProperty('showPath')
  })
})
