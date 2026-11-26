// Copying with formatting (copyMarkdown.ts): a selection made by eye, over hidden marks, comes
// out as markdown that keeps the style of what was selected — and never shows a stray mark.
import { describe, expect, it } from 'vitest'
import { EditorSelection, EditorState } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { selectionMarkdown } from './copyMarkdown'
import { toggleMarkdown } from './toggleModel'
import { parsed } from './parsedState'

/** The note, with the selection running from the first `[` marker to the `]` after it (both taken out). */
function copy(marked: string): string | null {
  const from = marked.indexOf('⟦')
  const to = marked.indexOf('⟧') - 1
  const doc = marked.replace('⟦', '').replace('⟧', '')
  const s = parsed(
    EditorState.create({
      doc,
      selection: EditorSelection.range(from, to),
      extensions: [markdown({ base: markdownLanguage, extensions: [toggleMarkdown] }), EditorState.allowMultipleSelections.of(true)]
    })
  )
  return selectionMarkdown(s)
}

describe('copying a selection with its formatting', () => {
  it('nothing selected is nothing to copy (the editor copies the line as it always has)', () => {
    expect(copy('a ⟦⟧b')).toBeNull()
  })

  it('the words of a bold span, selected by eye without its hidden marks, stay bold', () => {
    expect(copy('a **⟦bold word⟧** b')).toBe('**bold word**')
  })

  it('a selection starting inside bold and ending after it shows no stray marks', () => {
    expect(copy('a **bo⟦ld word** b⟧')).toBe('**ld word** b')
  })

  it('a selection starting before bold and ending inside it closes the bold', () => {
    expect(copy('⟦a **bold⟧ word** b')).toBe('a **bold**')
  })

  it('nested styles reopen outer first and close inner first', () => {
    expect(copy('x ***⟦both⟧*** y')).toMatch(/^\*+both\*+$/)
    expect(copy('x **bold _it⟦al_ more⟧** y')).toBe('**_al_ more**')
  })

  it('an edge inside the marks themselves moves out to them', () => {
    expect(copy('a *⟦*bold** b⟧')).toBe('**bold** b')
  })

  it('part of a web link keeps the link', () => {
    expect(copy('see [the ⟦long⟧ page](https://example.com) now')).toBe('[long](https://example.com)')
  })

  it('a selection ending in the hidden address takes the whole link', () => {
    const md = copy('see ⟦[page](https://exa⟧mple.com) now')
    expect(md).toBe('[page](https://example.com)')
  })

  it('a highlight colour stays on the words selected', () => {
    expect(copy('a <mark class="hl-amber">hi⟦gh light⟧</mark> b')).toBe('<mark class="hl-amber">gh light</mark>')
    expect(copy('a <span style="color: #aa3344">r⟦ed</span> after⟧')).toBe('<span style="color: #aa3344">ed</span> after')
  })

  it('an edge inside a colour tag moves out of the tag', () => {
    expect(copy('a <mark cl⟦ass="hl-amber">word</mark>⟧ b')).toBe('<mark class="hl-amber">word</mark>')
  })

  it('a [[note link]] cut through is copied whole', () => {
    expect(copy('go to [[Physics/Wa⟦ves|waves]] now⟧')).toBe('[[Physics/Waves|waves]] now')
  })

  it('a whole heading (selected from its first word) is copied as a heading', () => {
    expect(copy('# ⟦Trip plan⟧\n\ntext')).toBe('# Trip plan')
  })

  it('a few words from the middle of a heading are just words', () => {
    expect(copy('# Trip ⟦plan for⟧ May')).toBe('plan for')
  })

  it('a selection over several lines keeps the first line a list item / task', () => {
    expect(copy('- [x] Pas⟦sport\n- [ ] Tickets⟧')).toBe('- [x] sport\n- [ ] Tickets')
    expect(copy('- ⟦one\n- two⟧')).toBe('- one\n- two')
  })

  it('a nested list item copied on its own is shifted left, so it is not read as code', () => {
    expect(copy('- top\n    - ⟦deep\n    - deeper⟧')).toBe('- deep\n- deeper')
  })

  it('a selection starting inside a code block gets its fence', () => {
    expect(copy('```js\nconst a = 1\n⟦const b = 2⟧\n```')).toBe('```js\nconst b = 2\n```')
  })

  it('table rows copied without the heading row get it back', () => {
    const md = copy('| a | b |\n| - | - |\n| 1 | 2 |\n| ⟦3 | 4 |⟧')
    expect(md).toBe('| a | b |\n| - | - |\n| 3 | 4 |')
  })

  it('a code span cut through keeps its backticks', () => {
    expect(copy('run `npm ⟦run⟧ dev` now')).toBe('`run`')
  })
})
