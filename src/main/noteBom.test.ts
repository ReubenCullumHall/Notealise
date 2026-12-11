import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readNote, renameEntry, setVaultRoot, writeNote } from './vault'

// A note saved by Notepad starts with a byte-order mark. Handed to the editor, it hid a heading on the
// first line (the line no longer started with `#`). Bug scan 2026-12-11, item 19.

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'mdnotes-bom-'))
  setVaultRoot(dir)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('the editor gets the note without the mark, and a save puts it back with the line endings', async () => {
  writeFileSync(path.join(dir, 'Notepad.md'), '﻿# Title\r\nbody\r\n')
  const text = await readNote('Notepad.md')
  expect(text.startsWith('# Title')).toBe(true)
  await writeNote('Notepad.md', '# Title\nbody\nmore\n')
  expect(readFileSync(path.join(dir, 'Notepad.md'), 'utf8')).toBe('﻿# Title\r\nbody\r\nmore\r\n')
})

it('still put back after the note, or its folder, is renamed', async () => {
  mkdirSync(path.join(dir, 'A'))
  writeFileSync(path.join(dir, 'A', 'N.md'), '﻿x\n')
  await readNote('A/N.md')
  const moved = await renameEntry('A/N.md', 'A/M.md')
  await writeNote(moved, 'y\n')
  expect(readFileSync(path.join(dir, 'A', 'M.md'), 'utf8')).toBe('﻿y\n')
  const folder = await renameEntry('A', 'B')
  await writeNote(`${folder}/M.md`, 'z\n')
  expect(readFileSync(path.join(dir, 'B', 'M.md'), 'utf8')).toBe('﻿z\n')
})

it('a note without one never gets one', async () => {
  writeFileSync(path.join(dir, 'Plain.md'), '# Title\n')
  await readNote('Plain.md')
  await writeNote('Plain.md', '# Title\nx\n')
  expect(readFileSync(path.join(dir, 'Plain.md'), 'utf8')).toBe('# Title\nx\n')
})
