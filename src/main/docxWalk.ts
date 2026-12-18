// Save as → Word document: reading the finished page (2026-11-26).
//
// A Word file is not drawn, it is described — paragraphs, runs of text, lists,
// tables, pictures. The page the PDF is printed from already says all of that,
// with both looks applied by its own stylesheet, so this READS that page rather
// than parsing the note a second time: whatever the PDF shows bold, coloured or
// highlighted, the Word file has too, for either look, with no second copy of
// the rules to drift.
//
// `walkPage` runs INSIDE the sealed print window (main/docxNote.ts passes its
// source to executeJavaScript), so it is one self-contained function: no imports,
// no helpers outside it, nothing but the DOM. Its result is plain data.
//
// Pictures it cannot hand over as they are — maths (MathML has no picture until
// it is drawn), a flow chart (an SVG, which Pages and Google Docs don't take),
// a WebP/AVIF photo — are marked `shot`: main photographs them from the window.

/** A run of text with what differs from its paragraph's own style. */
export interface DocxText {
  t: 'text'
  text: string
  b?: boolean
  i?: boolean
  s?: boolean
  u?: boolean
  sup?: boolean
  sub?: boolean
  /** #rrggbb, only when it differs from the paragraph's colour */
  color?: string
  /** #rrggbb highlight behind the text */
  bg?: string
  font?: string
  pt?: number
  /** a web or mail address */
  link?: string
  /** a place in this same file (a folder's note-to-note links) */
  anchor?: string
}
export interface DocxPicRun {
  t: 'pic'
  /** index into DocxPage.pics */
  n: number
  /** shown size, CSS pixels */
  w: number
  h: number
  alt: string
}
export type DocxRun = DocxText | DocxPicRun | { t: 'br' } | { t: 'mark'; name: string }

/** The paragraph styles the file defines; read from the page's own stylesheet. */
export type DocxKind = 'title' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'p' | 'quote' | 'code' | 'th' | 'td'

export interface DocxPara {
  t: 'p'
  kind: DocxKind
  runs: DocxRun[]
  /** in a list: which one (a new list starts its numbers again), how deep, numbered or not */
  list?: { id: number; level: number; ordered: boolean; start: number }
  /** a second paragraph in a list item: indented to the item, no bullet of its own */
  cont?: number
  /** a ticked-box item: indented like a list, no bullet (the box is in the text) */
  task?: number
  quote?: number
  align?: 'center' | 'right'
  pageBreak?: boolean
  /** a rule under it (a horizontal line in the note) */
  rule?: boolean
}
export interface DocxTable {
  t: 'table'
  /** each column's share of the width, from the page's own layout */
  widths: number[]
  rows: { head: boolean; cells: DocxPara[][] }[]
}
export type DocxBlock = DocxPara | DocxTable

export interface DocxStyle {
  font: string
  pt: number
  color: string
  b: boolean
  i: boolean
  bg?: string
  /** space above and below, CSS pixels; line height as a multiple */
  before: number
  after: number
  leading: number
}

export type DocxPic = { kind: 'data'; src: string } | { kind: 'shot'; n: number }

export interface DocxPage {
  styles: Record<DocxKind, DocxStyle>
  /** the ruling colour (table borders, the quote bar, a horizontal line) */
  rule: string
  blocks: DocxBlock[]
  pics: DocxPic[]
}

/** Every element `walkPage` marked to be photographed carries this attribute. */
export const SHOT_ATTR = 'data-docx-shot'

