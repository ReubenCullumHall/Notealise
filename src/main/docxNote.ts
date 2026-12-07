import { BrowserWindow, type Rectangle } from 'electron'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  AlignmentType,
  Bookmark,
  BorderStyle,
  Document,
  ExternalHyperlink,
  ImageRun,
  InternalHyperlink,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ILevelsOptions,
  type IParagraphOptions,
  type IParagraphStyleOptions,
  type ParagraphChild
} from 'docx'
import { SHOT_ATTR, walkPage, type DocxBlock, type DocxKind, type DocxPage, type DocxPara, type DocxRun, type DocxStyle, type DocxText } from './docxWalk'

// Save as → Word document (2026-11-26). The renderer's page — the same body and
// stylesheet the PDF is printed from — is opened in a sealed window exactly as
// main/printNote.ts opens it for a PDF; docxWalk.ts reads it into paragraphs and
// runs; maths, flow charts and pictures Word can't take are photographed from that
// window; `buildDocx` writes the file with the `docx` library (MIT, bundled into
// main — it is a devDependency, so electron-vite packs the ~250 KB it uses instead
// of shipping its 20 MB folder).
//
// A Word file names its fonts; it doesn't carry them. The plain page's fonts
// become Arial and Courier New, which Word, Pages and Google Docs all have. "Keep
// my look" names the space's own fonts, and a computer without them shows its own.

// ---------------------------------------------------------------------------
// Writing the file (pure: tested in docxNote.test.ts)
// ---------------------------------------------------------------------------

/** The page's font → the name written in the file. */
export function wordFont(name: string, mono = false): string {
  const n = name.trim()
  const k = n.toLowerCase()
  if (!n || /^(system-ui|-apple-system|blinkmacsystemfont|sans-serif|serif|ui-sans-serif|ui-serif)$/.test(k)) return mono ? 'Courier New' : 'Arial'
  if (/^(helvetica neue|helvetica|segoe ui|sf pro( text| display)?)$/.test(k)) return 'Arial'
  if (/^(menlo|monaco|consolas|sf mono|ui-monospace|monospace|courier)$/.test(k)) return 'Courier New'
  return n.slice(0, 31) // Word's own limit on a font name
}

/** Characters XML 1.0 can't hold (a stray control character in a note would make
 *  the whole file unreadable), and lone halves of an emoji pair. */
export function wordText(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) continue
    if (c === 0xfffe || c === 0xffff) continue
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s[i] + s[i + 1]
        i++
      }
      continue
    }
    if (c >= 0xdc00 && c <= 0xdfff) continue
    out += s[i]
  }
  return out
}

const hexOk = (c: string | undefined): string | undefined => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1).toUpperCase() : undefined)
const twips = (cssPx: number): number => Math.max(0, Math.round(cssPx * 15))
const halfPt = (pt: number): number => Math.max(2, Math.round(pt * 2))

/** A4 or US Letter, with the PDF's margins (18 mm top and bottom, 17 mm sides). */
function pageOf(letter: boolean): { width: number; height: number; margin: { top: number; bottom: number; left: number; right: number } } {
  const mm = (v: number): number => Math.round((v / 25.4) * 1440)
  return {
    width: letter ? 12240 : 11906,
    height: letter ? 15840 : 16838,
    margin: { top: mm(18), bottom: mm(18), left: mm(17), right: mm(17) }
  }
}

const STYLE_ID: Record<DocxKind, string> = {
  title: 'Title',
  h1: 'Heading1',
  h2: 'Heading2',
  h3: 'Heading3',
  h4: 'Heading4',
  h5: 'Heading5',
  h6: 'Heading6',
  p: 'Normal',
  quote: 'Quote',
  code: 'Code',
  th: 'TableHead',
  td: 'TableText'
}
const STYLE_NAME: Record<DocxKind, string> = {
  title: 'Title',
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  h4: 'Heading 4',
  h5: 'Heading 5',
  h6: 'Heading 6',
  p: 'Normal',
  quote: 'Quote',
  code: 'Code',
  th: 'Table Heading',
  td: 'Table Text'
}

function styleRun(s: DocxStyle, kind: DocxKind): IParagraphStyleOptions['run'] {
  const mono = kind === 'code'
  const fill = hexOk(s.bg)
  return {
    font: wordFont(s.font, mono),
    size: halfPt(s.pt),
    color: hexOk(s.color),
    bold: s.b,
    italics: s.i,
    // a heading's own highlight ("Keep my look") sits behind its words, as on the page
    ...(fill && kind !== 'code' ? { shading: { type: ShadingType.CLEAR, fill, color: 'auto' } } : {})
  }
}

