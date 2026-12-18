import { afterAll, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Bug scan 2026-12-07, item 28: quitting mid-download left the download's .part file behind —
// its clean-up is awaited, and at a quit the app has gone before it runs. Stopping must remove
// it there and then.
const home = mkdtempSync(path.join(os.tmpdir(), 'notealise-quitpart-'))
vi.mock('electron', () => ({ app: { getPath: () => home } }))

import { accurateDownload, accuratePath, stopAccurateDownload, ACCURATE } from './transcribeAccurate'

afterAll(() => rmSync(home, { recursive: true, force: true }))

describe('quitting mid-download', () => {
  it('leaves no .part behind the moment it stops', async () => {
    // A download that sends one piece and then waits, as a slow connection does.
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new Uint8Array(64 * 1024))
          init.signal?.addEventListener('abort', () => c.error(new Error('aborted')))
        }
      })
      return new Response(body, { headers: { 'content-length': String(ACCURATE.bytes) } })
    })
    const sender = { isDestroyed: () => false, send: () => {} } as unknown as Electron.WebContents
    const running = accurateDownload(sender)
    const part = `${accuratePath()}.part`
    for (let i = 0; i < 100 && !(existsSync(part) && statSync(part).size > 0); i++) await new Promise((r) => setTimeout(r, 20))
    expect(statSync(part).size).toBeGreaterThan(0)
    stopAccurateDownload()
    expect(existsSync(part)).toBe(false) // before anything else gets to run
    await running
    vi.unstubAllGlobals()
  })
})