export function walkPage(): DocxPage {
  const SHOT = 'data-docx-shot'
  const MAX_PICS = 600

  const hex = (c: string): string => {
    const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(c)
    if (!m) return ''
    let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
    if (!(a >= 0)) a = 1
    // laid on white paper, as the page is
    const ch = (v: string): string =>
      Math.round(255 - (255 - Math.min(255, parseFloat(v))) * a)
        .toString(16)
        .padStart(2, '0')
    return `#${ch(m[1])}${ch(m[2])}${ch(m[3])}`
  }
  const clear = (c: string): boolean => {
    if (!c || c === 'transparent') return true
    const m = /rgba\([^)]*[,/]\s*([\d.]+)(%?)\s*\)/.exec(c)
    return !!m && parseFloat(m[1]) === 0
  }
  const firstFamily = (stack: string): string =>
    (stack.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '')
  const px = (v: string): number => parseFloat(v) || 0

  const styleOf = (el: Element): DocxStyle => {
    const cs = getComputedStyle(el)
    const size = px(cs.fontSize) || 16
    const lh = px(cs.lineHeight)
    return {
      font: firstFamily(cs.fontFamily),
      pt: Math.round(size * 0.75 * 2) / 2,
      color: hex(cs.color),
      b: (parseInt(cs.fontWeight, 10) || 400) >= 600,
      i: cs.fontStyle === 'italic',
      bg: clear(cs.backgroundColor) ? undefined : hex(cs.backgroundColor),
      before: px(cs.marginTop),
      after: px(cs.marginBottom),
      leading: lh ? Math.round((lh / size) * 100) / 100 : 1.4
    }
  }

  // The base style of each kind, read from probe elements the page's stylesheet
  // styles exactly as it styles the note.
  const probe = document.createElement('div')
  probe.style.cssText = 'position:absolute;left:-10000px;top:0;width:600px;visibility:hidden'
  probe.innerHTML =
    '<h1 class="note-title">x</h1><h1>x</h1><h2>x</h2><h3>x</h3><h4>x</h4><h5>x</h5><h6>x</h6><p>x</p>' +
    '<blockquote><p>x</p></blockquote><pre><code>x</code></pre><table><tr><th>x</th><td>x</td></tr></table><hr>'
  document.body.append(probe)
  const q = (s: string): Element => probe.querySelector(s) as Element
  const styles: Record<DocxKind, DocxStyle> = {
    title: styleOf(q('.note-title')),
    h1: styleOf(q('h1:not(.note-title)')),
    h2: styleOf(q('h2')),
    h3: styleOf(q('h3')),
    h4: styleOf(q('h4')),
    h5: styleOf(q('h5')),
    h6: styleOf(q('h6')),
    p: styleOf(q('p')),
    quote: { ...styleOf(q('blockquote > p')), before: 0, after: px(getComputedStyle(q('blockquote > p')).marginBottom) },
    code: { ...styleOf(q('pre code')), bg: styleOf(q('pre')).bg, before: 0, after: px(getComputedStyle(q('pre')).marginBottom) },
    th: { ...styleOf(q('th')), before: 0, after: 0 },
    td: { ...styleOf(q('td')), before: 0, after: 0 }
  }
  const rule = hex(getComputedStyle(q('hr')).borderTopColor) || '#bbbbbb'
  probe.remove()

  const blocks: DocxBlock[] = []
  const pics: DocxPic[] = []
  let listIds = 0
  let pendingBreak = false
  let pendingMarks: string[] = []

  // Note-to-note links inside the file (a saved folder) point at ids; those ids
  // become bookmarks. Names Word accepts: a letter, then letters/digits/_ , ≤40.
  const anchors = new Map<string, string>()
  // a stray % in a note's own "#…" link must not stop the whole file
  const idOf = (href: string): string => {
    try {
      return decodeURIComponent(href.slice(1))
    } catch {
      return href.slice(1)
    }
  }
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    const id = idOf(a.getAttribute('href') ?? '')
    if (id && !anchors.has(id) && document.getElementById(id)) anchors.set(id, `n${anchors.size + 1}`)
  })

  const picFor = (el: Element): DocxPicRun | DocxText | null => {
    if (pics.length >= MAX_PICS) {
      // Past the limit a picture still says it was there, as the PDF's stand-ins do
      // ("Picture: name", print/page.ts standIn) — it was dropped without a word (bug scan
      // 2026-12-07, 29). A formula past it falls back to its own words, as before.
      if (!(el instanceof HTMLImageElement)) return null
      const src = el.getAttribute('src') ?? ''
      let file = ''
      if (!/^data:/i.test(src)) {
        try {
          file = decodeURIComponent(src.split(/[?#]/)[0].split('/').pop() ?? '')
        } catch {
          file = ''
        }
      }
      return { t: 'text', text: `Picture: ${el.alt.trim() || file || 'picture'}` }
    }
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return null
    const n = pics.length
    const src = el instanceof HTMLImageElement ? el.getAttribute('src') ?? '' : ''
    if (/^data:image\/(png|jpe?g|gif|bmp);base64,/i.test(src)) pics.push({ kind: 'data', src })
    else {
      el.setAttribute(SHOT, String(n))
      pics.push({ kind: 'shot', n })
    }
    const alt = el instanceof HTMLImageElement ? el.alt : el.tagName.toLowerCase() === 'math' ? 'Formula' : ''
    return { t: 'pic', n, w: Math.round(r.width), h: Math.round(r.height), alt }
  }

  /** The text-level formatting of `node` against its paragraph's base style. */
  const runStyle = (from: Element, block: Element, base: DocxStyle): Omit<DocxText, 't' | 'text'> => {
    const cs = getComputedStyle(from)
    const out: Omit<DocxText, 't' | 'text'> = {}
    const b = (parseInt(cs.fontWeight, 10) || 400) >= 600
    if (b !== base.b) out.b = b
    const i = cs.fontStyle === 'italic'
    if (i !== base.i) out.i = i
    const color = hex(cs.color)
    if (color && color !== base.color) out.color = color
    const font = firstFamily(cs.fontFamily)
    if (font && font !== base.font) out.font = font
    const pt = Math.round(px(cs.fontSize) * 0.75 * 2) / 2
    if (pt && Math.abs(pt - base.pt) >= 0.5) out.pt = pt
    // Decoration, highlight and raised/lowered text aren't inherited in the
    // computed style: look up to the paragraph.
    for (let el: Element | null = from; el && el !== block; el = el.parentElement) {
      const s = getComputedStyle(el)
      const line = s.textDecorationLine
      if (line.includes('line-through')) out.s = true
      if (line.includes('underline') && el.tagName !== 'A') out.u = true
      if (!out.bg && !clear(s.backgroundColor)) {
        const bg = hex(s.backgroundColor)
        if (bg && bg !== base.bg) out.bg = bg
      }
      if (s.verticalAlign === 'super' || el.tagName === 'SUP') out.sup = true
      if (s.verticalAlign === 'sub' || el.tagName === 'SUB') out.sub = true
      if (el.tagName === 'A') {
        const href = el.getAttribute('href') ?? ''
        if (/^(https?:|mailto:)/i.test(href)) out.link = href
        else if (href.startsWith('#')) {
          const name = anchors.get(idOf(href))
          if (name) out.anchor = name
        }
      }
    }
    return out
  }

  /** A ticked-box item's box as text. The item's own text usually starts with a space
   *  already ("<box> Passport"): one gap, not two (bug scan 2026-12-07, 29). */
  const boxText = (box: Element): string =>
    (box.classList.contains('done') ? '☑' : '☐') + (/^\s/.test(box.nextSibling?.textContent ?? '') ? '' : ' ')

  /** The inline content of `el` as runs. `pre` keeps its spaces and lines. */
  const inline = (el: Element, block: Element, base: DocxStyle, runs: DocxRun[], pre: boolean, stop?: (e: Element) => boolean): void => {
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        let text = node.textContent ?? ''
        if (!pre) text = text.replace(/[\t\n\r ]+/g, ' ')
        if (!text) continue
        const parent = node.parentElement ?? el
        const style = runStyle(parent, block, base)
        if (pre) {
          text.split('\n').forEach((line, k) => {
            if (k > 0) runs.push({ t: 'br' })
            if (line) runs.push({ t: 'text', text: line, ...style })
          })
        } else runs.push({ t: 'text', text, ...style })
        continue
      }
      if (!(node instanceof Element)) continue
      if (stop?.(node)) continue
      const tag = node.tagName.toLowerCase()
      const id = node.getAttribute('id')
      if (id && anchors.has(id)) runs.push({ t: 'mark', name: anchors.get(id) as string })
      if (tag === 'br') runs.push({ t: 'br' })
      else if (tag === 'img' || tag === 'math') {
        const pic = picFor(node)
        if (pic) runs.push(pic)
        else if (tag === 'math') {
          const tex = node.querySelector('annotation')?.textContent
          if (tex) runs.push({ t: 'text', text: tex, ...runStyle(node, block, base) })
        }
      } else if (node.classList.contains('task-box')) {
        runs.push({ t: 'text', text: boxText(node), ...runStyle(node, block, base) })
      } else if (tag === 'svg' || tag === 'audio' || tag === 'video' || tag === 'script' || tag === 'style') {
        continue
      } else inline(node, block, base, runs, pre, stop)
    }
  }

  /** Leading and trailing spaces of a paragraph go, as they do on the page. */
  const trim = (runs: DocxRun[]): DocxRun[] => {
    // only at the paragraph's real edges: "Energy " before a formula keeps its space
    const content = runs.filter((r) => r.t !== 'mark')
    const first = content[0]
    const last = content[content.length - 1]
    if (first?.t === 'text') first.text = first.text.replace(/^ +/, '')
    if (last?.t === 'text') last.text = last.text.replace(/ +$/, '')
    // a line break that ends a paragraph draws nothing on the page
    while (runs.length && runs[runs.length - 1].t === 'br') runs.pop()
    return runs.filter((r) => r.t !== 'text' || r.text !== '')
  }

  interface Ctx {
    quote: number
    list?: { id: number; level: number; ordered: boolean; start: number }
    /** indent a list item's later paragraphs take */
    cont?: number
    task?: number
  }

  const push = (p: Omit<DocxPara, 't'>, into: DocxBlock[]): void => {
    if (pendingMarks.length) p.runs.unshift(...pendingMarks.map((name) => ({ t: 'mark' as const, name })))
    pendingMarks = []
    if (pendingBreak && into === blocks) {
      p.pageBreak = true
      pendingBreak = false
    }
    into.push({ t: 'p', ...p })
  }

  const KIND: Record<string, DocxKind> = { h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', h5: 'h5', h6: 'h6' }
  const BLOCK = /^(p|h[1-6]|ul|ol|li|blockquote|pre|table|hr|div|section|article|header|footer|figure|figcaption|details|summary|aside|main|nav|dl|dt|dd)$/

  const alignOf = (el: Element): DocxPara['align'] => {
    const a = getComputedStyle(el).textAlign
    return a === 'center' ? 'center' : a === 'right' || a === 'end' ? 'right' : undefined
  }

  const para = (el: Element, kind: DocxKind, ctx: Ctx, into: DocxBlock[], pre = false, stop?: (e: Element) => boolean): void => {
    const runs: DocxRun[] = []
    inline(el, el, styles[kind], runs, pre, stop)
    // A code block's text ends with its own last line break, which draws nothing on the page;
    // kept, it was an extra blank grey line under every code block (bug scan 2026-12-07, 19).
    if (pre && runs[runs.length - 1]?.t === 'br') runs.pop()
    const clean = pre ? runs : trim(runs)
    if (!clean.some((r) => r.t !== 'mark')) {
      pendingMarks.push(...clean.filter((r): r is { t: 'mark'; name: string } => r.t === 'mark').map((r) => r.name))
      return
    }
    const p: Omit<DocxPara, 't'> = { kind, runs: clean }
    if (ctx.quote) p.quote = ctx.quote
    if (ctx.list) {
      p.list = ctx.list
      ctx.list = undefined // the item's next paragraph continues it, without a bullet
    } else if (ctx.task !== undefined) {
      p.task = ctx.task
      ctx.task = undefined
    } else if (ctx.cont !== undefined) p.cont = ctx.cont
    const align = alignOf(el)
    if (align && kind !== 'title') p.align = align
    push(p, into)
  }

  const walk = (el: Element, ctx: Ctx, into: DocxBlock[]): void => {
    // Inline content directly in a container (a tight list item, a toggle's body)
    // is gathered into paragraphs between its block children.
    let loose: Node[] = []
    const flush = (): void => {
      if (!loose.length) return
      const nodes = loose
      loose = []
      const runs: DocxRun[] = []
      for (const n of nodes) {
        if (n.nodeType === Node.TEXT_NODE) {
          const text = (n.textContent ?? '').replace(/[\t\n\r ]+/g, ' ')
          if (text && n.parentElement) runs.push({ t: 'text', text, ...runStyle(n.parentElement, el, styles.p) })
        } else if (n instanceof Element) {
          const tag = n.tagName.toLowerCase()
          const id = n.getAttribute('id')
          if (id && anchors.has(id)) runs.push({ t: 'mark', name: anchors.get(id) as string })
          if (tag === 'br') runs.push({ t: 'br' })
          else if (tag === 'img' || tag === 'math') {
            const pic = picFor(n)
            if (pic) runs.push(pic)
          } else if (n.classList.contains('task-box')) {
            runs.push({ t: 'text', text: boxText(n), ...runStyle(n, el, styles.p) })
          } else inline(n, el, styles.p, runs, false)
        }
      }
      const clean = trim(runs)
      if (!clean.some((r) => r.t !== 'mark')) {
        pendingMarks.push(...clean.filter((r): r is { t: 'mark'; name: string } => r.t === 'mark').map((r) => r.name))
        return
      }
      const p: Omit<DocxPara, 't'> = { kind: 'p', runs: clean }
      if (ctx.quote) p.quote = ctx.quote
      if (ctx.list) {
        p.list = ctx.list
        ctx.list = undefined
      } else if (ctx.task !== undefined) {
        p.task = ctx.task
        ctx.task = undefined
      } else if (ctx.cont !== undefined) p.cont = ctx.cont
      push(p, into)
    }

    for (const node of Array.from(el.childNodes)) {
      if (!(node instanceof Element)) {
        if (node.nodeType === Node.TEXT_NODE && (loose.length || (node.textContent ?? '').trim())) loose.push(node)
        continue
      }
      const tag = node.tagName.toLowerCase()
      const cs = getComputedStyle(node)
      if (cs.display === 'none') continue
      const isBlock = BLOCK.test(tag) || (tag === 'img' && cs.display === 'block') || node.classList.contains('math-box')
      if (!isBlock) {
        loose.push(node)
        continue
      }
      flush()
      if (cs.breakBefore === 'page' || cs.pageBreakBefore === 'always') pendingBreak = true
      const id = node.getAttribute('id')
      if (id && anchors.has(id)) pendingMarks.push(anchors.get(id) as string)

      if (KIND[tag]) para(node, node.classList.contains('note-title') ? 'title' : KIND[tag], ctx, into)
      else if (tag === 'p' || tag === 'summary' || tag === 'dt' || tag === 'figcaption') para(node, 'p', ctx, into)
      else if (tag === 'pre') para(node, 'code', ctx, into, true)
      else if (tag === 'hr') {
        const last = into[into.length - 1]
        if (last && last.t === 'p') last.rule = true
        else push({ kind: 'p', runs: [{ t: 'text', text: ' ' }], rule: true }, into)
      } else if (tag === 'img') {
        const pic = picFor(node)
        if (pic) {
          const p: Omit<DocxPara, 't'> = { kind: 'p', runs: [pic] }
          if (ctx.quote) p.quote = ctx.quote
          // a picture that opens a list item carries the item's bullet, as on the page
          if (ctx.list) {
            p.list = ctx.list
            ctx.list = undefined
          } else if (ctx.task !== undefined) {
            p.task = ctx.task
            ctx.task = undefined
          } else if (ctx.cont !== undefined) p.cont = ctx.cont
          push(p, into)
        }
      } else if (node.classList.contains('math-box')) {
        const math = node.querySelector('math')
        const pic = math ? picFor(math) : null
        if (pic) push({ kind: 'p', runs: [pic], align: 'center' }, into)
        else para(node, 'p', ctx, into)
      } else if (tag === 'ul' || tag === 'ol') {
        const ordered = tag === 'ol'
        const id = ++listIds
        const start = ordered ? Math.max(0, parseInt(node.getAttribute('start') ?? '1', 10) || 1) : 1
        const level = ctx.list ? ctx.list.level + 1 : ctx.cont !== undefined || ctx.task !== undefined ? (ctx.cont ?? ctx.task ?? 0) + 1 : 0
        for (const li of Array.from(node.children)) {
          if (li.tagName.toLowerCase() !== 'li') continue
          const lvl = Math.min(8, level)
          // a ticked-box item has the box in its text, not a bullet
          const isTask = !!li.querySelector(':scope > .task-box, :scope > p:first-child > .task-box')
          const inner: Ctx = isTask
            ? { quote: ctx.quote, task: lvl, cont: lvl }
            : { quote: ctx.quote, list: { id, level: lvl, ordered, start }, cont: lvl }
          walk(li, inner, into)
        }
      } else if (tag === 'blockquote') walk(node, { quote: ctx.quote + 1 }, into)
      else if (tag === 'table') {
        const rows: DocxTable['rows'] = []
        let widths: number[] = []
        for (const tr of Array.from(node.querySelectorAll('tr'))) {
          if (tr.closest('table') !== node) continue
          const cells: DocxPara[][] = []
          const tds = Array.from(tr.children).filter((c) => /^(td|th)$/i.test(c.tagName))
          if (!widths.length) widths = tds.map((c) => Math.max(1, c.getBoundingClientRect().width))
          for (const td of tds) {
            const cellBlocks: DocxBlock[] = []
            para(td, td.tagName.toLowerCase() === 'th' ? 'th' : 'td', { quote: 0 }, cellBlocks)
            const paras = cellBlocks.filter((b): b is DocxPara => b.t === 'p')
            cells.push(paras.length ? paras : [{ t: 'p', kind: 'td', runs: [] }])
          }
          if (cells.length) rows.push({ head: tds.every((c) => c.tagName === 'TH'), cells })
        }
        if (rows.length) {
          const total = widths.reduce((a, b) => a + b, 0) || 1
          into.push({ t: 'table', widths: widths.map((w) => w / total), rows })
        }
      } else walk(node, ctx, into) // div, section, li, details, figure… — their children
    }
    flush()
  }

  walk(document.body, { quote: 0 }, blocks)
  return { styles, rule, blocks, pics }
}
