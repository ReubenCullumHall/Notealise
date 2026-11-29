import { describe, expect, it } from 'vitest'
import { formatLocale } from './systemLocale'

describe('formatLocale', () => {
  it('on Windows follows the region, not the display language (UK PC in US English, 2026-11-29)', () => {
    expect(formatLocale('win32', ['en-US', 'en-GB'], 'en-GB')).toBe('en-GB')
    expect(formatLocale('win32', ['fr-FR'], 'fr-FR')).toBe('fr-FR')
  })

  it('on Windows falls back to the languages when no region comes back', () => {
    expect(formatLocale('win32', ['en-US'], '')).toBe('en-US')
    expect(formatLocale('win32', [], '')).toBe('')
  })

  it('on a Mac and on Linux keeps the languages list: a French Mac says "en-FR" for its region', () => {
    expect(formatLocale('darwin', ['fr-FR', 'en-GB'], 'en-FR')).toBe('fr-FR')
    expect(formatLocale('linux', ['de-DE'], 'en-US')).toBe('de-DE')
    expect(formatLocale('darwin', [], 'en-GB')).toBe('en-GB')
  })
})
