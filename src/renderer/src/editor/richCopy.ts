import type { EditorState, Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import DOMPurify from 'dompurify'
import { noteBodyHtml } from '../print/noteHtml'
import { readLook } from '../print/page'
import { baseName } from '../../../shared/links'
import { chartTitle } from '../../../shared/charts'
import { linkHandlersFacet } from './linkEnv'
import { isRaw } from './rawView'
import { selectionMarkdown } from './copyMarkdown'

// Copy with formatting (Reuben, 2026-11-26: "pasting into Google Docs, Word, Pages or an email
// keeps the headings, bold, lists, ticked boxes, links and highlight colours. Pasting somewhere
// plain … still gives clean text with no symbols").
//
// One copy puts three things on the clipboard, and the app pasted into picks the one it reads:
//
//   text/html   — for Docs, Word, Pages, Mail. Made from the selection's markdown by Save as's
//                 converter (print/noteHtml.ts), then rebuilt with only plain tags and INLINE
//                 styles: another app knows nothing of `hl-amber`, so a colour goes in as the
//                 colour itself, in its light-theme value (the one that reads on a white page).
//                 A ticked box is ☑ / ☐ — the one form every one of those apps keeps.
//   text/plain  — for a search box or a plain field: the words you see, no `**`, no `#`, no
//                 bullets. In Markdown pro's raw view it is the markdown, which is what you see.
//   MARKDOWN    — the markdown itself, under the app's own name, for pasting back into a note.
//                 Without it a copy from one note to another would lose its formatting now that
//                 text/plain is bare words. richPaste reads it.
//
// "Copy without formatting" (right-click) puts only the bare words.
//
// The few colours written below (#bbbbbb rules, #f2f2f2 code ground) are a WHITE PAGE's, like
// print/page.ts's printCss: they go to another app, where the app's theme variables don't exist.

/** The clipboard type the markdown travels under, between notes. */
export const MARKDOWN_TYPE = 'application/x-notealise-markdown'

/** The highlight and text colours, as a white page shows them. The palette is fixed, so read once. */
let colours: { hl: Record<string, string>; tc: Record<string, string> } | null = null
function paletteOnPaper(): { hl: Record<string, string>; tc: Record<string, string> } {
  if (!colours) {
    const t = readLook('plain').theme
    colours = { hl: t.hl, tc: t.tc }
  }
  return colours
}

const HEX = /^#[0-9a-f]{3,8}$|^rgba?\([\d\s.,%]+\)$/i
/** Only `color` and `background-color` from a note's own style attribute, and only real colours. */
function colourStyle(style: string | null): string {
  if (!style) return ''
  const out: string[] = []
  for (const part of style.split(';')) {
    const m = /^\s*(color|background-color|background)\s*:\s*(.+?)\s*$/i.exec(part)
    if (m && HEX.test(m[2])) out.push(`${m[1].toLowerCase() === 'color' ? 'color' : 'background-color'}:${m[2]}`)
  }
  return out.join(';')
}

/** A recording's or a picture's name, as the page shows it. */
function mediaName(el: Element): string {
  const named = el.getAttribute('data-name') || el.getAttribute('alt')
  if (named) return named
  const src = el.getAttribute('src') ?? el.querySelector('source')?.getAttribute('src') ?? ''
  let t = src
  try {
    t = decodeURIComponent(src)
  } catch {
    /* a stray % — use it as written */
  }
  return baseName(t).replace(/\.[A-Za-z0-9]{1,5}$/, '')
}

/** A text's words — without the space a task's box leaves before them (the box brings its own). */
function afterBox(text: Node): string {
  const t = text.textContent ?? ''
  const prev = text.previousSibling
  return prev instanceof Element && prev.tagName === 'INPUT' ? t.replace(/^\s+/, '') : t
}

/** A list item with its own tick box (not one in a list inside it). */
const isTask = (li: Element): boolean => Array.from(li.querySelectorAll('input[type="checkbox"]')).some((b) => b.closest('li') === li)

/** A ```mermaid block standing on its own (one inside a list or quote stays code, as in the note). */
const isChart = (el: Element): boolean =>
  el.tagName === 'PRE' && !!el.querySelector(':scope > code.language-mermaid') && !el.parentElement?.closest('li, blockquote')

const MONO = 'font-family:Menlo,Consolas,"Courier New",monospace'
/** Tags another app may have as they are. Everything else is unwrapped to its contents. */
const KEEP = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'del', 's', 'u', 'sup', 'sub', 'br', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td'])
const STYLE: Record<string, string> = {
  blockquote: 'margin:0 0 0 0.2em;padding-left:0.9em;border-left:3px solid #bbbbbb;color:#555555',
  pre: `${MONO};background-color:#f2f2f2;padding:6px 8px;white-space:pre-wrap`,
  code: `${MONO};background-color:#f2f2f2`,
  table: 'border-collapse:collapse',
  th: 'border:1px solid #bbbbbb;padding:4px 8px;text-align:left;font-weight:bold',
  td: 'border:1px solid #bbbbbb;padding:4px 8px;text-align:left'
}

/** The note's HTML, rebuilt for another app: plain tags, inline colours, no app machinery. */
function forOtherApps(node: Node, out: Node, doc: Document): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out.appendChild(doc.createTextNode(afterBox(child)))
      continue
    }
    if (!(child instanceof Element)) continue
    const tag = child.tagName.toLowerCase()
    const put = (name: string, style = ''): Element => {
      const el = doc.createElement(name)
      if (style) el.setAttribute('style', style)
      out.appendChild(el)
      return el
    }
    if (tag === 'input') {
      if (child.getAttribute('type') === 'checkbox') out.appendChild(doc.createTextNode(child.hasAttribute('checked') ? '☑ ' : '☐ '))
      continue
    }
    if (tag === 'math') {
      // As its TeX (`x^2`): the one form every app shows the same. MathML broke into a letter per
      // line in macOS's own reader (TextEdit, Pages) and Google Docs drops it.
      out.appendChild(doc.createTextNode(child.querySelector('annotation')?.textContent ?? child.textContent ?? ''))
      continue
    }
    if (tag === 'img' || tag === 'audio' || tag === 'video') {
      const label = tag === 'audio' ? 'Voice note' : tag === 'video' ? 'Video' : 'Picture'
      const name = mediaName(child)
      put('em', 'color:#555555').textContent = name.toLowerCase().startsWith(label.toLowerCase()) ? name : `${label}: ${name}`
      continue
    }
    if (tag === 'a') {
      const href = child.getAttribute('href') ?? ''
      if (/^(https?:|mailto:)/i.test(href)) {
        const a = put('a')
        a.setAttribute('href', href)
        forOtherApps(child, a, doc)
      } else forOtherApps(child, out, doc) // a link to another note or file means nothing there
      continue
    }
    if (tag === 'mark' || tag === 'span') {
      const cls = Array.from(child.classList)
      const { hl, tc } = paletteOnPaper()
      const styles: string[] = []
      for (const c of cls) {
        if (c.startsWith('hl-') && hl[c.slice(3)]) styles.push(`background-color:${hl[c.slice(3)]}`)
        if (c.startsWith('tc-') && tc[c.slice(3)]) styles.push(`color:${tc[c.slice(3)]}`)
      }
      const own = colourStyle(child.getAttribute('style'))
      if (own) styles.push(own)
      if (tag === 'mark' && !styles.length) styles.push('background-color:#fff3a3')
      // a [[note link]] is just its words out there
      forOtherApps(child, styles.length ? put('span', styles.join(';')) : out, doc)
      continue
    }
    if (tag === 'ul' || tag === 'ol') {
      // Task lines leave the list and become lines of their own with their box: other apps draw a
      // bullet beside the box whatever the list's style says. Plain items stay a list.
      let list: Element | null = null
      for (const li of Array.from(child.children)) {
        if (li.tagName !== 'LI') continue
        if (isTask(li)) {
          list = null
          forOtherApps(li, put('p', 'margin:0'), doc)
        } else {
          if (!list) {
            list = put(tag)
            const start = child.getAttribute('start')
            if (tag === 'ol' && start) list.setAttribute('start', start)
          }
          const item = doc.createElement('li')
          list.appendChild(item)
          forOtherApps(li, item, doc)
        }
      }
      continue
    }
    if (isChart(child)) {
      // A chart is drawn by a worker and isn't ready the instant ⌘C is pressed: its name, like a picture.
      const title = chartTitle(child.textContent ?? '')
      put('p').appendChild(doc.createElement('em')).textContent = title ? `Chart: ${title}` : 'Chart'
      continue
    }
    if (tag === 'pre' || tag === 'blockquote' || tag === 'table' || tag === 'th' || tag === 'td') {
      forOtherApps(child, put(tag, STYLE[tag]), doc)
      continue
    }
    if (tag === 'code') {
      // inside a code block the block carries the look
      forOtherApps(child, child.parentElement?.tagName === 'PRE' ? out : put('code', STYLE.code), doc)
      continue
    }
    if (tag === 'summary') {
      forOtherApps(child, put('p').appendChild(doc.createElement('strong')), doc)
      continue
    }
    if (tag === 'details' || tag === 'div') {
      forOtherApps(child, put('div'), doc)
      continue
    }
    if (KEEP.has(tag)) forOtherApps(child, put(tag), doc)
    else forOtherApps(child, out, doc)
  }
}