function paragraphStyles(page: DocxPage): IParagraphStyleOptions[] {
  const out: IParagraphStyleOptions[] = []
  for (const kind of Object.keys(STYLE_ID) as DocxKind[]) {
    const s = page.styles[kind]
    if (kind === 'p') {
      // Normal is written out as well as the document's defaults: Quick Look (and so
      // Pages' preview) read the body's font from the style, not the defaults.
      out.push({
        id: 'Normal',
        name: 'Normal',
        quickFormat: true,
        run: styleRun(s, kind),
        paragraph: { spacing: { after: twips(s.after), line: Math.round(240 * Math.min(2.5, Math.max(1, s.leading))) } }
      })
      continue
    }
    const heading = kind === 'title' || kind[0] === 'h'
    const codeFill = kind === 'code' ? hexOk(s.bg) : undefined
    out.push({
      id: STYLE_ID[kind],
      name: STYLE_NAME[kind],
      basedOn: 'Normal',
      next: 'Normal',
      quickFormat: heading || kind === 'quote',
      run: styleRun(s, kind),
      paragraph: {
        spacing: { before: twips(s.before), after: twips(s.after), line: Math.round(240 * Math.min(2.5, Math.max(1, s.leading))) },
        ...(heading ? { keepNext: true, keepLines: true, outlineLevel: kind === 'title' ? 0 : Number(kind[1]) - 1 } : {}),
        ...(codeFill ? { shading: { type: ShadingType.CLEAR, fill: codeFill, color: 'auto' } } : {}),
        ...(kind === 'quote'
          ? { indent: { left: 240 }, border: { left: { style: BorderStyle.SINGLE, size: 18, color: hexOk(page.rule) ?? 'BBBBBB', space: 8 } } }
          : {})
      }
    })
  }
  return out
}

/** The list styles: one bulleted, and one numbered per start number a list in the note uses.
 *  Every numbered level counts 1, 2, 3 from the list's own start, as the note, the PDF and the
 *  web page show it — a list inside a list is its own list here (its own `instance`, one level
 *  each), so its start goes on whatever level it sits at. It read a., b. from 1 whatever the
 *  note said until bug scan 2026-12-07, item 16. */
const BULLETS = ['•', '◦', '▪']
function listLevels(ordered: boolean, start: number): ILevelsOptions[] {
  return Array.from({ length: 9 }, (_, level) => ({
    level,
    format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
    text: ordered ? `%${level + 1}.` : BULLETS[level % 3],
    start: ordered ? start : 1,
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 360 * (level + 1), hanging: 260 } } }
  }))
}

interface Build {
  page: DocxPage
  /** each picture as PNG/JPEG/GIF/BMP bytes, null if it couldn't be had */
  pictures: (Uint8Array | null)[]
  letter: boolean
  title: string
}

/** What kind of picture these bytes are, from their first bytes. */
export function pictureType(b: Uint8Array): 'png' | 'jpg' | 'gif' | 'bmp' | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif'
  if (b.length > 2 && b[0] === 0x42 && b[1] === 0x4d) return 'bmp'
  return null
}

