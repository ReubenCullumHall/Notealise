import { describe, expect, it } from 'vitest'
import { GFM, parser as base } from '@lezer/markdown'
import { eachLinkLine, rewriteLinks, scanLinks, type NoteRef } from './links'

// Bug scan 2026-12-07, item 18: a rename rewrote links written inside 4-space indented code
// and inside a code block nested in a list (and the backlinks counted them). The index must
// read a note as the EDITOR does: no link inside code, every other link kept. The editor's
// own parser is the referee here.
const parser = base.configure(GFM)
const CODE = new Set(['CodeBlock', 'FencedCode'])

function editorLinks(text: string): number[] {
  const code: [number, number][] = []
  parser.parse(text).iterate({ enter: (n) => void (CODE.has(n.name) && code.push([n.from, n.to])) })
  return scanLinks(text)
    .map((l) => l.from)
    .filter((at) => !code.some(([a, b]) => at >= a && at < b))
}
function ourLinks(text: string): number[] {
  const out: number[] = []
  eachLinkLine(text, (l) => out.push(l.from))
  return out
}

const DOCS: Record<string, string> = {
  'indented code after a paragraph': 'Some words.\n\n    [[Waves]] in code\n    more\n\nBack to [[Waves]].\n',
  'indented code with a tab': 'Text\n\n\t[[Waves]]\n\nAnd [[Waves]]\n',
  'indented code with a blank line inside': 'Text\n\n    [[Waves]]\n\n    [[Waves]]\nafter [[Waves]]\n',
  'a fence nested in a list': '- item\n\n    ```\n    [[Waves]]\n    ```\n\n- next [[Waves]]\n',
  'a fence nested two deep': '- a\n  - b\n\n        ~~~\n        [[Waves]]\n        ~~~\n  - c [[Waves]]\n',
  'nested bullets at 4 spaces': '- [[Waves]]\n    - [[Waves]]\n        - [[Waves]]\n',
  'nested bullets after a blank line': '- one\n\n    - [[Waves]]\n',
  'a second paragraph in a list item': '- one\n\n    [[Waves]] continues the item\n',
  'numbered list continuation': '1. one\n\n    [[Waves]] continues\n2. two [[Waves]]\n',
  'a list, then a paragraph, then indented code': '- one [[Waves]]\n\nPara\n\n    [[Waves]]\n',
  'a list ended by a heading': '- one\n# Head\n\n    [[Waves]]\n',
  'indent 3 is a paragraph': '   [[Waves]] three\n\n  [[Waves]] two\n',
  'a paragraph line indented 4 continues it': 'Words\n    [[Waves]] lazy\n',
  'a plain fence': '```\n[[Waves]]\n```\n[[Waves]]\n',
  'task lists': '- [ ] [[Waves]]\n    - [x] [[Waves]]\n',
  'quote': '> [[Waves]]\n\n    [[Waves]]\n'
}

describe('links in code are not links, everywhere the editor agrees', () => {
  for (const [name, text] of Object.entries(DOCS)) {
    it(name, () => expect(ourLinks(text)).toEqual(editorLinks(text)))
  }
})

describe('a rename leaves code alone', () => {
  const notes: NoteRef[] = [
    { path: 'Waves.md', title: 'Waves', kind: 'note' },
    { path: 'Light.md', title: 'Light', kind: 'note' }
  ]
  it('rewrites the real link and not the ones in code', () => {
    const text = 'See [[Waves]].\n\n    [[Waves]] as typed\n\n- item\n\n    ```\n    [[Waves]]\n    ```\n'
    expect(rewriteLinks(text, 'Index.md', 'Waves.md', 'Light.md', notes)).toBe(
      'See [[Light]].\n\n    [[Waves]] as typed\n\n- item\n\n    ```\n    [[Waves]]\n    ```\n'
    )
  })
})
