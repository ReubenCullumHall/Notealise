import { expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// This computer's name in .mdnotes/sync is made once, at the first launch. Two parts of the app asking
// at the same moment each made one, and the computer wrote under two names (bug scan 2026-12-11, item 19).
const userData = mkdtempSync(path.join(os.tmpdir(), 'notealise-device-'))
vi.mock('electron', () => ({ app: { getPath: () => userData } }))
const sync = await import('./syncFiles')

it('two first asks at once get the same name, the one written down', async () => {
  sync.resetSyncForTests()
  const [a, b, c] = await Promise.all([sync.deviceId(), sync.deviceId(), sync.deviceId()])
  expect(new Set([a, b, c]).size).toBe(1)
  expect(readFileSync(path.join(userData, 'device-id'), 'utf8').trim()).toBe(a)
})
