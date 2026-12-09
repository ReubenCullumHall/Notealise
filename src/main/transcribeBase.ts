// The Base file — downloaded the first time someone transcribes (Reuben, 2026-11-26: "do 1"),
// no longer built into every download. It was ~57 MB of each installer (Mac ~134 → ~80 MB).
// This undoes the 2026-11-04 "built in, no download" choice, on purpose: the first Transcribe
// now needs the internet once; after that it works offline as before.
//
// Rules, each with a reason (the same as transcribeAccurate.ts, the Turbo download):
// - Only when a person presses Transcribe — nothing is fetched on its own, never at launch.
// - The ONE pinned address, and the file checked against its SHA-256 (the same pin as
//   tools/whisper/build.sh) before it is used: a damaged or swapped file is thrown away, never run.
// - Into userData/whisper/, beside Turbo — never the vault (a property of this install).
//   Written to a .part file and renamed only once it checks out.
// - Free space is checked first, so a full disk is a message, not a half-file.
// - Nothing about the user's recordings is sent: it is a plain GET of a public file.
// - Kept once downloaded. Fetching 57 MB again every time would cost more than it saves.
//
// A copy that still has the file beside the program (a test copy's build-whisper/, or a package
// built before this change) uses that one and downloads nothing.

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { renameWithRetry } from './vault'

export const BASE = {
  file: 'ggml-base-q5_1.bin',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin',
  sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
  bytes: 59_707_625
} as const

export type BaseFailure = 'offline' | 'no-space' | 'failed' | 'cancelled'

/** No new bytes for this long and the download is given up as stalled. */
const STALL_MS = 30_000
/** Room to leave on the disk beyond the file itself. */
const SPARE_BYTES = 200 * 1024 * 1024

export const downloadedBasePath = (): string => path.join(app.getPath('userData'), 'whisper', BASE.file)

type Spec = { url: string; sha256: string; bytes: number }

async function whole(file: string, bytes: number = BASE.bytes): Promise<boolean> {
  const st = await fs.stat(file).catch(() => null)
  return !!st?.isFile() && st.size === bytes
}

/** The Base file to use: the one beside the program if this copy has it, else the downloaded
 *  one, else null (it has to be downloaded first). Size only for the downloaded one — it was
 *  checked against its fingerprint before it was given its name, and nothing else writes there. */
export async function baseFile(bundled: string): Promise<string | null> {
  if (await fs.stat(bundled).then((s) => s.isFile()).catch(() => false)) return bundled
  const mine = downloadedBasePath()
  return (await whole(mine)) ? mine : null
}

/** Download the Base file into `target`. `onProgress` hears 0–100. Never throws. */
export async function downloadBase(
  target: string,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
  // The outside things it uses, swappable in tests (a test file has its own fingerprint).
  deps: { fetch: typeof fetch; freeBytes: (dir: string) => Promise<number | null>; spec: Spec } = { fetch, freeBytes, spec: BASE }
): Promise<{ ok: true } | { ok: false; reason: BaseFailure }> {
  const spec = deps.spec
  if (await whole(target, spec.bytes)) return { ok: true }
  const dir = path.dirname(target)
  const part = `${target}.part`
  const controller = new AbortController()
  const stop = (): void => controller.abort()
  signal.addEventListener('abort', stop)
  let stall: NodeJS.Timeout | null = null
  let fh: fs.FileHandle | null = null
  try {
    if (signal.aborted) return { ok: false, reason: 'cancelled' }
    await fs.mkdir(dir, { recursive: true })
    const free = await deps.freeBytes(dir)
    if (free !== null && free < spec.bytes + SPARE_BYTES) return { ok: false, reason: 'no-space' }
    fh = await fs.open(part, 'w')
    stall = setTimeout(stop, STALL_MS)
    const res = await fetchTriedTwice(deps.fetch, spec.url, { signal: controller.signal, credentials: 'omit', redirect: 'follow' })
    if (!res.ok || !res.body) return { ok: false, reason: 'failed' }
    const declared = Number(res.headers.get('content-length') ?? spec.bytes)
    if (declared !== spec.bytes) return { ok: false, reason: 'failed' }
    const hash = createHash('sha256')
    let received = 0
    let shown = -1
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      received += chunk.byteLength
      if (received > spec.bytes) return { ok: false, reason: 'failed' }
      hash.update(chunk)
      await fh.write(chunk)
      clearTimeout(stall)
      stall = setTimeout(stop, STALL_MS)
      const p = Math.floor((received / spec.bytes) * 100)
      if (p !== shown) onProgress((shown = p))
    }
    await fh.sync()
    await fh.close()
    fh = null
    if (received !== spec.bytes || hash.digest('hex') !== spec.sha256) return { ok: false, reason: 'failed' }
    // Through the retries every rename here takes: Windows Defender or a sync app can hold a
    // brand-new file for a moment, and a plain rename then threw away a whole checked download.
    // Its last refusal is a plain message, not the disk's own error: answered here.
    if (!(await renameWithRetry(part, target).then(() => true, () => false))) return { ok: false, reason: 'failed' }
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: signal.aborted ? 'cancelled' : downloadFailure(e) }
  } finally {
    if (stall) clearTimeout(stall)
    signal.removeEventListener('abort', stop)
    await fh?.close().catch(() => {})
    await fs.rm(part, { force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}

/** How long a dropped connection waits before its one more try (fetchTriedTwice). */
export const RETRY_MS = 1000

/** fetch, and once more a second later if the connection was dropped before anything came back.
 *  The download site sometimes resets a connection as it opens (seen on the PC in the Windows pass
 *  2026-12-09, outside the app too); the first Transcribe then said "Check you're online" to someone
 *  who was. Only that: a refusal from the disk, a Cancel and a stall are not tried again here. */
export async function fetchTriedTwice(fetcher: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetcher(url, init)
  } catch (e) {
    if (init.signal?.aborted || downloadFailure(e) !== 'offline') throw e
    await new Promise((r) => setTimeout(r, RETRY_MS))
    if (init.signal?.aborted) throw e
    return await fetcher(url, init)
  }
}

/** Why a download stopped, for the message: the disk's own errors (they name the call that
 *  failed — `syscall`) are not the internet's. A full disk read "Check you're online" until bug
 *  scan 2026-12-07, item 11. A stalled or dropped connection has no `syscall`: offline. */
export function downloadFailure(e: unknown): 'offline' | 'no-space' | 'failed' {
  const err = e as NodeJS.ErrnoException | null
  if (err?.code === 'ENOSPC') return 'no-space'
  if (err && typeof err === 'object' && 'syscall' in err) return 'failed'
  return 'offline'
}

async function freeBytes(dir: string): Promise<number | null> {
  const st = await fs.statfs(dir).catch(() => null)
  return st ? st.bavail * st.bsize : null
}
