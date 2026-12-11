import { describe, expect, it } from 'vitest'
import { resolveLink, scanLinks, type NoteRef } from '../../../shared/links'
import { copyLinkName } from './model'

// Right-click a note → Copy link to note. `[[Notes [draft]]]` read back as a link to "Notes [draft" — the
// first `]]` closes a link — so a click made a new empty note (bug scan 2026-12-11, item 15).

const note = (path: string): NoteRef => ({ path, title: path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, ''), kind: 'note' })
const pasted = (refs: NoteRef[], path: string): string | null => {
  const inner = copyLinkName(refs, refs.find((r) => r.path === path)!)
  if (inner === null) return null
  const links = scanLinks(`see [[${inner}]] ok`)
  if (links.length !== 1) return 'not one link'
  const r = resolveLink(links[0], refs, 'Maths/Other.md')
  return r.kind === 'note' ? r.path : r.kind
}

describe('Copy link to note', () => {
  for (const path of ['Maths/Notes [draft].md', 'Maths/Week 1 [a] b.md', 'Maths/C# basics.md', 'Maths/My note.md', 'Maths/Sub/Deep note.md']) {
    it(`the copied link finds ${path}`, () => {
      expect(pasted([note(path), note('Maths/Other.md')], path)).toBe(path)
    })
  }
  it('a plain name stays plain', () => {
    expect(copyLinkName([note('Maths/My note.md')], note('Maths/My note.md'))).toBe('My note')
  })
  it('two notes sharing a name ending in ] still find the right one', () => {
    const refs = [note('Maths/Plan [v2].md'), note('Physics/Plan [v2].md')]
    expect(pasted(refs, 'Physics/Plan [v2].md')).toBe('Physics/Plan [v2].md')
  })
  it('a name with ]] or [[ inside can’t be linked: nothing broken is copied', () => {
    expect(copyLinkName([note('Maths/Plan ]] B.md')], note('Maths/Plan ]] B.md'))).toBeNull()
    expect(copyLinkName([note('Maths/a [[b.md')], note('Maths/a [[b.md'))).toBeNull()
  })
})