export async function buildDocx({ page, pictures, letter, title }: Build): Promise<Buffer> {
  const geo = pageOf(letter)
  const contentTwips = geo.width - geo.margin.left - geo.margin.right
  const contentPx = contentTwips / 15

  const starts = new Set<number>()
  const visit = (blocks: DocxBlock[]): void => {
    for (const b of blocks) {
      if (b.t === 'p' && b.list?.ordered) starts.add(b.list.start)
      if (b.t === 'table') b.rows.forEach((r) => r.cells.forEach((c) => visit(c)))
    }
  }
  visit(page.blocks)
  const config = [
    { reference: 'bullets', levels: listLevels(false, 1) },
    ...[...starts].map((s) => ({ reference: `numbers-${s}`, levels: listLevels(true, s) }))
  ]
  // Each list in the note is its own list in Word, so its numbers start again.
  const instanceOf = new Map<number, number>()

  const text = (r: DocxText, para: DocxPara): TextRun => {
    const color = hexOk(r.color)
    const fill = hexOk(r.bg)
    const isLink = !!(r.link || r.anchor)
    return new TextRun({
      text: wordText(r.text),
      ...(r.b !== undefined ? { bold: r.b } : {}),
      ...(r.i !== undefined ? { italics: r.i } : {}),
      ...(r.s ? { strike: true } : {}),
      ...(r.u || isLink ? { underline: {} } : {}),
      ...(r.sup ? { superScript: true } : r.sub ? { subScript: true } : {}),
      ...(color ? { color } : {}),
      ...(fill ? { shading: { type: ShadingType.CLEAR, fill, color: 'auto' } } : {}),
      ...(r.font ? { font: wordFont(r.font, para.kind === 'code') } : {}),
      ...(r.pt ? { size: halfPt(r.pt) } : {})
    })
  }

  const runsOf = (para: DocxPara): ParagraphChild[] => {
    const out: ParagraphChild[] = []
    for (let i = 0; i < para.runs.length; i++) {
      const r: DocxRun = para.runs[i]
      if (r.t === 'br') out.push(new TextRun({ break: 1 }))
      else if (r.t === 'mark') out.push(new Bookmark({ id: r.name, children: [] }))
      else if (r.t === 'pic') {
        const bytes = pictures[r.n]
        const type = bytes ? pictureType(bytes) : null
        if (!bytes || !type) {
          if (r.alt) out.push(new TextRun({ text: wordText(`[${r.alt}]`) }))
          continue
        }
        // never wider than the page, as on the page
        const k = r.w > contentPx ? contentPx / r.w : 1
        out.push(
          new ImageRun({
            type,
            data: bytes,
            transformation: { width: Math.max(1, Math.round(r.w * k)), height: Math.max(1, Math.round(r.h * k)) },
            altText: { name: wordText(r.alt || 'Picture').slice(0, 100), description: wordText(r.alt || ''), title: wordText(r.alt || '') }
          })
        )
      } else if (r.link || r.anchor) {
        // consecutive runs to the same place are one link
        const group: DocxText[] = [r]
        while (i + 1 < para.runs.length) {
          const n = para.runs[i + 1]
          if (n.t !== 'text' || n.link !== r.link || n.anchor !== r.anchor) break
          group.push(n)
          i++
        }
        const children = group.map((g) => text(g, para))
        out.push(r.link ? new ExternalHyperlink({ link: r.link, children }) : new InternalHyperlink({ anchor: r.anchor as string, children }))
      } else out.push(text(r, para))
    }
    return out
  }

  const paragraph = (para: DocxPara, tight = false): Paragraph => {
    const opts: { -readonly [K in keyof IParagraphOptions]: IParagraphOptions[K] } = { children: runsOf(para) }
    if (tight) opts.spacing = { after: 0 }
    if (para.kind !== 'p') opts.style = STYLE_ID[para.kind]
    if (para.list) {
      const reference = para.list.ordered ? `numbers-${para.list.start}` : 'bullets'
      if (!instanceOf.has(para.list.id)) instanceOf.set(para.list.id, instanceOf.size + 1)
      opts.numbering = { reference, level: para.list.level, instance: instanceOf.get(para.list.id) }
    }
    const quoteIndent = para.quote ? 240 * para.quote : 0
    if (para.task !== undefined) opts.indent = { left: 360 * (para.task + 1) - 100 + quoteIndent }
    else if (para.cont !== undefined) opts.indent = { left: 360 * (para.cont + 1) + quoteIndent }
    else if (para.quote && para.kind !== 'quote') opts.indent = { left: quoteIndent }
    if (para.quote && para.kind !== 'quote') {
      opts.border = { left: { style: BorderStyle.SINGLE, size: 18, color: hexOk(page.rule) ?? 'BBBBBB', space: 8 } }
    }
    if (para.kind === 'quote') {
      // the bar written on the paragraph as well as its style: not every reader applies a style's border
      opts.border = { left: { style: BorderStyle.SINGLE, size: 18, color: hexOk(page.rule) ?? 'BBBBBB', space: 8 } }
      if (!opts.indent) opts.indent = { left: quoteIndent || 240 }
    }
    if (para.align === 'center') opts.alignment = AlignmentType.CENTER
    else if (para.align === 'right') opts.alignment = AlignmentType.RIGHT
    if (para.pageBreak) opts.pageBreakBefore = true
    if (para.rule) opts.border = { ...(opts.border ?? {}), bottom: { style: BorderStyle.SINGLE, size: 6, color: hexOk(page.rule) ?? 'BBBBBB', space: 6 } }
    return new Paragraph(opts)
  }

  const border = { style: BorderStyle.SINGLE, size: 4, color: hexOk(page.rule) ?? 'BBBBBB' }
  const children: (Paragraph | Table)[] = []
  const inList = (b: DocxBlock | undefined): boolean => !!b && b.t === 'p' && (!!b.list || b.task !== undefined || b.cont !== undefined)
  page.blocks.forEach((b, i) => {
    if (b.t === 'p') children.push(paragraph(b, inList(b) && inList(page.blocks[i + 1])))
    else children.push(...table(b))
  })
  if (!children.length) children.push(new Paragraph({ children: [] }))

  function table(b: Extract<DocxBlock, { t: 'table' }>): (Paragraph | Table)[] {
    const cols = Math.max(1, ...b.rows.map((r) => r.cells.length))
    const share = b.widths.length === cols ? b.widths : Array.from({ length: cols }, () => 1 / cols)
    const widths = share.map((s) => Math.max(400, Math.round(s * contentTwips)))
    const headFill = hexOk(page.styles.th.bg)
    return [
      new Table({
        width: { size: widths.reduce((a, c) => a + c, 0), type: WidthType.DXA },
        columnWidths: widths,
        borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
        rows: b.rows.map(
          (row) =>
            new TableRow({
              tableHeader: row.head,
              cantSplit: true,
              children: Array.from({ length: cols }, (_, c) => {
                const cell = row.cells[c] ?? [{ t: 'p' as const, kind: 'td' as const, runs: [] }]
                return new TableCell({
                  width: { size: widths[c], type: WidthType.DXA },
                  margins: { top: 60, bottom: 60, left: 120, right: 120 },
                  ...(row.head && headFill ? { shading: { type: ShadingType.CLEAR, fill: headFill, color: 'auto' } } : {}),
                  children: cell.map((c) => paragraph(c))
                })
              })
            })
        )
      }),
      // Word joins two tables that touch, and can't put the cursor after a table that ends the file.
      new Paragraph({ children: [], spacing: { after: 0 } })
    ]
  }

  const body = page.styles.p
  const doc = new Document({
    title: wordText(title).slice(0, 250),
    creator: 'Notealise',
    styles: {
      default: {
        document: {
          run: { font: wordFont(body.font), size: halfPt(body.pt), color: hexOk(body.color) },
          paragraph: { spacing: { after: twips(body.after), line: Math.round(240 * Math.min(2.5, Math.max(1, body.leading))) } }
        }
      },
      paragraphStyles: paragraphStyles(page)
    },
    numbering: { config },
    sections: [{ properties: { page: { size: { width: geo.width, height: geo.height }, margin: geo.margin } }, children }]
  })
  return Packer.toBuffer(doc)
}

