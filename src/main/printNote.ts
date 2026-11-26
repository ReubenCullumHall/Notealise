import { app, BrowserWindow, dialog, net } from 'electron'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sanitizeFilename } from '../shared/filenames'
import {
  PRINT_CSP,
  PRINT_MAX_BYTES,
  cssWord,
  ownFontUrl,
  type PrintFontFace,
  type PrintNoteRequest,
  type PrintNoteResult,
  type PrintPreviewResult
} from '../shared/printNote'
import { saveDocx } from './docxNote'
import { listInstalledFonts } from './fonts'
import { holdPrintPreview } from './mediaProtocol'

// Save as (PDF or a web page) / Print. The renderer sends the note as a finished
// page body plus a stylesheet (shared/printNote.ts); this file seals it in a
// hidden window and does the job — or, for a web page, writes it as it is.
//
// THE SEALED WINDOW. A note can arrive from someone else, and its text can carry
// HTML. The renderer sanitises it, but the safety does not rest on that alone:
// the page is shown in a window with no Node, no preload, a content-security
// policy that allows nothing but `data:` pictures and fonts (PRINT_CSP), no way
// to navigate and no way to open another window. Nothing in the page can run or
// fetch, so it can only ever be drawn.
//
// THE PAGE LIVES IN A TEMP FILE, not a `data:` URL: Chromium refuses navigations
// to very large `data:` URLs, and a note with a few photos is well past them.
// The file is removed in `finally`, whatever happens.

