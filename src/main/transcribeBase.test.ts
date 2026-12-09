// The Base file's first-use download (transcribeBase.ts): kept only when whole and matching its
// fingerprint, never leaving a half-file behind, and Cancel / offline / a full disk each answered.

import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let userData = ''
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

const { BASE, baseFile, downloadBase, downloadedBasePath, downloadFailure } = await import('./transcribeBase')

const body = Buffer.from('a stand-in for the Whisper Base file '.repeat(2000))
const spec = { url: 'https://example.test/base.bin', sha256: createHash('sha256').update(body).digest('hex'), bytes: body.length }
const roomy = async (): Promise<number> => 10 * 1024 ** 3

/** A fetch answering with `bytes` in pieces; `onPiece` runs before each piece. */
function fakeFetch(bytes: Buffer, opts: { length?: number; onPiece?: (i: number) => void } = {}): typeof fetch {
  return (async (_url: unknown, init?: RequestInit) => {
    const signal = init?.signal
    async function* pieces(): AsyncGenerator<Uint8Array> {
      for (let i = 0, at = 0; at < bytes.length; i++, at += 8192) {
        opts.onPiece?.(i)
        if (signal?.aborted) throw new Error('aborted')
        yield bytes.subarray(at, at + 8192)
      }
    }
    return { ok: true, body: pieces(), headers: new Headers({ 'content-length': String(opts.length ?? bytes.length) }) } as unknown as Response
  }) as typeof fetch
}

let dir = ''
let target = ''
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'base-test-'))
  userData = dir
  target = path.join(dir, 'whisper', 'base.bin')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const leftovers = (): string[] => (existsSync(path.dirname(target)) ? readdirSync(path.dirname(target)) : [])