// ---------------------------------------------------------------------------
// Reading the page and photographing what Word can't take as it is
// ---------------------------------------------------------------------------

/** How much larger than the page a photographed formula or chart is taken, so it
 *  stays sharp when the Word file is zoomed or printed. */
const SHOT_SCALE = 3

async function decodeDataUrl(src: string): Promise<Uint8Array | null> {
  const comma = src.indexOf(',')
  if (comma < 0) return null
  try {
    const bytes = Buffer.from(src.slice(comma + 1), 'base64')
    return pictureType(bytes) ? bytes : null
  } catch {
    return null
  }
}

/** One marked element, drawn alone on white at SHOT_SCALE and photographed, with
 *  its size on the page in CSS pixels. The copy keeps the element's own colour and
 *  size, and shrinks to what it draws — a formula on its own line is as wide as the
 *  formula, not the page. The original stays where it is. */
async function shoot(w: BrowserWindow, n: number): Promise<{ png: Uint8Array; w: number; h: number } | null> {
  const box = (await w.webContents.executeJavaScript(
    `(() => {
      const el = document.querySelector('[${SHOT_ATTR}="${n}"]')
      if (!el) return null
      if (!document.getElementById('docx-shot-style')) {
        const st = document.createElement('style')
        st.id = 'docx-shot-style'
        st.textContent = '::-webkit-scrollbar{display:none}html,body{overflow:hidden}'
        document.head.append(st)
      }
      const cs = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      const stage = document.createElement('div')
      stage.id = 'docx-stage'
      stage.style.cssText = 'position:fixed;left:6px;top:6px;z-index:2147483647;background:#fff;margin:0;padding:0;line-height:normal;width:max-content'
      const copy = el.cloneNode(true)
      copy.removeAttribute('${SHOT_ATTR}')
      copy.style.color = cs.color
      copy.style.fontSize = cs.fontSize
      copy.style.fontFamily = cs.fontFamily
      copy.style.margin = '0'
      copy.style.maxWidth = 'none'
      copy.style.maxHeight = 'none'
      if (el.tagName === 'IMG') {
        copy.style.display = 'block'
        copy.style.width = r.width + 'px'
        copy.style.height = r.height + 'px'
        copy.style.padding = cs.padding
      } else copy.style.display = 'math' // inline; any other display stops the formula being laid out as one
      stage.append(copy)
      document.body.append(stage)
      const natural = stage.getBoundingClientRect()
      const cw = Math.max(1, natural.width), ch = Math.max(1, natural.height)
      const zoom = Math.max(0.1, Math.min(${SHOT_SCALE}, (innerWidth - 20) / cw, (innerHeight - 20) / ch))
      stage.style.zoom = String(zoom)
      return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
        const s = stage.getBoundingClientRect()
        done({ x: s.left, y: s.top, width: s.width, height: s.height, w: cw, h: ch })
      })))
    })()`
  )) as (Rectangle & { w: number; h: number }) | null
  if (!box) return null
  try {
    const rect = {
      x: Math.max(0, Math.floor(box.x)),
      y: Math.max(0, Math.floor(box.y)),
      width: Math.max(1, Math.ceil(box.width)),
      height: Math.max(1, Math.ceil(box.height))
    }
    const img = await w.webContents.capturePage(rect)
    return img.isEmpty() ? null : { png: img.toPNG(), w: Math.round(box.w), h: Math.round(box.h) }
  } finally {
    await w.webContents.executeJavaScript(`document.getElementById('docx-stage')?.remove()`).catch(() => {})
  }
}

