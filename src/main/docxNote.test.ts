import { describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'

vi.mock('electron', () => ({ BrowserWindow: class {} }))

import { buildDocx, pictureType, wordFont, wordText } from './docxNote'
import type { DocxKind, DocxPage, DocxPara, DocxStyle } from './docxWalk'

// The Word file is written from what docxWalk.ts reads off the page. These build
// files from pages shaped the way the walker hands them over and read the XML
// back — Word, Pages and Google Docs themselves are tried by hand
// (tools/print-check/docx.js).

const style = (o: Partial<DocxStyle> = {}): DocxStyle => ({
  font: 'Helvetica Neue',
  pt: 11,
  color: '#111111',
  b: false,
  i: false,
  before: 0,
  after: 14,
  leading: 1.5,
  ...o
})
const KINDS: DocxKind[] = ['title', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'quote', 'code', 'th', 'td']
const page = (blocks: DocxPage['blocks'], pics: DocxPage['pics'] = []): DocxPage => ({
  styles: Object.fromEntries(
    KINDS.map((k) => [k, style(k[0] === 'h' || k === 'title' ? { b: true, pt: 18 } : k === 'code' ? { font: 'Menlo', bg: '#f2f2f2' } : {})])
  ) as Record<DocxKind, DocxStyle>,
  rule: '#bbbbbb',
  blocks,
  pics
})
const p = (text: string, o: Partial<DocxPara> = {}): DocxPara => ({ t: 'p', kind: 'p', runs: [{ t: 'text', text }], ...o })

// a 1×1 PNG
const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0)
)

async function open(pg: DocxPage, pictures: (Uint8Array | null)[] = [], letter = false): Promise<{ doc: string; zip: JSZip; files: string[] }> {
  const buf = await buildDocx({ page: pg, pictures, letter, title: 'A note' })
  const zip = await JSZip.loadAsync(buf)
  const doc = await zip.file('word/document.xml')!.async('string')
  return { doc, zip, files: Object.keys(zip.files) }
}

