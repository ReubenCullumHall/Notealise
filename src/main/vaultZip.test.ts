// Settings → Data → Save a copy (main/vaultZip.ts). Runs against a REAL folder
// and reads the .zip back with the same zip library, so what is asserted is what
// a person unzipping it would find.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs, mkdtempSync, rmSync, symlinkSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { AWKWARD_NAMES } from '../shared/awkwardNames'
import { isInsideVault, saveVaultZip, walkVault } from './vaultZip'

let base: string
let vault: string
let out: string

function put(rel: string, body: string | Buffer = 'x'): void {
  const abs = path.join(vault, ...rel.split('/'))
  mkdirSync(path.dirname(abs), { recursive: true })
  writeFileSync(abs, body)
}

beforeEach(() => {
  base = mkdtempSync(path.join(os.tmpdir(), 'vaultzip-'))
  vault = path.join(base, 'My Notes')
  out = path.join(base, 'out')
  mkdirSync(vault)
  mkdirSync(out)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

async function names(zipPath: string): Promise<string[]> {
  const z = await JSZip.loadAsync(await fs.readFile(zipPath))
  return Object.keys(z.files).sort()
}

describe('Save a copy of everything', () => {
  it('keeps every note, picture, voice note and folder as it is, under one top folder', async () => {
    put('Shopping.md', '# Shopping\n- eggs')
    put('School/Maths/Algebra.md', '$x^2$')
    put('School/Maths/graph.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]))
    put('School/lecture.m4a', Buffer.alloc(5000, 7))
    put('School/clip.mp4', Buffer.alloc(10, 1))
    put('School/handout.pdf', '%PDF-1.4')
    mkdirSync(path.join(vault, 'Empty folder'))

    const target = path.join(out, 'copy.zip')
    const res = await saveVaultZip(vault, target)
    expect(res.ok).toBe('saved')
    if (res.ok !== 'saved') return
    expect(res.counts).toEqual({ notes: 2, pictures: 1, voiceNotes: 1, videos: 1, otherFiles: 1, folders: 3 })
    expect(res.bytes).toBe((await fs.stat(target)).size)

    const z = await JSZip.loadAsync(await fs.readFile(target))
    expect(Object.keys(z.files).sort()).toEqual([
      'My Notes/',
      'My Notes/Empty folder/',
      'My Notes/School/',
      'My Notes/School/Maths/',
      'My Notes/School/Maths/Algebra.md',
      'My Notes/School/Maths/graph.png',
      'My Notes/School/clip.mp4',
      'My Notes/School/handout.pdf',
      'My Notes/School/lecture.m4a',
      'My Notes/Shopping.md'
    ])
    // byte for byte
    expect(await z.file('My Notes/Shopping.md')!.async('string')).toBe('# Shopping\n- eggs')
    expect(Buffer.from(await z.file('My Notes/School/lecture.m4a')!.async('uint8array'))).toEqual(Buffer.alloc(5000, 7))
    // only the finished .zip is left where it was saved
    expect(readdirSync(out)).toEqual(['copy.zip'])
  })

  it('takes the app folder (spaces, looks, a voice note’s words) but not the bin, Recovery or earlier versions', async () => {
    put('Note.md')
    put('.mdnotes/settings.json', '{}')
    put('.mdnotes/workspace.json', '{}')
    put('.mdnotes/transcripts/lecture.json', '{"words":[]}')
    put('.mdnotes/trash/abc/Old.md', 'binned')
    put('.mdnotes/recovery/def/Gone.md', 'gone')
    put('.mdnotes/versions/Note.md/1.md', 'old copy')

    const target = path.join(out, 'copy.zip')
    const res = await saveVaultZip(vault, target)
    expect(res.ok).toBe('saved')
    const got = await names(target)
    expect(got).toContain('My Notes/.mdnotes/settings.json')
    expect(got).toContain('My Notes/.mdnotes/workspace.json')
    expect(got).toContain('My Notes/.mdnotes/transcripts/lecture.json')
    expect(got.some((n) => /trash|recovery|versions/.test(n))).toBe(false)
    // the app's own files aren't counted as the person's
    if (res.ok === 'saved') expect(res.counts).toMatchObject({ notes: 1, otherFiles: 0, folders: 0 })
  })

  // Bug scan 2026-12-07, item 10: the bin's and Recovery's files are left out, but their lists
  // went in — an unzipped copy showed "Bin · 1 item" that Put back could never restore.
  it('the copy’s workspace.json keeps order and pins, without the Bin’s and Recovery’s lists', async () => {
    put('Note.md')
    const ws = {
      entries: { 'Note.md': { pinned: true, order: 0 } },
      trash: [{ id: 'abc', name: 'Old.md', path: 'Old.md', deletedAt: 1 }],
      recovery: [{ id: 'def', name: 'Gone.md', path: 'Gone.md', deletedAt: 1 }],
      somethingNewer: { kept: true }
    }
    put('.mdnotes/workspace.json', '﻿' + JSON.stringify(ws))
    put('.mdnotes/trash/abc-Old.md', 'binned')
    const target = path.join(out, 'copy.zip')
    expect((await saveVaultZip(vault, target)).ok).toBe('saved')
    const z = await JSZip.loadAsync(await fs.readFile(target))
    const copied = JSON.parse(await z.file('My Notes/.mdnotes/workspace.json')!.async('string'))
    expect(copied).toEqual({ ...ws, trash: [], recovery: [] })
    // the notes folder itself is untouched
    expect(JSON.parse((await fs.readFile(path.join(vault, '.mdnotes', 'workspace.json'), 'utf8')).slice(1)).trash).toHaveLength(1)
  })

  it('a workspace.json that won’t read goes in exactly as it is', async () => {
    put('Note.md')
    put('.mdnotes/workspace.json', '{"entries": {"x')
    const target = path.join(out, 'copy.zip')
    expect((await saveVaultZip(vault, target)).ok).toBe('saved')
    const z = await JSZip.loadAsync(await fs.readFile(target))
    expect(await z.file('My Notes/.mdnotes/workspace.json')!.async('string')).toBe('{"entries": {"x')
  })

  it('leaves out links, the computer’s litter and half-written temp files', async () => {
    put('Note.md')
    put('.DS_Store')
    put('Sub/Thumbs.db')
    put('Sub/._Note.md')
    put('~$Report.docx')
    put('.Note.md.0123456789ab.tmp')
    const outside = path.join(base, 'secret.txt')
    writeFileSync(outside, 'not yours to zip')
    // A file link needs admin rights on Windows (CLAUDE.md gotcha) — the folder junction below covers links there.
    if (process.platform !== 'win32') symlinkSync(outside, path.join(vault, 'link.txt'))
    mkdirSync(path.join(base, 'elsewhere'))
    writeFileSync(path.join(base, 'elsewhere', 'x.md'), 'x')
    symlinkSync(path.join(base, 'elsewhere'), path.join(vault, 'linked folder'), 'junction')

    const target = path.join(out, 'copy.zip')
    expect((await saveVaultZip(vault, target)).ok).toBe('saved')
    expect(await names(target)).toEqual(['My Notes/', 'My Notes/Note.md', 'My Notes/Sub/'])
  })

  it('keeps awkward names exactly', async () => {
    for (const n of AWKWARD_NAMES) put(`${n}/${n}.md`, n)
    const target = path.join(out, 'copy.zip')
    const res = await saveVaultZip(vault, target)
    expect(res.ok).toBe('saved')
    const z = await JSZip.loadAsync(await fs.readFile(target))
    // the names as the disk gave them back (macOS may store either form of é)
    const onDisk = readdirSync(vault)
    for (const n of onDisk) {
      expect(await z.file(`My Notes/${n}/${n}.md`)?.async('string')).toBeDefined()
    }
    expect(onDisk.length).toBe(new Set(AWKWARD_NAMES.map((n) => (process.platform === 'darwin' ? n.normalize('NFC') : n))).size)
  })

  it('refuses to save inside the notes folder itself', async () => {
    put('Note.md')
    mkdirSync(path.join(vault, 'Backups'))
    expect((await saveVaultZip(vault, path.join(vault, 'copy.zip'))).ok).toBe('inside')
    expect((await saveVaultZip(vault, path.join(vault, 'Backups', 'copy.zip'))).ok).toBe('inside')
    expect(readdirSync(path.join(vault, 'Backups'))).toEqual([])
    // a sibling whose name merely starts the same is not inside
    mkdirSync(path.join(base, 'My Notes backups'))
    expect(await isInsideVault(vault, path.join(base, 'My Notes backups', 'c.zip'))).toBe(false)
    // nor is a folder named `..something` inside it treated as outside
    mkdirSync(path.join(vault, '..odd'))
    expect(await isInsideVault(vault, path.join(vault, '..odd', 'c.zip'))).toBe(true)
  })

  it('says so before writing anything when the folder is too big for one .zip', async () => {
    put('a.md', 'x'.repeat(100))
    put('b.md', 'x'.repeat(100))
    const target = path.join(out, 'copy.zip')
    const res = await saveVaultZip(vault, target, undefined, { bytes: 150, entries: 100 })
    expect(res).toEqual({ ok: 'too-big', bytes: 200, files: 2 })
    expect(readdirSync(out)).toEqual([])
  })

  it('a file that vanishes mid-way fails plainly, leaves no half .zip, and keeps an older copy untouched', async () => {
    put('a.md', 'a')
    put('b.md', 'b')
    const target = path.join(out, 'copy.zip')
    writeFileSync(target, 'the copy from last week')
    // walk, then delete one file before it is read
    const walked = await walkVault(vault)
    await fs.rm(path.join(vault, 'b.md'))
    const { writeVaultZip, failureReason } = await import('./vaultZip')
    let err: unknown
    try {
      await writeVaultZip(vault, walked, target)
    } catch (e) {
      err = e
    }
    expect(err).toBeDefined()
    expect(failureReason(err, vault)).toMatch(/moved or was deleted.*\(b\.md\)/)
    expect(readdirSync(out)).toEqual(['copy.zip'])
    expect(await fs.readFile(target, 'utf8')).toBe('the copy from last week')
  })

  it('reports progress up to 100', async () => {
    for (let i = 0; i < 20; i++) put(`n${i}.md`, 'x'.repeat(1000))
    const seen: number[] = []
    await saveVaultZip(vault, path.join(out, 'c.zip'), (p) => seen.push(p.percent))
    expect(seen.length).toBeGreaterThan(1)
    expect(seen[seen.length - 1]).toBe(100)
  })
})
