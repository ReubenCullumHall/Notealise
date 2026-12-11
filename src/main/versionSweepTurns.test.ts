import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readNote, setVaultRoot, sweepVersions, writeNote } from './vault'
import * as versions from './noteVersions'
import { versionFileName } from '../shared/noteVersions'

// The Earlier-versions tidy-up held every save behind it: ~0.5 s with 1,500 notes, and a quit allows
// 1.5 s for the last save (bug scan 2026-12-11, item 19). It now goes one note's copies at a time.

let dir = ''
beforeEach(() => {
  versions.resetForTests()
  dir = mkdtempSync(path.join(os.tmpdir(), 'mdnotes-sweep-'))
  setVaultRoot(dir)
  const now = Date.now()
  for (let i = 0; i < 400; i++) {
    const d = path.join(dir, '.mdnotes', 'versions', i.toString(16).padStart(12, '0'))
    mkdirSync(d, { recursive: true })
    writeFileSync(path.join(d, 'note.json'), JSON.stringify({ path: `Notes/N${i}.md` }))
    for (let j = 0; j < 8; j++) writeFileSync(path.join(d, versionFileName(now - j * 3600_000 * 30, `N${i}.md`)), 'x')
  }
  writeFileSync(path.join(dir, 'Typing.md'), 'hello')
}, 60_000)
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('a save made while the tidy-up runs lands before the tidy-up is done', async () => {
  await readNote('Typing.md')
  let swept = false
  const sweep = sweepVersions().then(() => (swept = true))
  await new Promise((r) => setTimeout(r, 30)) // the tidy-up is under way
  await writeNote('Typing.md', 'hello and the last words')
  expect(swept).toBe(false)
  expect(readFileSync(path.join(dir, 'Typing.md'), 'utf8')).toBe('hello and the last words')
  await sweep
}, 60_000)