describe('buildDocx', () => {
  it('writes headings as Word headings, so they show in the outline', async () => {
    const { doc, zip } = await open(page([p('Name', { kind: 'title' }), p('Part one', { kind: 'h1' }), p('Body')]))
    expect(doc).toContain('<w:pStyle w:val="Title"/>')
    expect(doc).toContain('<w:pStyle w:val="Heading1"/>')
    const styles = await zip.file('word/styles.xml')!.async('string')
    expect(styles).toMatch(/w:styleId="Heading1"[\s\S]*?<w:outlineLvl w:val="0"\/>/)
    // the plain page's font is named as one every computer has
    expect(styles).toContain('w:ascii="Arial"')
  })

  it('starts each numbered list at its own first number, and keeps bullets apart', async () => {
    const list = (id: number, ordered: boolean, start = 1) => ({ id, level: 0, ordered, start })
    const { doc, zip } = await open(
      page([
        p('one', { list: list(1, true) }),
        p('two', { list: list(1, true) }),
        p('a heading between', { kind: 'h2' }),
        p('one again', { list: list(2, true) }),
        p('from three', { list: list(3, true, 3) }),
        p('bullet', { list: list(4, false) })
      ])
    )
    const ids = [...doc.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1])
    expect(ids).toHaveLength(5)
    expect(ids[0]).toBe(ids[1]) // one list
    expect(ids[2]).not.toBe(ids[0]) // a second list counts from 1 again
    expect(new Set(ids).size).toBe(4)
    const numbering = await zip.file('word/numbering.xml')!.async('string')
    expect(numbering).toContain('<w:start w:val="3"/>')
    expect(numbering).toContain('w:val="•"')
  })

  // Bug scan 2026-12-07, item 16: a numbered list inside a numbered list read a., b. from
  // 1 whatever it said; the note, the PDF and the web page show 1., 2. from its own start.
  it('numbers a list inside a list 1, 2 from its own start, as the note does', async () => {
    const { zip } = await open(
      page([
        p('outer', { list: { id: 1, level: 0, ordered: true, start: 1 } }),
        p('inner three', { list: { id: 2, level: 1, ordered: true, start: 3 } }),
        p('inner four', { list: { id: 2, level: 1, ordered: true, start: 3 } }),
        p('deeper', { list: { id: 3, level: 2, ordered: true, start: 1 } })
      ])
    )
    const numbering = await zip.file('word/numbering.xml')!.async('string')
    expect(numbering).not.toMatch(/lowerLetter|lowerRoman/)
    const level1Of3 = numbering.match(/<w:lvl w:ilvl="1"[^>]*>[\s\S]*?<\/w:lvl>/g)!.find((l) => l.includes('<w:start w:val="3"/>'))
    expect(level1Of3).toBeDefined()
    expect(level1Of3).toContain('<w:numFmt w:val="decimal"/>')
  })

  it('keeps ticked boxes, highlight colour, text colour, strike and links', async () => {
    const { doc, zip } = await open(
      page([
        { t: 'p', kind: 'p', task: 0, runs: [{ t: 'text', text: '☑ done' }] },
        {
          t: 'p',
          kind: 'p',
          runs: [
            { t: 'text', text: 'marked', bg: '#fff3a3' },
            { t: 'text', text: 'red', color: '#c0392b' },
            { t: 'text', text: 'gone', s: true },
            { t: 'text', text: 'site', link: 'https://example.com/a?b=1&c=2' }
          ]
        }
      ])
    )
    expect(doc).toContain('☑ done')
    expect(doc).toMatch(/<w:shd [^>]*w:fill="FFF3A3"/)
    expect(doc).toContain('<w:color w:val="C0392B"/>')
    expect(doc).toContain('<w:strike/>')
    expect(doc).toContain('<w:hyperlink')
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    expect(rels).toContain('Target="https://example.com/a?b=1&amp;c=2"')
    expect(rels).toContain('TargetMode="External"')
  })

  it('puts pictures in the file, and names one it could not read instead of breaking', async () => {
    const { doc, files } = await open(
      page(
        [
          { t: 'p', kind: 'p', runs: [{ t: 'pic', n: 0, w: 300, h: 150, alt: 'Chart' }] },
          { t: 'p', kind: 'p', runs: [{ t: 'pic', n: 1, w: 10, h: 10, alt: 'Formula' }] }
        ],
        [
          { kind: 'shot', n: 0 },
          { kind: 'shot', n: 1 }
        ]
      ),
      [PNG, Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])]
    )
    expect(files.filter((f) => f.startsWith('word/media/'))).toHaveLength(1)
    expect(doc).toContain('<w:drawing>')
    expect(doc).toContain('[Formula]')
  })

  it('never makes a picture wider than the page', async () => {
    const { doc } = await open(page([{ t: 'p', kind: 'p', runs: [{ t: 'pic', n: 0, w: 2000, h: 1000, alt: '' }] }], [{ kind: 'shot', n: 0 }]), [PNG])
    const cx = Number(/<wp:extent cx="(\d+)"/.exec(doc)?.[1])
    // A4 less 17 mm each side = 176 mm
    expect(cx / 36000).toBeLessThanOrEqual(176.5)
    expect(cx / 36000).toBeGreaterThan(170)
  })

  it('writes a table with a header row Word repeats on every page', async () => {
    const cell = (text: string, kind: DocxKind = 'td'): DocxPara[] => [{ t: 'p', kind, runs: [{ t: 'text', text }] }]
    const { doc } = await open(
      page([
        {
          t: 'table',
          widths: [0.25, 0.75],
          rows: [
            { head: true, cells: [cell('Name', 'th'), cell('Notes', 'th')] },
            { head: false, cells: [cell('Rome'), cell('Visit')] },
            { head: false, cells: [cell('Short row')] }
          ]
        }
      ])
    )
    expect(doc).toContain('<w:tbl>')
    expect(doc).toContain('<w:tblHeader/>')
    expect(doc.match(/<w:gridCol /g)).toHaveLength(2)
    // the short row is filled out, so Word doesn't draw a ragged table
    expect(doc.match(/<w:tc>/g)).toHaveLength(6)
  })

  it('jumps from a link to the note it names when a folder is saved together', async () => {
    const { doc } = await open(
      page([
        { t: 'p', kind: 'p', runs: [{ t: 'text', text: 'See Rome', anchor: 'n1' }] },
        { t: 'p', kind: 'h1', pageBreak: true, runs: [{ t: 'mark', name: 'n1' }, { t: 'text', text: 'Rome' }] }
      ])
    )
    expect(doc).toContain('w:anchor="n1"')
    expect(doc).toMatch(/<w:bookmarkStart [^>]*w:name="n1"/)
    expect(doc).toContain('<w:pageBreakBefore/>')
  })

  it('uses US Letter paper when asked, A4 otherwise', async () => {
    expect((await open(page([p('x')]))).doc).toContain('w:w="11906" w:h="16838"')
    expect((await open(page([p('x')]), [], true)).doc).toContain('w:w="12240" w:h="15840"')
  })

  it('leaves out characters a Word file cannot hold, keeping the rest', async () => {
    const { doc } = await open(page([p('a\u0001b\u0008c 🙂 \uD83D d')]))
    expect(doc).toContain('abc 🙂  d')
    expect(doc.includes('\u0001') || doc.includes('\u0008')).toBe(false)
  })

  it('still writes a file for an empty note', async () => {
    const { doc } = await open(page([]))
    expect(doc).toContain('<w:body>')
  })
})

describe('wordFont', () => {
  it('names fonts every computer has for the plain page, and keeps a space font', () => {
    expect(wordFont('Helvetica Neue')).toBe('Arial')
    expect(wordFont('system-ui')).toBe('Arial')
    expect(wordFont('Menlo', true)).toBe('Courier New')
    expect(wordFont('Inter')).toBe('Inter')
    expect(wordFont('JetBrains Mono', true)).toBe('JetBrains Mono')
  })
})

describe('wordText / pictureType', () => {
  it('keeps whole emoji and drops half of one', () => {
    expect(wordText('x🙂y')).toBe('x🙂y')
    expect(wordText('x\uD83Dy')).toBe('xy')
    expect(wordText('x\uDE42y')).toBe('xy')
  })
  it('tells a picture by its first bytes', () => {
    expect(pictureType(PNG)).toBe('png')
    expect(pictureType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg')
    expect(pictureType(new TextEncoder().encode('<svg xmlns='))).toBeNull()
  })
})
