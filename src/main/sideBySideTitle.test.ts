import { describe, expect, it } from 'vitest'
import { MAC_PLACE, WIN_PLACE } from './sideBySideScripts'

// Bug scan 2026-12-07, item 29: "Edit in Word/Excel" matched window titles by PART of the name,
// so "Notes.docx" could line up "Meeting Notes 2.docx". The real script text is run here.
const src = /function titleNamesFile[\s\S]*?\n}\n/.exec(MAC_PLACE)?.[0] ?? ''
const namesFile = new Function(`${src}; return titleNamesFile`)() as (title: string, stem: string) => boolean

describe('Edit in Word/Excel finds the window of THIS file', () => {
  it('takes the titles Word, Excel and Pages give the file', () => {
    for (const t of ['Notes.docx', 'Notes', 'Notes - Word', 'Notes.xlsx - Excel', 'Notes.docx [Compatibility Mode]', 'notes.DOCX (Read-Only) - Word'])
      expect(namesFile(t, 'notes'), t).toBe(true)
  })
  it('passes over a window of a file whose name only contains it', () => {
    for (const t of ['Meeting Notes 2.docx', 'Notes 2.docx', 'Notes2.xlsx - Excel', 'Notesbook.docx'])
      expect(namesFile(t, 'notes'), t).toBe(false)
  })
  it('Windows uses the same rule, not a part-of-the-title search', () => {
    expect(WIN_PLACE).toContain('NamesFile(s.ToString(), stem)')
    expect(WIN_PLACE).not.toContain('IndexOf(stem')
  })
})
