import { describe, expect, it, vi } from 'vitest'

// Bug scan 2026-12-07, item 25: the archive's month headings used the app's own
// locale (English packs only → en-US) instead of the computer's region.
vi.mock('../intl', () => ({ userLocale: 'fr-FR' }))

import { monthLabel } from './model'

describe('archive month headings follow the computer region', () => {
  it('reads "octobre 2026" on a French computer', () => {
    expect(monthLabel(new Date(2026, 9, 15).getTime())).toBe('octobre 2026')
  })
})
