// Documents in a folder (docs/plans/file-tabs.md): how they are listed, read for
// their tab, and — text and CSV only — saved back. Against a real temporary
// vault, like vault.test.ts, because the boundary and the bytes on disk are what
// is being checked.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs, symlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { listTree, setVaultRoot, writeTextDoc } from './vault'
import { csvShape, csvSheet, readDocument, readDocumentResult, unpacksUnder, xmlText } from './docView'
import { csvText, docViewOf } from '../shared/docs'
import type { TreeNode } from '../shared/types'

let root: string
let outside: string

beforeEach(async () => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'docview-test-')))
  root = path.join(base, 'vault')
  outside = path.join(base, 'outside')
  await fs.mkdir(path.join(root, 'Biology'), { recursive: true })
  await fs.mkdir(outside)
  setVaultRoot(root)
})
afterEach(async () => {
  await fs.rm(path.dirname(root), { recursive: true, force: true }).catch(() => {})
})

const put = (rel: string, data: string | Buffer): Promise<void> => fs.writeFile(path.join(root, rel), data)
const onDisk = (rel: string): Promise<Buffer> => fs.readFile(path.join(root, rel))

/** An .xlsx the way Excel lays one out: two sheets (one hidden), shared words,
 *  a number, a percentage, a date, a custom date, a TRUE, an inline word. */
async function xlsx(): Promise<Buffer> {
  const z = new JSZip()
  z.file('[Content_Types].xml', '<Types/>')
  z.file(
    'xl/workbook.xml',
    '<workbook><workbookPr/><sheets>' +
      '<sheet name="Marks &amp; grades" sheetId="1" r:id="rId1"/>' +
      '<sheet name="Secret" sheetId="2" state="hidden" r:id="rId2"/>' +
      '<sheet name="Second" sheetId="3" r:id="rId3"/>' +
      '</sheets></workbook>'
  )
  z.file(
    'xl/_rels/workbook.xml.rels',
    '<Relationships>' +
      '<Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="ws" Target="worksheets/sheet2.xml"/>' +
      '<Relationship Id="rId3" Type="ws" Target="/xl/worksheets/sheet3.xml"/>' +
      '</Relationships>'
  )
  z.file(
    'xl/sharedStrings.xml',
    '<sst><si><t>Name</t></si><si><r><t>Sco</t></r><r><t xml:space="preserve">re </t></r></si><si><t>Ada &lt;3</t></si></sst>'
  )
  z.file(
    'xl/styles.xml',
    '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy;@"/></numFmts>' +
      '<cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="9"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="2"/></cellXfs></styleSheet>'
  )
  z.file(
    'xl/worksheets/sheet1.xml',
    '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>0.30000000000000004</v></c><c r="C2" s="1"><v>0.75</v></c>' +
      '<c r="D2" s="2"><v>45981</v></c><c r="E2" s="3"><v>45982</v></c><c r="F2" t="b"><v>1</v></c>' +
      '<c r="H2" t="inlineStr"><is><t>far</t></is></c><c r="I2" s="4"><f>B2*2</f><v>3.14159</v></c></row>' +
      '<row r="4"><c r="A4"/></row>' +
      '</sheetData></worksheet>'
  )
  z.file('xl/worksheets/sheet2.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>hidden</t></is></c></row></sheetData></worksheet>')
  z.file('xl/worksheets/sheet3.xml', '<worksheet><sheetData><row r="3"><c r="B3"><v>7</v></c></row></sheetData></worksheet>')
  return z.generateAsync({ type: 'nodebuffer' })
}

/** The smallest .docx Word's own reader opens: a paragraph, a heading. */
async function docx(): Promise<Buffer> {
  const z = new JSZip()
  z.file(
    '[Content_Types].xml',
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  )
  z.file(
    '_rels/.rels',
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  )
  z.file(
    'word/document.xml',
    '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>Cells and membranes</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>underlined</w:t></w:r></w:p>' +
      '</w:body></w:document>'
  )
  return z.generateAsync({ type: 'nodebuffer' })
}

describe('the sidebar lists documents beside notes', () => {
  it('as their own kind, with a size, and leaves pictures out', async () => {
    await put('Biology/Cells.md', '# Cells')
    await put('Biology/Handout.pdf', '%PDF-1.4 fake')
    await put('Biology/Marks.xlsx', 'x')
    await put('Biology/photo.png', 'png')
    await put('Biology/run.sh', 'echo')
    const bio = (await listTree()).find((n) => n.name === 'Biology') as TreeNode
    const kids = bio.children!.map((n) => [n.name, n.type])
    expect(kids).toEqual([
      ['Cells.md', 'file'],
      ['Handout.pdf', 'doc'],
      ['Marks.xlsx', 'doc']
    ])
    expect(bio.children![1].size).toBe(13)
    expect(bio.children![1].preview).toBeUndefined()
  })

  it('folders first, then notes and documents together by name', async () => {
    await fs.mkdir(path.join(root, 'Biology', 'Zoo'))
    await put('Biology/B.md', '')
    await put('Biology/A.pdf', '')
    await put('Biology/C.md', '')
    const bio = (await listTree()).find((n) => n.name === 'Biology') as TreeNode
    expect(bio.children!.map((n) => n.name)).toEqual(['Zoo', 'A.pdf', 'B.md', 'C.md'])
  })
})

