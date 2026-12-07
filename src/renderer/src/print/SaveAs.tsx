import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../icons'
import type { InstalledFont } from '../../../shared/fonts'
import { prepareNote, previewDoc, readLook, saveNote, usesLetter, type PreparedNote, type PrintMode, type SaveFormat } from './page'
import { previewPdf, type PageSetup } from './page'
import type { PaperChoice } from './paper'
import { Tick } from '../settings/primitives'
import { formatDate } from '../intl'
import { LARGE_FILE_BYTES, packRecordings, sizeWords, webBodyOf, type WebBody } from './voicePack'

// Save as… / Print… for a note (Reuben, 2026-11-03: "a notealise menu to choose
// what and how you want to save it, and what format ... make it a really nice
// interface"). One window: the page itself on the left, drawn from the note as it
// will be saved; the choices on the right; Save… opens the computer's own save
// box. Print… opens the same window without the format choice.
//
// The preview IS the page — the same body and stylesheet main saves or prints
// (print/page.ts), in a frame that runs nothing (`sandbox` without
// allow-scripts). It shares the app's origin only so the app's own font files
// load in it.
//
// In the confirm window's frame (`.confirm-backdrop`) and `aria-modal`, so the
// app's shortcuts don't act on the notes behind it.

export type SaveAsMode = 'save' | 'print'

interface Props {
  path: string
  mode: SaveAsMode
  /** the note's text — the open copy if it has one */
  readText: () => Promise<string>
  /** A whole folder instead of one note (`path` is the folder): makes its one page
   *  (print/folderPage.ts). `readText` is not used then. */
  prepareFolder?: () => Promise<PreparedNote>
  /** the choices last used, so the window opens on them */
  format: 'pdf' | 'html' | 'docx'
  look: PrintMode
  /** the paper choices last used (PDF and Print only) — A4 or Letter starts as
   *  the computer's region */
  paper: PaperChoice
  /** Settings → General's time zone, for the date at the head of each page */
  timezone: string
  onChoose: (format: 'pdf' | 'html' | 'docx', look: PrintMode, paper: PaperChoice) => void
  /** saved or sent to the printer: the window closes and App says where it went */
  onDone: (result: { saved: string } | { printed: true }) => void
  onClose: () => void
}

/** The paged preview's frame, the shape of one page and as big as the well
 *  allows, so the PDF reader's whole-page view fills it edge to edge — its own
 *  dark ground then shows only between pages, as you scroll. */
function pdfSheet(box: { w: number; h: number }, letter: boolean): React.CSSProperties {
  const tall = letter ? 11 / 8.5 : 297 / 210
  const h = Math.max(0, Math.min(box.h - 24 - 16, (box.w - 48) * tall))
  return { width: Math.round(h / tall), height: Math.round(h) }
}

/** How much room a scroll bar takes from what it scrolls: 15 on Windows, 0 where bars
 *  float over the page (a Mac's usual setting). Read from an empty frame, because the app
 *  restyles its own scroll bars and the PDF reader's is the computer's. */
function scrollBarWidth(): number {
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  f.tabIndex = -1
  f.style.cssText = 'position:absolute;left:-9999px;top:0;width:100px;height:100px;border:0;visibility:hidden'
  document.body.appendChild(f)
  try {
    const root = f.contentDocument?.documentElement
    if (!root) return 0
    root.style.overflowY = 'scroll'
    return Math.max(0, 100 - root.clientWidth)
  } finally {
    f.remove()
  }
}

/** Width of the sheet the preview lays out at, in CSS pixels: A4 or Letter for
 *  paper, a browser window's reading width for a web page. */
const SHEET_PX = { a4: 794, letter: 816, web: 920 }

function Choice({
  on,
  onPick,
  icon,
  title,
  line
}: {
  on: boolean
  onPick: () => void
  icon: IconName
  title: string
  line: string
}): React.JSX.Element {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className={'saveas-choice' + (on ? ' on' : '')}>
      <span className="saveas-choice-icon" aria-hidden="true">
        <Icon name={icon} className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="saveas-choice-title">{title}</span>
        <span className="saveas-choice-line">{line}</span>
      </span>
      <span className="saveas-radio" aria-hidden="true" />
    </button>
  )
}

