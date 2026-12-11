import { afterEach, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Settings → Extra features → More accurate transcription. When the download couldn't even start (its
// file couldn't be made), it stayed "busy" until the app was restarted (bug scan 2026-12-11, item 19).

const userData = mkdtempSync(path.join(os.tmpdir(), 'notealise-accurate-'))
vi.mock('electron', () => ({ app: { getPath: () => userData } }))
const { accurateDownload, accuratePath } = await import('./transcribeAccurate')
afterEach(() => rmSync(userData, { recursive: true, force: true }))

it('a download that can’t make its file says why, and the next try is not "busy"', async () => {
  mkdirSync(`${accuratePath()}.part`, { recursive: true }) // a folder where the file goes: it can't be opened
  const sender = { isDestroyed: () => true, send: () => {} } as never
  const first = await accurateDownload(sender)
  expect(first.ok).toBe(false)
  const again = await accurateDownload(sender)
  expect(again).not.toEqual({ ok: false, reason: 'busy' })
})