describe('reading a document for its tab', () => {
  it('a spreadsheet: shared and rich words, numbers, %, dates, TRUE, gaps; hidden sheets left out', async () => {
    await put('Biology/Marks.xlsx', await xlsx())
    const d = await readDocument('Biology/Marks.xlsx')
    if (d.kind !== 'sheet') throw new Error(d.kind)
    expect(d.editable).toBe(false)
    expect(d.sheets.map((s) => s.name)).toEqual(['Marks & grades', 'Second'])
    expect(d.sheets[0].rows).toEqual([
      ['Name', 'Score '],
      ['Ada <3', '0.3', '75%', '2025-11-20', '2025-11-21', 'TRUE', '', 'far', '3.14']
    ])
    expect(d.sheets[1].rows).toEqual([[], [], ['', '7']])
  })

  it('a Word file becomes a page of HTML, underline kept', async () => {
    await put('Biology/Essay.docx', await docx())
    const d = await readDocument('Biology/Essay.docx')
    if (d.kind !== 'word') throw new Error(d.kind)
    expect(d.html).toContain('Cells and membranes')
    expect(d.html).toContain('<u>underlined</u>')
  })

  it('a text file: editable when it is UTF-8 and whole; not when it is another encoding', async () => {
    await put('Biology/notes.txt', '﻿café\r\nline two\r\n')
    const t = await readDocument('Biology/notes.txt')
    expect(t).toEqual({ kind: 'text', text: 'café\r\nline two\r\n', cut: false, editable: true })
    await put('Biology/old.txt', Buffer.from([0x63, 0x61, 0x66, 0xe9])) // "café" in Windows-1252
    const o = await readDocument('Biology/old.txt')
    expect(o).toMatchObject({ kind: 'text', text: 'café', editable: false })
  })

  it('a CSV: its own separator, quotes, a line break inside quotes', async () => {
    await put('Biology/list.csv', 'name;note\n"Ada";"said ""hi"""\n"Bo";"two\nlines"\n')
    const d = await readDocument('Biology/list.csv')
    if (d.kind !== 'sheet') throw new Error(d.kind)
    expect(d.editable).toBe(true)
    expect(d.csv).toEqual({ sep: ';', endsWithBreak: true })
    expect(d.sheets[0].rows).toEqual([
      ['name', 'note'],
      ['Ada', 'said "hi"'],
      ['Bo', 'two\nlines']
    ])
  })

  it('refuses a note, a picture, a PDF, a missing file and a link out of the vault — saying why, never throwing', async () => {
    await put('Biology/Cells.md', '# Cells')
    await put('Biology/photo.png', 'png')
    await put('Biology/Handout.pdf', '%PDF')
    expect(await readDocumentResult('Biology/Cells.md')).toEqual({ kind: 'error', reason: 'unreadable' })
    expect(await readDocumentResult('Biology/photo.png')).toEqual({ kind: 'error', reason: 'unreadable' })
    expect(await readDocumentResult('Biology/Handout.pdf')).toEqual({ kind: 'error', reason: 'unreadable' })
    expect(await readDocumentResult('Biology/gone.txt')).toEqual({ kind: 'error', reason: 'gone' })
    expect(await readDocumentResult('../outside/x.txt')).toEqual({ kind: 'error', reason: 'unreadable' })
    if (process.platform !== 'win32') {
      // A file link needs admin rights on Windows (CLAUDE.md gotcha); the folder
      // boundary itself is vault.test.ts's.
      await fs.writeFile(path.join(outside, 'secret.txt'), 'PRIVATE')
      symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'Biology', 'lure.txt'))
      expect(await readDocumentResult('Biology/lure.txt')).toEqual({ kind: 'error', reason: 'unreadable' })
    }
  })

  it('a damaged Excel file says it cannot be shown', async () => {
    await put('Biology/broken.xlsx', 'not a zip at all')
    expect(await readDocumentResult('Biology/broken.xlsx')).toEqual({ kind: 'error', reason: 'unreadable' })
  })
})

