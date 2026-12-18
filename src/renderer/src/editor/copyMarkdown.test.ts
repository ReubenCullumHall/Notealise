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

  it('starting mid-way through a nested item keeps the next item beside it, not under it', () => {
    // bug scan 2026-12-07, item 17: the first line lost its indent and the second kept it
    expect(copy('- top\n    - de⟦ep\n    - deeper⟧')).toBe('- ep\n- deeper')
    expect(copy('- top\n    - [ ] de⟦ep\n    - [x] deeper⟧')).toBe('- [ ] ep\n- [x] deeper')
    expect(copy('- top\n    - de⟦ep\n- back out⟧')).toBe('- ep\n- back out')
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

// Bug scan 2026-12-07, items 7 and 8: a block cut by an edge of the selection came out half-open —
// pasted, everything under it turned into code, or a raw `<details>` line showed, or a lone
// `</details>` closed the toggle it went into.
describe('a block cut by an edge comes out whole at that edge', () => {
  const blocksIn = (md: string, re: RegExp): number => md.match(re)?.length ?? 0
  it('a selection ending inside a code block closes it', () => {
    expect(copy('⟦above\n\n```js\nconst a = 1\nconst⟧ b = 2\n```\n\n## Tomorrow')).toBe('above\n\n```js\nconst a = 1\nconst\n```')
  })
  it('a code block that was never closed: the copy closes it, and takes nothing it wasn’t given', () => {
    expect(copy('```\none\n⟦two⟧\nthree\nfour')).toBe('```\ntwo\n```')
    expect(copy('~~~~\none\n⟦two⟧\n~~~~')).toBe('~~~~\ntwo\n~~~~')
  })
  it('a triple-clicked code line, or a selection ending at the closing fence’s line, stays closed (bug scan 2026-12-11, item 12)', () => {
    expect(copy('```js\none\n⟦two\n⟧```\n\n## After')).toBe('```js\ntwo\n```')
    expect(copy('⟦above\n\n```\ncode\n⟧```\n\n## After')).toBe('above\n\n```\ncode\n```')
  })
  it('a whole code block selected is copied as it is', () => {
    expect(copy('⟦a\n\n```\ncode\n```\n\nb⟧')).toBe('a\n\n```\ncode\n```\n\nb')
  })
  it('a selection ending inside an open toggle ends the toggle', () => {
    const md = copy('⟦words\n\n<details open><summary>Trip</summary>\n\nfirst line\nsec⟧ond\n\n</details>\n\nafter')!
    expect(md).toBe('words\n\n<details open><summary>Trip</summary>\n\nfirst line\nsec\n\n</details>')
  })
  it('a selection starting inside a toggle gets the toggle’s title line back, not a lone </details>', () => {
    const md = copy('<details open><summary>Trip</summary>\n\nfirst ⟦line\n\n</details>\n\nafter⟧ words')!
    expect(md).toBe('<details open><summary>Trip</summary>\n\nline\n\n</details>\n\nafter')
    expect(blocksIn(md, /^<details/gm)).toBe(blocksIn(md, /^<\/details>/gm))
  })
  it('a selection starting in a toggle’s title takes the whole title line', () => {
    const md = copy('before\n\n<details open><summary>Tr⟦ip</summary>\n\nbody\n\n</details>\n\nafter⟧')!
    expect(md).toBe('<details open><summary>Trip</summary>\n\nbody\n\n</details>\n\nafter')
  })
  it('a selection wholly inside a toggle’s body is just its lines', () => {
    expect(copy('<details open><summary>Trip</summary>\n\n⟦one\ntwo⟧\n\n</details>')).toBe('one\ntwo')
  })
  it('words picked from inside a toggle’s title are just words', () => {
    expect(copy('<details open><summary>Tr⟦ip pl⟧ans</summary>\n\nbody\n\n</details>')).not.toMatch(/details/)
  })
  it('a selection that only touches a toggle or a maths block adds nothing', () => {
    expect(copy('⟦above\n⟧<details open><summary>Trip</summary>\n\nbody\n\n</details>')).toBe('above\n')
    expect(copy('⟦above\n⟧$$\nx\n$$')).toBe('above\n')
    expect(copy('$$\nx\n$$⟦\nbelow⟧')).toBe('\nbelow')
  })
  it('a maths block cut by an edge gets its other $$', () => {
    expect(copy('see ⟦this\n\n$$\nx^2 +⟧ 1\n$$\n\nafter')).toBe('this\n\n$$\nx^2 +\n$$')
    expect(copy('$$\nx^2 ⟦+ 1\n$$\n\nafter⟧')).toBe('$$\n+ 1\n$$\n\nafter')
  })
})
