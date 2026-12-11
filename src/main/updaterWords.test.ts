import { afterAll, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import os from 'node:os'
import path from 'node:path'

// Bug scan 2026-12-11, item 19: the update screen showed raw error text (a disk-full code; on Windows
// and Linux, a whole stack trace while a release was still being published), and on a Mac a
// downloaded update deleted from Downloads left Settings on "ready" for good.
const au = Object.assign(new EventEmitter(), { checkForUpdates: vi.fn(async () => undefined) })
vi.mock('electron-updater', () => ({ default: { autoUpdater: au } }))
const shown: string[] = []
vi.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '1.0.0' },
  BrowserWindow: { getAllWindows: () => [] },
  shell: { showItemInFolder: (p: string) => shown.push(p) }
}))
vi.mock('./config', () => ({ getUpdatePrefs: async () => ({ autoUpdate: true }), saveUpdatePrefs: async () => {} }))
const gone = path.join(os.tmpdir(), `never-there-${process.pid}`, 'Notealise-9.9.9.dmg')
vi.mock('./macUpdate', () => ({
  checkMacUpdate: async () => ({ version: '9.9.9', dmgUrl: 'https://github.com/x/y/releases/download/v9.9.9/Notealise.dmg' }),
  downloadMacDmg: async () => gone
}))
const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
Object.defineProperty(process, 'platform', { value: 'darwin' })
afterAll(() => Object.defineProperty(process, 'platform', platform))

const { checkNow, currentStatus, downloadUpdate, plainUpdateError, revealUpdate } = await import('./updater')

it('says a full disk and a release still being published in words', () => {
  const full = Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })
  expect(plainUpdateError(full, true)).toBe('Couldn’t download the update: there isn’t enough free space on this computer')
  const building = new Error('Cannot find latest.yml in the latest release artifacts (https://github.com/…/latest.yml): HttpError: 404\n    at ElectronHttpExecutor.handleResponse (…)\n    at …')
  expect(plainUpdateError(building)).toBe('the newest version is still being published — try again in a few minutes')
  expect(plainUpdateError(new Error('first line\nstack line'))).toBe('first line')
})

it('a downloaded update deleted from Downloads is offered again, not left on "ready"', async () => {
  await checkNow()
  await downloadUpdate()
  expect(currentStatus()).toMatchObject({ state: 'ready', filePath: gone })
  await checkNow()
  expect(currentStatus().state).toBe('available')
  await downloadUpdate()
  await revealUpdate() // Show in Finder with the file gone
  expect(shown).toEqual([])
  expect(currentStatus().state).toBe('available')
})