describe('saving an edited text or CSV file back where it is', () => {
  it('keeps the file’s Windows line endings and its byte-order mark', async () => {
    await put('Biology/notes.txt', '﻿one\r\ntwo\r\n')
    await writeTextDoc('Biology/notes.txt', 'one\ntwo changed\n')
    expect((await onDisk('Biology/notes.txt')).toString('utf8')).toBe('﻿one\r\ntwo changed\r\n')
  })

  it('a CSV edit round-trips: written in the file’s shape and read back the same', async () => {
    const text = 'name,note\nAda,"a, b"\n'
    await put('Biology/list.csv', text)
    const sheet = csvSheet(text)
    sheet.rows[1][1] = 'said "hi"'
    sheet.rows.push(['Bo', ' padded'])
    await writeTextDoc('Biology/list.csv', csvText(sheet.rows, csvShape(text)))
    const back = (await onDisk('Biology/list.csv')).toString('utf8')
    expect(back).toBe('name,note\nAda,"said ""hi"""\nBo," padded"\n')
    expect(csvSheet(back).rows).toEqual(sheet.rows)
  })

  // Windows pass 2026-12-09 (bug scan 2026-12-07, item 29): Excel writes rows with \r\n and a
  // two-line address with a bare \n inside its quotes. An edit anywhere turned that \n into \r\n,
  // and Excel then read the cell with a hidden extra character.
  it('an Excel CSV edit keeps each break inside a cell as it was; only rows take the file’s ending', async () => {
    const excel = '﻿Name,Address\r\nAnn,"1 High Street\nLeeds"\r\nBob,Flat 2\r\n'
    await put('Biology/excel.csv', excel)
    const text = excel.slice(1)
    const sheet = csvSheet(text)
    sheet.rows[2][1] = 'Flat 3'
    await writeTextDoc('Biology/excel.csv', csvText(sheet.rows, csvShape(text)))
    expect((await onDisk('Biology/excel.csv')).toString('utf8')).toBe('﻿Name,Address\r\nAnn,"1 High Street\nLeeds"\r\nBob,Flat 3\r\n')
    // and the other way round: a \r\n inside a cell of a \n file stays \r\n
    const lf = 'a,b\n1,"x\r\ny"\n2,z\n'
    await put('Biology/lf.csv', lf)
    const s2 = csvSheet(lf)
    s2.rows[2][1] = 'zz'
    await writeTextDoc('Biology/lf.csv', csvText(s2.rows, csvShape(lf)))
    expect((await onDisk('Biology/lf.csv')).toString('utf8')).toBe('a,b\n1,"x\r\ny"\n2,zz\n')
  })

  it('an Excel CSV with more breaks inside cells than rows keeps its row endings (bug scan 2026-12-11, item 19)', async () => {
    const excel = 'Name,Address\r\nAnn,"1 High Street\nFlat 2\nLeeds\nLS1"\r\nBob,"2 Low Road\nYork\nYO1"\r\n'
    await put('Biology/addr.csv', excel)
    const sheet = csvSheet(excel)
    sheet.rows[2][0] = 'Rob'
    await writeTextDoc('Biology/addr.csv', csvText(sheet.rows, csvShape(excel)))
    expect((await onDisk('Biology/addr.csv')).toString('utf8')).toBe(excel.replace('Bob', 'Rob'))
  })

  it('never writes anything but a .txt or .csv, never makes a file, never follows a link out', async () => {
    await put('Biology/Handout.pdf', '%PDF-1.4')
    await put('Biology/Cells.md', '# Cells')
    await expect(writeTextDoc('Biology/Handout.pdf', 'x')).rejects.toThrow()
    await expect(writeTextDoc('Biology/Cells.md', 'x')).rejects.toThrow()
    await expect(writeTextDoc('Biology/new.txt', 'x')).rejects.toThrow()
    await expect(fs.stat(path.join(root, 'Biology', 'new.txt'))).rejects.toThrow()
    expect((await onDisk('Biology/Handout.pdf')).toString()).toBe('%PDF-1.4')
    if (process.platform !== 'win32') {
      await fs.writeFile(path.join(outside, 'secret.txt'), 'PRIVATE')
      symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'Biology', 'lure.txt'))
      await expect(writeTextDoc('Biology/lure.txt', 'pwned')).rejects.toThrow()
      expect(await fs.readFile(path.join(outside, 'secret.txt'), 'utf8')).toBe('PRIVATE')
    }
  })
})