/** A photographed picture's size replaces the one read off the page. */
function resize(blocks: DocxBlock[], sizes: Map<number, { w: number; h: number }>): void {
  for (const b of blocks) {
    if (b.t === 'table') b.rows.forEach((r) => r.cells.forEach((c) => resize(c, sizes)))
    else
      for (const r of b.runs) {
        const s = r.t === 'pic' ? sizes.get(r.n) : undefined
        if (r.t === 'pic' && s) {
          r.w = s.w
          r.h = s.h
        }
      }
  }
}

/** The sealed page (built by main/printNote.ts, its policy and fonts inside it)
 *  → a Word file at `savePath`. */
export async function saveDocx(doc: string, title: string, letter: boolean, savePath: string): Promise<void> {
  let dir = ''
  let w: BrowserWindow | null = null
  try {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'notealise-print-'))
    const file = path.join(dir, 'note.html')
    await fs.writeFile(file, doc, 'utf8')
    // The same sealed window as a PDF's (printNote.ts): nothing in the page can run
    // or fetch. Only this file's own reading script runs in it, from here.
    w = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        // a hidden window still has to draw, or the photographs come back blank
        backgroundThrottling: false
      }
    })
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    await w.loadFile(file)
    await w.webContents.executeJavaScript('document.fonts.ready.then(() => true)')

    const page = (await w.webContents.executeJavaScript(
      // A bundler that keeps function names may call its own __name helper inside; the page has none.
      `(() => { const __name = (f) => f; return (${walkPage.toString()})() })()`
    )) as DocxPage
    if (!page || !Array.isArray(page.blocks) || !Array.isArray(page.pics)) throw new Error('The page could not be read.')

    const pictures: (Uint8Array | null)[] = []
    const sizes = new Map<number, { w: number; h: number }>()
    for (const [n, pic] of page.pics.entries()) {
      if (pic.kind === 'data') {
        pictures.push(await decodeDataUrl(String(pic.src)))
        continue
      }
      const shot = await shoot(w, Number(pic.n)).catch(() => null)
      pictures.push(shot?.png ?? null)
      if (shot) sizes.set(n, { w: shot.w, h: shot.h })
    }
    resize(page.blocks, sizes)

    const buf = await buildDocx({ page, pictures, letter, title })
    await fs.writeFile(savePath, buf)
  } finally {
    if (w && !w.isDestroyed()) w.destroy()
    if (dir) void fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
