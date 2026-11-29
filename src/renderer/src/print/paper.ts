// The paper choices in Save as / Print (Reuben, 2026-11-26): the sheet size, page
// numbers at the foot of each page ("2 of 5") and the note's title and the date at
// the head of each. PDF and Print only — a web page has no pages.
//
// They are written as CSS page-margin boxes (`@page { @bottom-center { … } }`),
// which Chromium draws itself into the margin of every page it lays out — for
// `printToPDF` and for the printer alike, so what is saved and what is printed get
// them from the same rule. Pure, so it is tested without a window (paper.test.ts).

/** US and Canadian machines print on Letter; everyone else on A4. From the computer's own region
 *  (intl.ts `userLocale`), not the window's language: a UK PC in US English was given Letter (2026-11-29). */
export function letterFor(locale: string | undefined): boolean {
  if (!locale) return false
  try {
    const region = new Intl.Locale(locale).region
    return region === 'US' || region === 'CA'
  } catch {
    return false
  }
}

export interface PaperChoice {
  /** US Letter rather than A4. Starts as the computer's region (page.ts `usesLetter`). */
  letter: boolean
  /** "2 of 5" at the foot of every page */
  numbers: boolean
  /** the note's title (left) and the date (right) at the head of every page */
  header: boolean
}

/** A long name is cut rather than left to wrap: the head of the page is one line
 *  in the margin, and a second line would run into the note. */
export const HEADER_TITLE_MAX = 60

export function headerTitle(title: string): string {
  const t = title.replace(/\s+/g, ' ').trim()
  return t.length > HEADER_TITLE_MAX ? t.slice(0, HEADER_TITLE_MAX - 1).trimEnd() + '…' : t
}

/** Any text as a quoted CSS string. The page's stylesheet sits inside a <style>
 *  element, so `<` is escaped too — a note called `</style>…` must stay words. */
export function cssText(s: string): string {
  const body = Array.from(s)
    .map((c) => {
      if (c === '\\' || c === '"') return '\\' + c
      const n = c.codePointAt(0) ?? 0
      if (c === '<' || c === '>' || n < 0x20 || n === 0x7f) return '\\' + n.toString(16) + ' '
      return c
    })
    .join('')
  return `"${body}"`
}

/** The margin boxes for these choices, to go INSIDE the page's `@page { }` rule.
 *  Empty when neither is ticked, so the page is exactly as it was before. */
export function marginBoxes(
  paper: Pick<PaperChoice, 'numbers' | 'header'>,
  title: string,
  date: string,
  font: string,
  colour: string
): string {
  const look = `font:8.5pt/1.2 ${font};color:${colour}`
  let out = ''
  if (paper.header) {
    out +=
      `@top-left{content:${cssText(headerTitle(title))};${look}}` +
      `@top-right{content:${cssText(date)};${look};text-align:right}`
  }
  if (paper.numbers) {
    out += `@bottom-center{content:counter(page) " of " counter(pages);${look}}`
  }
  return out
}