describe('small pieces', () => {
  it('which documents a tab can draw', () => {
    expect(docViewOf('a/b/Handout.PDF')).toBe('pdf')
    expect(docViewOf('Essay.docx')).toBe('word')
    expect(docViewOf('Marks.xlsx')).toBe('sheet')
    expect(docViewOf('list.csv')).toBe('csv')
    expect(docViewOf('notes.txt')).toBe('text')
    expect(docViewOf('Slides.pptx')).toBeNull() // listed, opened in its own app
    expect(docViewOf('Cells.md')).toBeNull()
    expect(docViewOf('.pdf')).toBeNull()
  })

  it('XML text: entities, numbers, Excel’s _x000D_', () => {
    expect(xmlText('a &amp; b &lt;c&gt; &#233; &#x263A; _x000D_')).toBe('a & b <c> é ☺ \r')
    expect(xmlText('&bogus; &#0;')).toBe('&bogus; &#0;')
  })

  it('a CSV with a tab separator, no line break at the end, and a quote mid-cell', () => {
    const t = 'a\tb\nx"y\tz'
    expect(csvShape(t)).toEqual({ sep: '\t', endsWithBreak: false })
    expect(csvSheet(t).rows).toEqual([
      ['a', 'b'],
      ['x"y', 'z']
    ])
  })

  // Bug scan 2026-12-07, item 2: commas inside quotes counted, so a European Excel `;` file
  // read as one column and an edit merged every quoted row into one cell.
  it('a `;` CSV whose first row has a quoted comma keeps its columns, and an edit keeps them', () => {
    const t = '"Müller, Hans";Berlin\n"Smith, Jo";London\nLee;Leeds\n'
    expect(csvShape(t).sep).toBe(';')
    const rows = csvSheet(t).rows
    expect(rows[0]).toEqual(['Müller, Hans', 'Berlin'])
    rows.push(['New', 'York'])
    // the first row keeps its quotes; later rows are written as the writer always wrote them
    expect(csvText(rows, csvShape(t))).toBe('"Müller, Hans";Berlin\nSmith, Jo;London\nLee;Leeds\nNew;York\n')
    expect(csvSheet(csvText(rows, csvShape(t))).rows).toEqual(rows)
  })

  it('a `;` CSV with a title line or a blank line first keeps its columns through an edit (bug scan 2026-12-11, item 17)', () => {
    for (const top of ['Kontoauszug Dezember\n', '\n', 'Statement, December\n'.replace('Statement, December', '"Statement, December"')]) {
      const t = top + '"Müller, Hans";Berlin\nSchmidt;Bonn\n'
      expect(csvShape(t).sep).toBe(';')
      const rows = csvSheet(t).rows
      expect(rows[1]).toEqual(['Müller, Hans', 'Berlin'])
      rows[2][1] = 'Köln'
      const out = csvText(rows, csvShape(t))
      expect(out).toBe(top + '"Müller, Hans";Berlin\nSchmidt;Köln\n')
      expect(csvSheet(out).rows).toEqual(rows) // and it reads the same next time
    }
  })

  it('written back, a first row holding another separator is quoted, so the file reads the same next time', () => {
    const shape = { sep: ';', endsWithBreak: true }
    const out = csvText([['Müller, Hans', 'Berlin'], ['Lee, Jo', 'Leeds']], shape)
    expect(out).toBe('"Müller, Hans";Berlin\nLee, Jo;Leeds\n') // only the first row needs it
    expect(csvShape(out).sep).toBe(';')
    expect(csvSheet(out).rows).toEqual([['Müller, Hans', 'Berlin'], ['Lee, Jo', 'Leeds']])
  })

  it('the separator ignores a line break inside quotes and a doubled quote, and ties go to the comma', () => {
    expect(csvShape('"a;\nb";"c""d";e,f\n1;2;3').sep).toBe(';')
    expect(csvShape('5" disk;x,y\n').sep).toBe(',') // one each: the comma, as before
    expect(csvShape('a,b,c\n1;2;3;4;5').sep).toBe(',') // only the first row decides
    expect(csvShape('').sep).toBe(',')
  })
})

// Security test, 2026-11-27: a zip's declared sizes can lie, and jszip unpacked a lying entry whole before refusing
// it (a 1 MB .xlsx took 1.3 GB). The size is now counted as it unpacks and stopped at the limit.
describe('unpacksUnder (security test 2026-11-27)', () => {
  const lying = async (bytes: number): Promise<Buffer> => {
    const z = new JSZip()
    z.file('xl/worksheets/sheet1.xml', Buffer.alloc(bytes, 0x41))
    const buf = Buffer.from(await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
    // Claim 100 bytes in the entry's own header and in the zip's list of entries.
    buf.writeUInt32LE(100, 22)
    buf.writeUInt32LE(100, buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 24)
    return buf
  }

  it('stops a zip that claims to be small and is not', async () => {
    const zip = await JSZip.loadAsync(await lying(20 * 1024 * 1024))
    expect(await unpacksUnder(zip, 5 * 1024 * 1024)).toBe(false)
  })

  it('passes an honest file under the limit', async () => {
    const z = new JSZip()
    z.file('word/document.xml', '<w:document/>')
    z.folder('word/media')
    expect(await unpacksUnder(await JSZip.loadAsync(await z.generateAsync({ type: 'nodebuffer' })), 1024)).toBe(true)
  })
})
