import { describe, expect, it } from 'vitest'
import { AWKWARD_NAMES } from '../../../shared/awkwardNames'
import { cssText, headerTitle, HEADER_TITLE_MAX, letterFor, marginBoxes } from './paper'

/** What a CSS string reads as, undoing exactly the escapes CSS defines. */
function readCss(quoted: string): string {
  expect(quoted.startsWith('"') && quoted.endsWith('"')).toBe(true)
  return quoted
    .slice(1, -1)
    .replace(/\\([0-9a-f]{1,6}) ?|\\(.)/gi, (_, hex: string | undefined, ch: string | undefined) =>
      hex ? String.fromCodePoint(parseInt(hex, 16)) : (ch as string)
    )
}

describe('letterFor', () => {
  it('is Letter in the US and Canada, A4 everywhere else', () => {
    for (const l of ['en-US', 'en-CA', 'fr-CA', 'es-US']) expect(letterFor(l)).toBe(true)
    for (const l of ['en-GB', 'fr-FR', 'de-DE', 'en', 'en-GB-u-hc-h23']) expect(letterFor(l)).toBe(false)
  })

  it('is A4 for nothing, or for something that is not a locale', () => {
    expect(letterFor(undefined)).toBe(false)
    expect(letterFor('')).toBe(false)
    expect(letterFor('not a locale!')).toBe(false)
  })
})

describe('cssText', () => {
  it('reads back as the same words, for every awkward name', () => {
    for (const name of [...AWKWARD_NAMES, 'a "quoted" \\ name', 'tab\there', 'Ünïcödé 日本 😀']) {
      expect(readCss(cssText(name))).toBe(name)
    }
  })

  it('can never close the <style> element or the string', () => {
    const out = cssText('</style><script>alert(1)</script>"}body{display:none}')
    expect(out).not.toMatch(/[<>]/)
    // the only unescaped quotes are the two that open and close it
    expect(out.replace(/\\"/g, '').match(/"/g)).toHaveLength(2)
  })
})

describe('headerTitle', () => {
  it('keeps a short name as it is, on one line', () => {
    expect(headerTitle('Biology\nrevision')).toBe('Biology revision')
  })
  it('cuts a long one with an ellipsis', () => {
    const t = headerTitle('x'.repeat(200))
    expect(t.length).toBe(HEADER_TITLE_MAX)
    expect(t.endsWith('…')).toBe(true)
  })
})

describe('marginBoxes', () => {
  // Nothing ticked is today's page, byte for byte: the choices must not change a
  // PDF nobody asked to change.
  it('adds nothing when neither is ticked', () => {
    expect(marginBoxes({ numbers: false, header: false }, 'T', 'D', 'serif', '#555')).toBe('')
  })
  it('puts "N of M" at the foot', () => {
    const css = marginBoxes({ numbers: true, header: false }, 'T', 'D', 'serif', '#555')
    expect(css).toContain('@bottom-center{content:counter(page) " of " counter(pages)')
    expect(css).not.toContain('@top')
  })
  it('puts the title left and the date right at the head', () => {
    const css = marginBoxes({ numbers: false, header: true }, 'My note', '26 November 2026', 'serif', '#555')
    expect(css).toContain('@top-left{content:"My note"')
    expect(css).toContain('@top-right{content:"26 November 2026"')
    expect(css).not.toContain('@bottom')
  })
})