async function readOwnFont(url: string): Promise<Buffer | null> {
  try {
    if (url.startsWith('file:')) return await fs.readFile(fileURLToPath(url.split(/[?#]/)[0]))
    const res = await net.fetch(url)
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null
  } catch {
    return null
  }
}

const mimeOf = (url: string): string => {
  const e = url.split(/[?#]/)[0].toLowerCase()
  return e.endsWith('.woff2') ? 'font/woff2' : e.endsWith('.woff') ? 'font/woff' : e.endsWith('.otf') ? 'font/otf' : 'font/ttf'
}

async function fontCss(req: PrintNoteRequest, pageUrl: string): Promise<string> {
  const out: string[] = []
  for (const f of (req.faces as PrintFontFace[]).slice(0, 24)) {
    if (!ownFontUrl(f.url, pageUrl)) continue
    const buf = await readOwnFont(f.url)
    if (!buf || buf.length > 8 * 1024 * 1024) continue
    out.push(
      `@font-face{font-family:'${cssWord(f.family)}';font-weight:${cssWord(f.weight) || 'normal'};` +
        `font-style:${cssWord(f.style) || 'normal'};src:url(data:${mimeOf(f.url)};base64,${buf.toString('base64')})}`
    )
  }
  const wanted = new Set(req.families.slice(0, 12).map((x) => String(x).toLowerCase()))
  if (wanted.size) {
    for (const f of await listInstalledFonts().catch(() => [])) {
      if (!wanted.has(f.family.toLowerCase())) continue
      out.push(`@font-face{font-family:'${cssWord(f.family)}';src:url(data:font/woff2;base64,${f.base64})}`)
    }
  }
  return out.join('\n')
}

/** The computer's own save box, for each format. */
const SAVE_BOX = {
  pdf: { title: 'Save as PDF', name: 'PDF', extensions: ['pdf'] },
  html: { title: 'Save as a web page', name: 'Web page', extensions: ['html', 'htm'] },
  docx: { title: 'Save as a Word document', name: 'Word document', extensions: ['docx'] }
} as const

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** `preview`: make the PDF and hand it over instead of asking where to save it —
 *  the Save as window's preview (`previewPrint`), made by exactly the path Save
 *  and Print take, so the pages it shows are the pages you get. */
export async function printNote(
  parent: BrowserWindow,
  req: PrintNoteRequest,
  preview?: (pdf: Buffer) => void
): Promise<PrintNoteResult> {
  if (
    !req ||
    (req.action !== 'pdf' && req.action !== 'html' && req.action !== 'docx' && req.action !== 'print') ||
    typeof req.html !== 'string' ||
    typeof req.css !== 'string' ||
    typeof req.title !== 'string' ||
    !Array.isArray(req.faces) ||
    !Array.isArray(req.families)
  ) {
    return { ok: 'failed', reason: 'bad request' }
  }
  if (req.html.length + req.css.length > PRINT_MAX_BYTES) {
    return { ok: 'failed', reason: 'This is too big to print in one go.' }
  }
  const title = req.title.trim() || 'Note'

  // Ask where to save BEFORE doing any work, so Cancel is instant.
  let savePath = ''
  if (!preview && req.action !== 'print') {
    const box = SAVE_BOX[req.action]
    const res = await dialog.showSaveDialog(parent, {
      title: box.title,
      defaultPath: path.join(app.getPath('documents'), `${sanitizeFilename(title).name}.${box.extensions[0]}`),
      filters: [{ name: box.name, extensions: [...box.extensions] }]
    })
    if (res.canceled || !res.filePath) return { ok: 'cancelled' }
    savePath = res.filePath
  }

  const doc =
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${PRINT_CSP}">` +
    `<title>${escapeHtml(title)}</title><style>${await fontCss(req, parent.webContents.getURL())}\n${req.css}</style>` +
    `</head><body>${req.html}</body></html>`

  // A web page is this same sealed page, kept as one file: pictures and fonts
  // are already inside it, and its policy still lets it load and run nothing
  // when it is opened in a browser.
  if (!preview && req.action === 'html') {
    try {
      await fs.writeFile(savePath, doc, 'utf8')
      return { ok: 'saved', path: savePath }
    } catch (e) {
      return { ok: 'failed', reason: e instanceof Error ? e.message : String(e) }
    }
  }

  // A Word file is read from this same sealed page (main/docxNote.ts).
  if (!preview && req.action === 'docx') {
    try {
      await saveDocx(doc, title, !!req.letter, savePath)
      return { ok: 'saved', path: savePath }
    } catch (e) {
      return { ok: 'failed', reason: e instanceof Error ? e.message : String(e) }
    }
  }

  let dir = ''
  let w: BrowserWindow | null = null
  try {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'notealise-print-'))
    const file = path.join(dir, 'note.html')
    await fs.writeFile(file, doc, 'utf8')

    w = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false
      }
    })
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    await w.loadFile(file)
    // Fonts and pictures are data: URLs but still decode after load; printing
    // before they do gives a page in the wrong font.
    await w.webContents.executeJavaScript('document.fonts.ready.then(() => true)')

    if (preview || req.action === 'pdf') {
      const pdf = await w.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true
      })
      if (preview) {
        preview(pdf)
        return { ok: 'saved', path: '' }
      }
      await fs.writeFile(savePath, pdf)
      return { ok: 'saved', path: savePath }
    }

    return await new Promise<PrintNoteResult>((resolve) => {
      w!.webContents.print({ silent: false, printBackground: true, pageSize: req.letter ? 'Letter' : 'A4' }, (ok, why) => {
        // Closing the dialog without printing reports failure with this word.
        if (!ok && /cancel/i.test(why)) resolve({ ok: 'cancelled' })
        else if (!ok) resolve({ ok: 'failed', reason: why })
        else resolve({ ok: 'printed' })
      })
    })
  } catch (e) {
    return { ok: 'failed', reason: e instanceof Error ? e.message : String(e) }
  } finally {
    if (w && !w.isDestroyed()) w.destroy()
    if (dir) void fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/** How many pages a PDF that `printToPDF` wrote has: one `/Type /Page` object
 *  each (the tree's own nodes are `/Pages`). For the preview's caption only. */
export function pdfPageCount(pdf: Uint8Array): number {
  return (Buffer.from(pdf).toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length
}

/** The Save as window's preview: the page as the PDF it would be saved as (or
 *  printed as — the printer is sent the same page), held by main and framed in
 *  the window from the media address. null lets the last one go. */
let previewTurn = 0

export async function previewPrint(parent: BrowserWindow, req: PrintNoteRequest | null): Promise<PrintPreviewResult> {
  // Main holds ONE preview. Choices clicked quickly start several; one that
  // finishes after a later one (or after the window closed) must not replace it,
  // or the frame showing the later one is left pointing at nothing.
  const turn = ++previewTurn
  if (!req) {
    holdPrintPreview(null)
    return { ok: false, reason: 'cleared' }
  }
  let made = null as Buffer | null
  const res = await printNote(parent, req, (pdf) => (made = pdf))
  if (turn !== previewTurn) return { ok: false, reason: 'superseded' }
  if (res.ok === 'failed') return { ok: false, reason: res.reason }
  if (!made) return { ok: false, reason: 'no page' }
  const url = holdPrintPreview(made)
  return url ? { ok: true, url, pages: pdfPageCount(made) } : { ok: false, reason: 'no page' }
}
