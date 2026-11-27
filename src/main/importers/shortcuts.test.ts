// Security test, 2026-11-27: a folder someone sends can carry shortcuts (symlinks) — `notes.md -> ~/.ssh/id_rsa`
// survives an unzip on macOS — and importing that folder must not read through them.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { collectFiles } from './files'
import { realInsideSource } from './assets'

const CAN_SYMLINK = ((): boolean => {
  const probe = mkdtempSync(path.join(os.tmpdir(), 'import-symlink-probe-'))
  try {
    writeFileSync(path.join(probe, 'target'), 'x')
    symlinkSync(path.join(probe, 'target'), path.join(probe, 'link'))
    return true
  } catch {
    return false
  } finally {
    rmSync(probe, { recursive: true, force: true })
  }
})()
const NO_SYMLINK = 'this process cannot create symlinks (Windows needs Developer Mode) — NOT verified here'

let base = ''
let picked = ''
let outside = ''

beforeEach(async () => {
  base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'import-shortcuts-')))
  picked = path.join(base, 'my notes')
  outside = path.join(base, 'private')
  await fs.mkdir(path.join(picked, 'pics'), { recursive: true })
  await fs.mkdir(outside)
  await fs.writeFile(path.join(outside, 'id_rsa.md'), 'SECRET-KEY-MATERIAL')
  await fs.writeFile(path.join(outside, 'photo.png'), 'PRIVATE')
  await fs.writeFile(path.join(picked, 'real.md'), '# A real note')
  await fs.writeFile(path.join(picked, 'pics', 'cat.png'), 'CAT')
})

afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true }).catch(() => {})
})

describe('importing a folder with shortcuts in it', () => {
  it('collects real files and leaves out a shortcut to a file outside', async (ctx) => {
    if (!CAN_SYMLINK) ctx.skip(NO_SYMLINK)
    symlinkSync(path.join(outside, 'id_rsa.md'), path.join(picked, 'notes.md'))
    symlinkSync(outside, path.join(picked, 'linked folder'))
    const found = await collectFiles([picked], ['.md'])
    expect(found.map((f) => path.basename(f.abs))).toEqual(['real.md'])
  })

  it('copies a picture inside the folder, not one reached through a shortcut', async (ctx) => {
    expect(await realInsideSource(path.join(picked, 'pics', 'cat.png'), picked)).toBe(true)
    expect(await realInsideSource(path.join(outside, 'photo.png'), picked)).toBe(false)
    expect(await realInsideSource(path.join(picked, 'pics'), picked)).toBe(false) // a folder is not a picture
    if (!CAN_SYMLINK) ctx.skip(NO_SYMLINK)
    symlinkSync(outside, path.join(picked, 'shortcut'))
    symlinkSync(path.join(outside, 'photo.png'), path.join(picked, 'pics', 'sneaky.png'))
    expect(await realInsideSource(path.join(picked, 'shortcut', 'photo.png'), picked)).toBe(false)
    expect(await realInsideSource(path.join(picked, 'pics', 'sneaky.png'), picked)).toBe(false)
  })
})
