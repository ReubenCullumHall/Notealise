import { describe, expect, it } from 'vitest'
import type { TreeNode } from '../../../shared/types'
import { EMPTY_WORKSPACE, type Workspace } from '../../../shared/workspace'
import { AWKWARD_NAMES } from '../../../shared/awkwardNames'
import { sanitizeFilename } from '../../../shared/filenames'
import { noteRefs } from '../links/model'
import { folderPlan, jumpFor, sectionIds } from './folder'

const note = (path: string): TreeNode => ({ name: path.slice(path.lastIndexOf('/') + 1), path, type: 'file' })
const doc = (path: string): TreeNode => ({ name: path.slice(path.lastIndexOf('/') + 1), path, type: 'doc' })
const dir = (path: string, children: TreeNode[]): TreeNode => ({ name: path.slice(path.lastIndexOf('/') + 1), path, type: 'dir', children })

// Physics/ holds: Waves.md, Atoms.md, Notes.pdf, and Optics/ (Light.md, Lenses.md)
const optics = dir('Physics/Optics', [note('Physics/Optics/Light.md'), note('Physics/Optics/Lenses.md')])
const physics = dir('Physics', [note('Physics/Waves.md'), note('Physics/Atoms.md'), doc('Physics/Notes.pdf'), optics])
const ws = (entries: Workspace['entries']): Workspace => ({ ...EMPTY_WORKSPACE, entries })

describe('folderPlan', () => {
  it('follows the sidebar: hand-set order, folders above notes, a folder read where it sits', () => {
    const w = ws({ 'Physics/Waves.md': { order: 0 }, 'Physics/Atoms.md': { order: 1 } })
    expect(folderPlan(physics, w, false, true).notes).toEqual([
      'Physics/Optics/Lenses.md',
      'Physics/Optics/Light.md',
      'Physics/Waves.md',
      'Physics/Atoms.md'
    ])
  })
  it('mixes folders in with notes when the space does', () => {
    const w = ws({ 'Physics/Waves.md': { order: 0 }, 'Physics/Optics': { order: 1 }, 'Physics/Atoms.md': { order: 2 } })
    expect(folderPlan(physics, w, true, true).notes).toEqual([
      'Physics/Waves.md',
      'Physics/Optics/Lenses.md',
      'Physics/Optics/Light.md',
      'Physics/Atoms.md'
    ])
  })
  it('can leave the folders inside out', () => {
    expect(folderPlan(physics, EMPTY_WORKSPACE, false, false).notes).toEqual(['Physics/Atoms.md', 'Physics/Waves.md'])
  })
  it('counts the files that are not notes, and leaves them out', () => {
    const plan = folderPlan(physics, EMPTY_WORKSPACE, false, true)
    expect(plan.otherFiles).toBe(1)
    expect(plan.notes.some((p) => p.endsWith('.pdf'))).toBe(false)
  })
  it('keeps a pinned note (the sidebar shows it under Pinned, but it lives here)', () => {
    expect(folderPlan(physics, ws({ 'Physics/Waves.md': { pinned: true } }), false, false).notes).toContain('Physics/Waves.md')
  })
  it('leaves out what is archived in place, unless the folder picked is archived itself', () => {
    const w = ws({ 'Physics/Optics': { archived: true } })
    expect(folderPlan(physics, w, false, true).notes).toEqual(['Physics/Atoms.md', 'Physics/Waves.md'])
    expect(folderPlan(optics, w, false, true).notes).toEqual(['Physics/Optics/Lenses.md', 'Physics/Optics/Light.md'])
  })
  it('gives an empty plan for an empty or unreadable folder', () => {
    expect(folderPlan(dir('Empty', []), EMPTY_WORKSPACE, false, true)).toEqual({ notes: [], otherFiles: 0 })
    expect(folderPlan({ ...dir('Locked', []), children: undefined, unreadable: true }, EMPTY_WORKSPACE, false, true).notes).toEqual([])
  })
})

describe('jumpFor', () => {
  // A namesake outside the folder: History/Waves.md.
  const vault = noteRefs([physics, dir('History', [note('History/Waves.md'), note('History/Rome.md')])])
  const ids = sectionIds(folderPlan(physics, EMPTY_WORKSPACE, false, true).notes)
  const from = 'Physics/Atoms.md'
  const idOf = (p: string): string | undefined => ids.get(p.toLowerCase())

  it('jumps to a note in the folder, however the link is written', () => {
    expect(jumpFor('Light', from, vault, ids)).toBe(idOf('Physics/Optics/Light.md'))
    expect(jumpFor('Optics/Light|the light note', from, vault, ids)).toBe(idOf('Physics/Optics/Light.md'))
    expect(jumpFor('Light#Speed', from, vault, ids)).toBe(idOf('Physics/Optics/Light.md'))
    expect(jumpFor('Light#^k3x9', from, vault, ids)).toBe(idOf('Physics/Optics/Light.md'))
    expect(jumpFor('#Speed', from, vault, ids)).toBe(idOf(from))
  })
  it('leaves a link to a note outside the folder as words', () => {
    expect(jumpFor('Rome', from, vault, ids)).toBeNull()
    expect(jumpFor('History/Waves', from, vault, ids)).toBeNull()
    expect(jumpFor('Missing note', from, vault, ids)).toBeNull()
  })
  it('lands on the same note the app opens when two share a name', () => {
    // From inside Physics the app picks the Waves beside you; from History, History's.
    expect(jumpFor('Waves', from, vault, ids)).toBe(idOf('Physics/Waves.md'))
    expect(jumpFor('Waves', 'History/Rome.md', vault, ids)).toBeNull()
  })
  it('never jumps for a link to a folder', () => {
    expect(jumpFor('Optics', from, vault, ids)).toBeNull()
  })
  it('works for awkward note names', () => {
    // "Notes [draft]" is left out: `[[Notes [draft]]]` is not a link anywhere in the app
    // (the editor, the index and the page all stop at the first `]`), so there is nothing to jump.
    // The file has the name the app would give it (spaces around it trimmed, `#` kept).
    for (const name of AWKWARD_NAMES.filter((n) => !/[[\]]/.test(n))) {
      const p = `Physics/${sanitizeFilename(name).name}.md`
      const tree = [dir('Physics', [note(p), note(from)])]
      const theIds = sectionIds([p, from])
      expect(jumpFor(name, from, noteRefs(tree), theIds), name).toBe(theIds.get(p.toLowerCase()))
    }
  })
})
