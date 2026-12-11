import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { keepVersionsOfOutsideChange, listVersions, readNote, setVaultRoot } from './vault'
import * as versions from './noteVersions'

// A note open in a tab but not typed in this session, then emptied or rewritten by another program
// (a sync conflict, a script): Earlier versions only knew what the app's own SAVES had put in a note,
// so the words were gone with no copy (bug scan 2026-12-11, item 9).

let dir = ''
beforeEach(() => {
  versions.resetForTests()
  dir = mkdtempSync(path.join(os.tmpdir(), 'mdnotes-opened-'))
  setVaultRoot(dir)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('a note opened and not typed in, emptied by another program: its words are kept as an earlier version', async () => {
  writeFileSync(path.join(dir, 'Essay.md'), 'Three pages of words.\n')
  await readNote('Essay.md', true) // the tab opens it
  writeFileSync(path.join(dir, 'Essay.md'), '')
  await keepVersionsOfOutsideChange('Essay.md') // the folder watcher's report
  await versions.settleNowForTests()
  const kept = await listVersions('Essay.md')
  expect(kept.length).toBe(1)
})

it('opened just after another program changed it: that program’s text is still kept once it settles', async () => {
  writeFileSync(path.join(dir, 'Essay.md'), 'Old words.\n')
  writeFileSync(path.join(dir, 'Essay.md'), 'Their new words.\n')
  await keepVersionsOfOutsideChange('Essay.md') // reported, and settling
  await readNote('Essay.md', true) // opened in that moment
  await versions.settleNowForTests()
  expect((await listVersions('Essay.md')).length).toBe(1)
})
