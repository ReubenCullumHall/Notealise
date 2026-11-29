/** Which locale dates and numbers are written in (docs/product-rulings.md: they follow the computer's own
 *  region). What Electron answers means different things on each system, so the choice is by platform:
 *  - Windows keeps the region apart from the display language, and `getSystemLocale()` is the region: a UK PC
 *    whose display language is US English answers en-GB there and en-US in the languages list — it printed
 *    "November 29, 2026" on US Letter (Windows pass 2026-11-29).
 *  - macOS's `getSystemLocale()` mixes in the language the APP is in ("en-FR" on a French Mac, measured
 *    2026-09-11), so there the languages list is the right one. Linux keeps what it always had. */
export function formatLocale(platform: NodeJS.Platform, languages: string[], system: string): string {
  if (platform === 'win32') return system || (languages[0] ?? '')
  return languages[0] ?? system
}
