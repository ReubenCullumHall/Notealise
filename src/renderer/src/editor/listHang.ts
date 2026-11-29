import { RangeSetBuilder, StateEffect } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { isRaw } from './rawView'

// A list item that runs onto a second line starts that line under its own first
// word, not back under the bullet (Reuben, 2026-11-29: "the bullet doesn't act like
// a tab space in but a starting point"). Bullets, numbers and checkboxes alike, at
// any nesting depth.
//
// How: each list line gets `--hang` = how far its words start from where the line
// starts (the indent, the dot / number / box and the space after it), and app.css's
// `.cm-hang` pads the line by that much and pulls only the FIRST line back with a
// negative text-indent. CodeMirror allows for exactly this (its selection drawing
// reads padding + a negative text-indent), so selections stay straight.
//
// The width is MEASURED from the screen, never worked out from the font: the dot,
// the box and a number are drawings and text in whichever font the note uses, and a
// guess would drift. Measured once per distinct lead (`- `, `  1. `, `- [ ] `…) and
// remembered until the note's font or Markdown pro changes.

const measured = StateEffect.define<null>()

interface Item {
  /** the line's start */
  from: number
  /** the text before the words: indent, marker, space, and a `[ ] ` box */
  lead: string
  /** where the words start */
  body: number
}

/** The list lines on screen whose marker starts the line and has words after it. */
function listLines(view: EditorView): Item[] {
  const doc = view.state.doc
  const tree = syntaxTree(view.state)
  const out: Item[] = []
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== 'ListMark') return
        const line = doc.lineAt(node.from)
        // only a marker that begins its line (after an indent) — not one inside a quote
        if (!/^[ \t]*$/.test(doc.sliceString(line.from, node.from))) return
        const m = /^[ \t]+(\[[ xX]\][ \t]+)?/.exec(doc.sliceString(node.to, line.to))
        if (!m) return
        const body = node.to + m[0].length
        if (body >= line.to) return // nothing typed yet: nothing to wrap
        out.push({ from: line.from, lead: doc.sliceString(line.from, body), body })
      }
    })
  }
  return out
}

/** Pixels from where the line's first row starts to where its words start. */
function measureLead(view: EditorView, it: Item): number | null {
  let lineEl: HTMLElement | null = null
  try {
    const { node } = view.domAtPos(it.from)
    lineEl = (node instanceof HTMLElement ? node : node.parentElement)?.closest('.cm-line') ?? null
  } catch {
    return null
  }
  if (!lineEl) return null
  const cs = getComputedStyle(lineEl)
  const start =
    lineEl.getBoundingClientRect().left +
    (parseFloat(cs.borderLeftWidth) || 0) +
    (parseFloat(cs.paddingLeft) || 0) +
    (parseFloat(cs.textIndent) || 0)
  const at = view.coordsAtPos(it.body, 1)
  if (!at) return null
  const w = Math.round((at.left - start) * 2) / 2
  return w > 0 && w < 400 ? w : null
}

const decos = new Map<number, Decoration>()
function hangDeco(w: number): Decoration {
  let d = decos.get(w)
  if (!d) {
    d = Decoration.line({ class: 'cm-hang', attributes: { style: `--hang: ${w}px` } })
    decos.set(w, d)
  }
  return d
}

export const listHang = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    widths = new Map<string, number>()
    font = ''
    gone = false

    constructor(readonly view: EditorView) {
      this.decorations = this.build()
      this.schedule()
    }

    update(u: ViewUpdate): void {
      const rawChanged = isRaw(u.startState) !== isRaw(u.state)
      if (rawChanged) this.widths.clear()
      if (
        rawChanged ||
        u.docChanged ||
        u.viewportChanged ||
        u.geometryChanged ||
        syntaxTree(u.startState) !== syntaxTree(u.state) ||
        u.transactions.some((t) => t.effects.some((e) => e.is(measured)))
      ) {
        this.decorations = this.build()
        this.schedule()
      }
    }

    destroy(): void {
      this.gone = true
    }

    private build(): DecorationSet {
      const b = new RangeSetBuilder<Decoration>()
      for (const it of listLines(this.view)) {
        const w = this.widths.get(it.lead)
        if (w) b.add(it.from, it.from, hangDeco(w))
      }
      return b.finish()
    }

    private schedule(): void {
      this.view.requestMeasure({
        key: this,
        read: (view) => {
          const cs = getComputedStyle(view.contentDOM)
          const font = `${cs.fontFamily}|${cs.fontSize}|${cs.letterSpacing}`
          const fresh = font !== this.font
          const found = new Map<string, number>()
          for (const it of listLines(view)) {
            if (found.has(it.lead) || (!fresh && this.widths.has(it.lead))) continue
            const w = measureLead(view, it)
            if (w != null) found.set(it.lead, w)
          }
          return { font, fresh, found }
        },
        write: ({ font, fresh, found }) => {
          if (fresh) {
            this.widths = new Map()
            this.font = font
          }
          if (!found.size) return
          for (const [lead, w] of found) this.widths.set(lead, w)
          // Not allowed to update the editor from inside its own measuring; a
          // microtask still lands before the frame is painted, so nothing jumps.
          queueMicrotask(() => {
            if (!this.gone) this.view.dispatch({ effects: measured.of(null) })
          })
        }
      })
    }
  },
  { decorations: (v) => v.decorations }
)