const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'tr', 'pre', 'hr', 'summary', 'div'])
const CONTAINERS = new Set(['ul', 'ol', 'table', 'thead', 'tbody', 'blockquote', 'details'])

/** The words a reader sees, line by line: no bullets, no boxes, no marks. A table's cells are
 *  split by tabs (so they paste into a spreadsheet's cells), a nested list item is indented, a
 *  formula is its TeX, and only two paragraphs side by side get a blank line between them. */
export function plainWords(root: Node): string {
  const lines: string[] = []
  let line = ''
  let last = ''
  let depth = 0
  const flush = (): void => {
    if (line.trim() !== '') lines.push(line.replace(/[ \t]+$/, ''))
    line = ''
  }
  const walk = (node: Node): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent ?? ''
        const parent = (child.parentElement?.tagName ?? '').toLowerCase()
        if (child.parentElement?.closest('pre')) {
          const parts = text.replace(/\n$/, '').split('\n')
          parts.forEach((p, i) => {
            if (i) {
              lines.push(line)
              line = ''
            }
            line += p
          })
          continue
        }
        // the line breaks between tags in the HTML are not the note's
        if (!text.trim() && (CONTAINERS.has(parent) || parent === 'tr' || node === root)) continue
        line += afterBox(child).replace(/\s*\n\s*/g, ' ')
        continue
      }
      if (!(child instanceof Element)) continue
      const tag = child.tagName.toLowerCase()
      if (tag === 'input' || tag === 'img' || tag === 'audio' || tag === 'video' || tag === 'style' || isChart(child)) continue
      if (tag === 'br') {
        lines.push(line.replace(/[ \t]+$/, ''))
        line = ''
        continue
      }
      if (tag === 'math') {
        line += child.querySelector('annotation')?.textContent ?? child.textContent ?? ''
        continue
      }
      if (tag === 'td' || tag === 'th') {
        if (child.previousElementSibling) line += '\t'
        walk(child)
        continue
      }
      if (tag === 'ul' || tag === 'ol') {
        flush()
        depth++
        walk(child)
        depth--
        last = 'list'
        continue
      }
      if (BLOCKS.has(tag)) {
        flush()
        if (tag === 'p' && last === 'p') lines.push('')
        if (tag === 'li') line = '  '.repeat(Math.max(0, depth - 1))
        walk(child)
        flush()
        last = tag
        continue
      }
      if (CONTAINERS.has(tag)) {
        flush()
        walk(child)
        flush()
        continue
      }
      walk(child)
    }
  }
  walk(root)
  flush()
  return lines.join('\n').replace(/^\n+|\n+$/g, '')
}