export function SaveAs({ path, mode, readText, prepareFolder, format: format0, look: look0, paper: paper0, timezone, onChoose, onDone, onClose }: Props): React.JSX.Element {
  const [note, setNote] = useState<PreparedNote | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [format, setFormat] = useState<'pdf' | 'html' | 'docx'>(format0)
  const [look, setLook] = useState<PrintMode>(look0)
  const [busy, setBusy] = useState(false)
  const [installed, setInstalled] = useState<InstalledFont[]>([])
  const shown: SaveFormat = mode === 'print' ? 'print' : format
  // PDF and Print have pages, so they get the paper choices and a preview that is
  // the PDF itself; a web page has neither (Reuben, 2026-11-26).
  const paged = shown === 'pdf' || shown === 'print'
  const [paper, setPaper] = useState<PaperChoice>(paper0)
  // The date at the head of each page: today, fixed as the window opens, so the
  // preview and the saved page say the same.
  const date = useMemo(() => formatDate(Date.now(), 'full', timezone) ?? '', [timezone])
  const page = useMemo<PageSetup>(() => ({ ...paper, date }), [paper, date])

  // Both looks are read once, as the window opens: reading one flips the page's
  // theme for an instant (page.ts `readLight`), which must not happen while you
  // click between them.
  const looks = useMemo(() => ({ plain: readLook('plain'), look: readLook('look') }), [])

  useEffect(() => {
    let live = true
    ;(prepareFolder ? prepareFolder() : readText().then((text) => prepareNote(text, path)))
      .then((n) => live && setNote(n))
      .catch(() => live && setFailed(prepareFolder ? 'The notes in this folder could not be read.' : 'This note could not be read.'))
    window.api
      .listInstalledFonts()
      .then((f) => live && setInstalled(f))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [path, readText, prepareFolder])

  // The sheet is laid out at its real width and scaled down to fit the well, so
  // the preview wraps lines exactly where the saved page will.
  const well = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = well.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const sheetPx = shown === 'html' ? SHEET_PX.web : usesLetter() ? SHEET_PX.letter : SHEET_PX.a4
  const pad = shown === 'html' ? 0 : 24
  const scale = box.w ? Math.min(1, (box.w - pad * 2) / sheetPx) : 0.5
  // A web page plays its voice notes (print/voicePack.ts): the players are added
  // once, when the window first shows the web page. A folder stays labels.
  const [web, setWeb] = useState<WebBody | null>(null)
  const webFor = shown === 'html' && note && !note.folder ? note : null
  useEffect(() => {
    if (!webFor || web) return
    let live = true
    webBodyOf(webFor.body)
      .then((w) => live && setWeb(w))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [webFor, web])
  const shownNote = useMemo(() => (note && webFor && web ? { ...note, body: web.html } : note), [note, webFor, web])
  const srcDoc = useMemo(
    () => (shownNote ? previewDoc(shownNote, looks[look], shown, installed) : ''),
    [shownNote, looks, look, shown, installed]
  )

  // The paged preview is the real PDF, made by main the way Save makes it
  // (page.ts `previewPdf`) — the only way to show where pages break and what the
  // margins say. Remade a moment after each change; the last one stays up until
  // the next has drawn, so a click never blanks the page.
  const [pdf, setPdf] = useState<{ url: string; pages: number; letter: boolean } | null>(null)
  const [pdfNext, setPdfNext] = useState<{ url: string; pages: number; letter: boolean } | null>(null)
  const [pdfFailed, setPdfFailed] = useState(false)
  const hadPdf = useRef(false)
  useEffect(() => {
    if (!note || !paged) return
    let live = true
    const t = setTimeout(
      () => {
        previewPdf(note, looks[look], shown, page)
          .then((r) => {
            if (!live) return
            if (r.ok) {
              setPdfFailed(false)
              setPdfNext({ url: r.url, pages: r.pages, letter: page.letter })
            } else if (r.reason !== 'superseded') setPdfFailed(true)
          })
          .catch(() => live && setPdfFailed(true))
      },
      hadPdf.current ? 120 : 0
    )
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [note, looks, look, shown, page, paged])
  // Main holds the one latest preview; let it go when the window does.
  useEffect(
    () => () => {
      void window.api.printPreview(null).catch(() => {})
    },
    []
  )
  const showPdf = (): void => {
    // The reader has loaded; give it a moment to draw the first page before the
    // old one is taken away.
    window.setTimeout(() => {
      setPdfNext((next) => {
        if (next) {
          hadPdf.current = true
          setPdf(next)
        }
        return null
      })
    }, 150)
  }

  const [bar, setBar] = useState(0)
  useLayoutEffect(() => setBar(scrollBarWidth()), [])

  const boxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    boxRef.current?.focus()
  }, [])
  const before = useRef<Element | null>(document.activeElement)
  const close = (): void => {
    const el = before.current
    onClose()
    if (el instanceof HTMLElement && el.isConnected) requestAnimationFrame(() => el.focus())
  }
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      closeRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const go = async (): Promise<void> => {
    if (!note || busy) return
    setBusy(true)
    setFailed(null)
    onChoose(format, look, paper)
    try {
      // A web page's recordings are read and packed in only now, as it is saved.
      const saved = webFor && web ? { ...note, body: await packRecordings(web.html) } : note
      const res = await saveNote(saved, looks[look], shown, page)
      if (res.ok === 'saved') onDone({ saved: res.path })
      else if (res.ok === 'printed') onDone({ printed: true })
      else if (res.ok === 'failed') {
        setFailed(mode === 'print' ? 'It could not be printed. Nothing was sent.' : `It could not be saved. ${res.reason}`)
      }
      // cancelled in the computer's own box: stay open, as you left it
    } catch {
      setFailed(mode === 'print' ? 'It could not be printed. Nothing was sent.' : 'It could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const action = mode === 'print' ? 'Print…' : 'Save…'
  return (
    <div className="confirm-backdrop" onClick={close}>
      <div
        className="saveas"
        role="dialog"
        aria-modal="true"
        aria-label={`${mode === 'print' ? 'Print' : 'Save'} ${note?.title ?? ''}`}
        ref={boxRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !(e.target instanceof HTMLButtonElement)) {
            e.preventDefault()
            void go()
          }
        }}
      >
        <div ref={well} className={'saveas-well' + (shown === 'html' ? ' web' : '')} aria-label="Preview">
          {note && paged && (
            <div
              className={'saveas-pdf' + (bar ? ' bars' : '')}
              style={{ ...pdfSheet(box, (pdfNext ?? pdf)?.letter ?? paper.letter), '--bar': `${bar}px` } as React.CSSProperties}
            >
              {[pdf, pdfNext].map(
                (p, i) =>
                  p && (
                    <iframe
                      key={p.url}
                      title="Preview"
                      // the reader's own bar and page list hidden: this is a preview, not a reader
                      src={`${p.url}#toolbar=0&navpanes=0&view=Fit`}
                      tabIndex={-1}
                      className={(i === 1 ? 'next' : '') + (p.pages > 1 ? ' many' : '')}
                      onLoad={i === 1 ? showPdf : undefined}
                    />
                  )
              )}
            </div>
          )}
          {note && !paged && (
            <div
              className="saveas-sheet"
              style={{ width: sheetPx * scale, height: shown === 'html' ? box.h : box.h - pad }}
            >
              <iframe
                title="Preview"
                sandbox="allow-same-origin"
                srcDoc={srcDoc}
                tabIndex={-1}
                style={{
                  width: sheetPx,
                  height: (shown === 'html' ? box.h : box.h - pad) / scale,
                  transform: `scale(${scale})`
                }}
              />
            </div>
          )}
          {note && paged && pdf && (
            <p className="saveas-caption">
              {pdf.letter ? 'US Letter' : 'A4'} · {pdf.pages} {pdf.pages === 1 ? 'page' : 'pages'}
            </p>
          )}
          {note && paged && !pdf && pdfFailed && <p className="saveas-wait">The preview couldn't be made.</p>}
          {((!note && !failed) || (note && paged && !pdf && !pdfFailed)) && <p className="saveas-wait">Making the page…</p>}
        </div>

        <div className="saveas-side">
          <header className="saveas-head">
            <div className="min-w-0">
              <div className="prompt-title mb-0">{mode === 'print' ? 'Print' : 'Save as'}</div>
              <div className="truncate text-[12.5px] text-ink-500">
                {note?.title ?? ' '}
                {note?.folder && ` · ${note.folder.notes} ${note.folder.notes === 1 ? 'note' : 'notes'}`}
              </div>
            </div>
            <button className="saveas-x" aria-label="Close" data-tip="Close" onClick={close}>
              <Icon name="x" className="h-4 w-4" />
            </button>
          </header>

          <div className="saveas-choices">
            {mode === 'save' && (
              <div role="radiogroup" aria-label="Format">
                <p className="saveas-label">Format</p>
                <Choice
                  on={format === 'pdf'}
                  onPick={() => setFormat('pdf')}
                  icon="doc"
                  title="PDF"
                  line="A fixed page, ready to hand in, email or print."
                />
                <Choice
                  on={format === 'html'}
                  onPick={() => setFormat('html')}
                  icon="globe"
                  title="Web page"
                  line="One HTML file that opens in any browser."
                />
                <Choice
                  on={format === 'docx'}
                  onPick={() => setFormat('docx')}
                  icon="fileLines"
                  title="Word document"
                  line="Opens in Word, Pages and Google Docs, ready to edit."
                />
              </div>
            )}
            <div role="radiogroup" aria-label="Page">
              <p className="saveas-label">Page</p>
              <Choice
                on={look === 'plain'}
                onPick={() => setLook('plain')}
                icon="text"
                title="Plain page"
                line="Black on white, in a plain font. Best for handing in."
              />
              <Choice
                on={look === 'look'}
                onPick={() => setLook('look')}
                icon="sliders"
                title="Keep my look"
                line="This space's fonts and colours, on white paper."
              />
            </div>
            {paged && (
              <div>
                <div className="saveas-paper-row">
                  <p className="saveas-label">Paper</p>
                  <div className="saveas-seg" role="radiogroup" aria-label="Paper size">
                    {(
                      [
                        [false, 'A4'],
                        [true, 'US Letter']
                      ] as const
                    ).map(([letter, label]) => (
                      <button
                        key={label}
                        type="button"
                        role="radio"
                        aria-checked={paper.letter === letter}
                        className={paper.letter === letter ? 'on' : ''}
                        onClick={() => setPaper((p) => ({ ...p, letter }))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="saveas-ticks">
                  <Tick on={paper.numbers} onClick={() => setPaper((p) => ({ ...p, numbers: !p.numbers }))} label="Page numbers" />
                  <Tick
                    on={paper.header}
                    onClick={() => setPaper((p) => ({ ...p, header: !p.header }))}
                    label="Title and date at the top"
                  />
                </div>
              </div>
            )}
            {note?.folder && (
              <p className="saveas-aside">
                {shown === 'html'
                  ? 'The notes follow one another, each under its name.'
                  : 'Each note starts on a new page, under its name.'}{' '}
                A link to another note in the folder jumps to it.
                {note.folder.otherFiles > 0 &&
                  (note.folder.otherFiles === 1
                    ? " The one other file here isn't a note, so it's left out."
                    : ` The ${note.folder.otherFiles} other files here aren't notes, so they're left out.`)}
                {note.folder.unread.length > 0 &&
                  ` ${note.folder.unread.join(', ')} couldn't be read, so ${note.folder.unread.length === 1 ? 'it is' : 'they are'} left out.`}
              </p>
            )}
            {webFor && !!web?.tooBig && (
              <p className="saveas-aside">
                {web.tooBig === 1
                  ? "One recording is too big to fit in the file, so it shows as a label with its name."
                  : `${web.tooBig} recordings are too big to fit in the file, so they show as labels with their names.`}
              </p>
            )}
            {webFor
              ? web?.hasStandIns && (
                  <p className="saveas-aside">Videos can't go in a web page, so each one shows as a label with its name.</p>
                )
              : note?.hasStandIns && (
                  <p className="saveas-aside">Voice notes and videos can't go on a page, so each one shows as a label with its name.</p>
                )}
          </div>

          <footer className="saveas-foot">
            {failed && <p className="saveas-failed">{failed}</p>}
            {/* Beside Save, not among the side notes, where a long page of choices hides it. */}
            {webFor && web && web.bytes > LARGE_FILE_BYTES && (
              <p className="saveas-aside mb-2">This file will be {sizeWords(web.bytes)}, which may be too big to email.</p>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={close}>Cancel</button>
              <button className="primary" disabled={!note || busy} onClick={() => void go()}>
                <Icon name={mode === 'print' ? 'printer' : 'export'} className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" />
                {busy ? (mode === 'print' ? 'Printing…' : 'Saving…') : action}
              </button>
            </div>
          </footer>
        </div>
      </div>
    </div>
  )
}
