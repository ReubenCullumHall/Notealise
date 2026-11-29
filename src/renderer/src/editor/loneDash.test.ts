import { describe, expect, it } from 'vitest'
import { EditorSelection, EditorState } from '@codemirror/state'
import { markdown, markdownLanguage, deleteMarkupBackward } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { toggleMarkdown } from './toggleModel'
import { loneDashIsBullet } from './loneDash'
import { parsed } from './parsedState'

// Reuben, 2026-11-29, taking real notes: "factors:" Enter "- " turned "factors:" into heading size,
// and backspacing an empty bullet did it again. Plain Markdown reads a lone `-` under text as a
// heading underline; here it is the bullet being typed.

const withFix = [markdown({ base: markdownLanguage, extensions: [toggleMarkdown, loneDashIsBullet] })]
const withoutFix = [markdown({ base: markdownLanguage, extensions: [toggleMarkdown] })]

function names(doc: string, extensions = withFix, cursor = doc.length): string[] {
  const state = parsed(EditorState.create({ doc, selection: EditorSelection.single(cursor), extensions }))
  const out: string[] = []
  syntaxTree(state).iterate({ enter: (n) => void out.push(n.name) })
  return out
}

const TEXT = 'The reason you like Matthew Park are these factors:'

describe('a lone dash under text is a bullet, not a heading', () => {
  it('the old parser made the line above a heading (what Reuben saw)', () => {
    expect(names(`${TEXT}\n-`, withoutFix)).toContain('SetextHeading2')
    expect(names(`${TEXT}\n- `, withoutFix)).toContain('SetextHeading2')
  })

  for (const second of ['-', '- ', '-   ', '-\t']) {
    it(`"${JSON.stringify(second)}" on the next line: the text stays a paragraph and the dash starts a bullet`, () => {
      const n = names(`${TEXT}\n${second}`)
      expect(n).not.toContain('SetextHeading2')
      expect(n).toContain('Paragraph')
      expect(n).toContain('BulletList')
    })
  }

  it('typing on the bullet still makes a bullet', () => {
    const n = names(`${TEXT}\n- test`)
    expect(n).not.toContain('SetextHeading2')
    expect(n).toContain('BulletList')
  })

  it('backspacing an empty bullet under text never makes a heading', () => {
    const doc = `${TEXT}\n- `
    let state = parsed(EditorState.create({ doc, selection: EditorSelection.single(doc.length), extensions: withFix }))
    deleteMarkupBackward({ state, dispatch: (tr) => void (state = tr.state) })
    expect(names(state.doc.toString())).not.toContain('SetextHeading2')
  })

  it('inside a quote and inside a list item it is a bullet too', () => {
    expect(names(`> ${TEXT}\n> -`)).not.toContain('SetextHeading2')
    expect(names(`- ${TEXT}\n  -`)).not.toContain('SetextHeading2')
  })

  it('a heading written with --- or === under it is unchanged', () => {
    expect(names(`${TEXT}\n---`)).toContain('SetextHeading2')
    expect(names(`${TEXT}\n===`)).toContain('SetextHeading1')
    expect(names(`${TEXT}\n=`)).toContain('SetextHeading1')
  })

  it('in a code block a dash is just a dash', () => {
    expect(names('```\nfoo\n-\n```')).toEqual(names('```\nfoo\n-\n```', withoutFix))
  })
})