/** A selection's markdown, as the three things a copy puts on the clipboard. */
export function clipboardForms(md: string): { html: string; plain: string } {
  // A selection starting on a `---` rule must not be read as a note's settings block.
  const body = /^\s*---\s*(\n|$)/.test(md) ? '\n' + md : md
  const frag = DOMPurify.sanitize(noteBodyHtml(body), {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['style', 'form', 'button', 'select', 'textarea', 'link', 'meta', 'base', 'script', 'iframe'],
    FORBID_ATTR: ['srcset'],
    // A formula's TeX rides inside its MathML: kept, so the plain text can be the TeX and the HTML
    // can drop it (without these the TeX is left as loose text and shows twice).
    ADD_TAGS: ['semantics', 'annotation'],
    ADD_ATTR: ['encoding']
  })
  const out = document.createElement('div')
  forOtherApps(frag, out, document)
  return { html: `<meta charset="utf-8">${out.innerHTML}`, plain: plainWords(frag) }
}

/** Put the selection on the clipboard. `wordsOnly` is "Copy without formatting". */
export function writeClipboard(data: DataTransfer, md: string, state: EditorState, wordsOnly = false): void {
  const { html, plain } = clipboardForms(md)
  const nl = (s: string): string => s.split('\n').join(state.lineBreak)
  data.clearData()
  data.setData('text/plain', nl(isRaw(state) && !wordsOnly ? md : plain))
  if (wordsOnly) return
  data.setData('text/html', html)
  data.setData(MARKDOWN_TYPE, md)
}