describe('downloadBase', () => {
  it('keeps a whole, matching file under its name, and reports progress up to 100', async () => {
    const seen: number[] = []
    const r = await downloadBase(target, new AbortController().signal, (p) => seen.push(p), { fetch: fakeFetch(body), freeBytes: roomy, spec })
    expect(r).toEqual({ ok: true })
    expect(readFileSync(target).equals(body)).toBe(true)
    expect(seen.at(-1)).toBe(100)
    expect(leftovers()).toEqual(['base.bin']) // no .part left
  })

  it('throws away a file whose fingerprint does not match (a damaged or swapped download)', async () => {
    const bad = Buffer.from(body)
    bad[100] ^= 1
    const r = await downloadBase(target, new AbortController().signal, () => {}, { fetch: fakeFetch(bad), freeBytes: roomy, spec })
    expect(r).toEqual({ ok: false, reason: 'failed' })
    expect(leftovers()).toEqual([])
  })

  it('refuses a file of the wrong size before reading it', async () => {
    const r = await downloadBase(target, new AbortController().signal, () => {}, { fetch: fakeFetch(body, { length: 5 }), freeBytes: roomy, spec })
    expect(r).toEqual({ ok: false, reason: 'failed' })
    expect(leftovers()).toEqual([])
  })

  it('Cancel part-way: answers cancelled and leaves nothing behind', async () => {
    const ctl = new AbortController()
    const r = await downloadBase(target, ctl.signal, () => {}, { fetch: fakeFetch(body, { onPiece: (i) => i === 3 && ctl.abort() }), freeBytes: roomy, spec })
    expect(r).toEqual({ ok: false, reason: 'cancelled' })
    expect(leftovers()).toEqual([])
  })

  it('no internet: answers offline', async () => {
    const down = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const r = await downloadBase(target, new AbortController().signal, () => {}, { fetch: down, freeBytes: roomy, spec })
    expect(r).toEqual({ ok: false, reason: 'offline' })
    expect(leftovers()).toEqual([])
  })

  // Windows pass 2026-12-09: the download site sometimes resets a connection as it opens; the
  // first Transcribe then said "Check you're online" to someone who was.
  it('a connection dropped as it opens is tried once more, and the download goes on', async () => {
    let calls = 0
    const ok = fakeFetch(body)
    const flaky = (async (url: string, init?: RequestInit) => {
      if (++calls === 1) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })
      return ok(url, init)
    }) as unknown as typeof fetch
    const r = await downloadBase(target, new AbortController().signal, () => {}, { fetch: flaky, freeBytes: roomy, spec })
    expect(r).toEqual({ ok: true })
    expect(calls).toBe(2)
    expect(readFileSync(target).equals(body)).toBe(true)
  })

  it('only once: dropped twice is offline; Cancel during the wait is cancelled; the disk is not retried', async () => {
    let calls = 0
    const down = (async () => {
      calls++
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect(await downloadBase(target, new AbortController().signal, () => {}, { fetch: down, freeBytes: roomy, spec })).toEqual({ ok: false, reason: 'offline' })
    expect(calls).toBe(2)
    calls = 0
    const ctl = new AbortController()
    setTimeout(() => ctl.abort(), 100)
    expect(await downloadBase(target, ctl.signal, () => {}, { fetch: down, freeBytes: roomy, spec })).toEqual({ ok: false, reason: 'cancelled' })
    expect(calls).toBe(1)
    calls = 0
    const disk = (async () => {
      calls++
      throw Object.assign(new Error('EACCES'), { code: 'EACCES', syscall: 'open' })
    }) as unknown as typeof fetch
    expect(await downloadBase(target, new AbortController().signal, () => {}, { fetch: disk, freeBytes: roomy, spec })).toEqual({ ok: false, reason: 'failed' })
    expect(calls).toBe(1)
    expect(leftovers()).toEqual([])
  })

  // Bug scan 2026-12-07, item 11: every error read "Check you're online" — a disk that filled
  // mid-download, and a finished, checked file Windows held for a moment at the rename (which was
  // then thrown away).
  it('tells the disk apart from the internet', () => {
    const disk = (code: string, syscall: string): Error => Object.assign(new Error(code), { code, syscall })
    expect(downloadFailure(disk('ENOSPC', 'write'))).toBe('no-space')
    expect(downloadFailure(disk('EPERM', 'rename'))).toBe('failed')
    expect(downloadFailure(disk('EACCES', 'open'))).toBe('failed')
    expect(downloadFailure(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }))).toBe('offline')
    expect(downloadFailure(new DOMException('aborted', 'AbortError'))).toBe('offline') // a stall
  })

  it('a rename Windows holds for a moment is tried again, and a lasting one is not "offline"', async () => {
    const real = fsp.rename.bind(fsp)
    let refusals = 2
    const spy = vi.spyOn(fsp, 'rename').mockImplementation(async (a, b) => {
      if (refusals-- > 0) throw Object.assign(new Error('EPERM'), { code: 'EPERM', syscall: 'rename' })
      return real(a, b)
    })
    try {
      const r = await downloadBase(target, new AbortController().signal, () => {}, { fetch: fakeFetch(body), freeBytes: roomy, spec })
      expect(r).toEqual({ ok: true })
      expect(readFileSync(target)).toEqual(body)
      rmSync(target)
      refusals = 99
      const held = await downloadBase(target, new AbortController().signal, () => {}, { fetch: fakeFetch(body), freeBytes: roomy, spec })
      expect(held).toEqual({ ok: false, reason: 'failed' })
    } finally {
      spy.mockRestore()
    }
  }, 15_000)

  it('a full disk: answers no-space without starting', async () => {
    const fetchSpy = vi.fn(fakeFetch(body))
    const r = await downloadBase(target, new AbortController().signal, () => {}, { fetch: fetchSpy, freeBytes: async () => 1000, spec })
    expect(r).toEqual({ ok: false, reason: 'no-space' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('a second Transcribe after the first download fetches nothing', async () => {
    await downloadBase(target, new AbortController().signal, () => {}, { fetch: fakeFetch(body), freeBytes: roomy, spec })
    const fetchSpy = vi.fn(fakeFetch(body))
    const r = await downloadBase(target, new AbortController().signal, () => {}, { fetch: fetchSpy, freeBytes: roomy, spec })
    expect(r).toEqual({ ok: true })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('baseFile', () => {
  it('uses the file beside the program when this copy has one (a test copy, an older package)', async () => {
    const bundled = path.join(dir, 'bundled.bin')
    writeFileSync(bundled, 'x')
    expect(await baseFile(bundled)).toBe(bundled)
  })

  it('else the downloaded one, only when it is whole', async () => {
    const missing = path.join(dir, 'nope.bin')
    expect(await baseFile(missing)).toBeNull()
    const mine = downloadedBasePath()
    expect(mine).toBe(path.join(dir, 'whisper', BASE.file))
    await import('node:fs/promises').then((fs) => fs.mkdir(path.dirname(mine), { recursive: true }))
    writeFileSync(mine, 'half a file')
    expect(await baseFile(missing)).toBeNull()
  })

  it('pins the same file and fingerprint as tools/whisper/build.sh', () => {
    const sh = readFileSync(path.join(__dirname, '../../tools/whisper/build.sh'), 'utf8')
    expect(sh).toContain(`MODEL_URL=${BASE.url}`)
    expect(sh).toContain(`MODEL_SHA256=${BASE.sha256}`)
  })
})