/** The copy was made in the note's own text, not in a box drawn inside it (a cell, a field). */
function inNoteText(view: EditorView, target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null
  if (!el || !view.contentDOM.contains(el)) return false
  return !el.closest('input, textarea') && el.closest('[contenteditable]') === view.contentDOM
}

/** Set for one copy by "Copy without formatting". */
let wordsOnlyNext = false

function onCopy(e: ClipboardEvent, view: EditorView, cut: boolean): boolean {
  if (!e.clipboardData || e.defaultPrevented || !inNoteText(view, e.target)) return false
  const md = selectionMarkdown(view.state)
  if (md === null) return false // nothing selected: the editor copies the line, as it always has
  try {
    writeClipboard(e.clipboardData, md, view.state, wordsOnlyNext)
  } catch {
    return false // whatever went wrong, the ordinary copy still happens
  }
  e.preventDefault()
  if (cut && !view.state.readOnly) {
    view.dispatch({ ...view.state.replaceSelection(''), userEvent: 'delete.cut', scrollIntoView: true })
  }
  return true
}

/** Copy the selection from a menu: the same copy as ⌘C, through the same handler. */
export function copySelection(view: EditorView, wordsOnly: boolean): void {
  view.focus()
  wordsOnlyNext = wordsOnly
  try {
    document.execCommand('copy')
  } finally {
    wordsOnlyNext = false
  }
}

const NORM = (s: string): string => s.replace(/\r\n?/g, '\n')

/** Pasting a copy from a note: the markdown, so it lands with its formatting. When the markdown and
 *  the plain text are the same (a bare address, words with no formatting) the ordinary paste — and
 *  everything it does with an address — runs exactly as before. */
export const richPaste: Extension = EditorView.domEventHandlers({
  paste(e, view) {
    const cd = e.clipboardData
    if (!cd || e.defaultPrevented || !inNoteText(view, e.target)) return false
    const md = cd.getData(MARKDOWN_TYPE)
    if (!md || NORM(md) === NORM(cd.getData('text/plain'))) return false
    let text = NORM(md)
    for (const f of view.state.facet(EditorView.clipboardInputFilter)) text = f(text, view.state)
    e.preventDefault()
    view.dispatch({ ...view.state.replaceSelection(text), userEvent: 'input.paste', scrollIntoView: true })
    return true
  }
})

/** The same for a box drawn inside the note — a table cell, the maths box, a name field: the raw text
 *  goes in, exactly as a paste did before copies carried bare words. Those boxes are textareas the
 *  editor's own handlers never see (their widgets ignore events), so this listens on the editor's
 *  outer element, early. Inserted as typing, so the box's own undo and its input handler run. */
export const richPasteInBoxes = ViewPlugin.fromClass(
  class {
    onPaste = (e: ClipboardEvent): void => {
      const t = e.target
      if (!(t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) || t.readOnly || t.disabled) return
      const cd = e.clipboardData
      const md = cd?.getData(MARKDOWN_TYPE)
      if (!cd || !md || NORM(md) === NORM(cd.getData('text/plain'))) return
      e.preventDefault()
      document.execCommand('insertText', false, NORM(md))
    }
    constructor(readonly view: EditorView) {
      view.dom.addEventListener('paste', this.onPaste, true)
    }
    destroy(): void {
      this.view.dom.removeEventListener('paste', this.onPaste, true)
    }
  }
)

/** ⌘C / ⌘X with formatting, and the right-click menu on selected words. */
export const richCopy: Extension = EditorView.domEventHandlers({
  copy: (e, view) => onCopy(e, view, false),
  cut: (e, view) => onCopy(e, view, true),
  contextmenu(e, view) {
    if (e.defaultPrevented || !inNoteText(view, e.target)) return false
    const at = view.posAtCoords({ x: e.clientX, y: e.clientY })
    const hit = at !== null && view.state.selection.ranges.some((r) => !r.empty && at >= r.from && at <= r.to)
    const handlers = view.state.facet(linkHandlersFacet)?.current
    if (!hit || !handlers) return false
    e.preventDefault()
    handlers.menu(e.clientX, e.clientY, [
      { label: 'Copy', run: () => copySelection(view, false) },
      { label: 'Copy without formatting', run: () => copySelection(view, true) }
    ])
    return true
  }
})
