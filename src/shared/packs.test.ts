import { describe, expect, it } from 'vitest'
import {
  allPacks,
  BUILT_IN_PACKS,
  findPack,
  newUserPack,
  packChanged,
  packFontsToFetch,
  packLookOf,
  tickPatch,
  untickPatch
} from './packs'
import { findFont } from './fonts'
import { findPageLook } from './looks'
import { COLOR_NAMES } from './palette'
import {
  DEFAULT_SPACE,
  emptyFormatColors,
  formatColorCss,
  normalizeSettings,
  PACK_KEYS,
  spaceLook,
  USER_PACK_MAX,
  type Space
} from './settings'

const space = (over: Partial<Space> = {}): Space => ({ ...DEFAULT_SPACE, folder: 'Biology', num: 1, ...over })
const apply = (s: Space, patch: Partial<Space>): Space => ({ ...s, ...patch })
const maths = BUILT_IN_PACKS.find((p) => p.id === 'maths')!
const writing = BUILT_IN_PACKS.find((p) => p.id === 'writing')!
const easy = BUILT_IN_PACKS.find((p) => p.id === 'easy-reading')!

// A space somebody had already set up: a font, a heading colour, roomy rows.
const mine = (): Space => {
  const fc = emptyFormatColors()
  fc.h1 = { tc: '#ff0000', hl: '' }
  return space({ font: 'fraunces', density: 'large', formatColors: fc, pageLook: 'dots', theme: 'dark', corners: 'sharp' })
}

describe('the five built-in packs', () => {
  it('are five, with the names Reuben picked, in his order', () => {
    expect(BUILT_IN_PACKS.map((p) => p.name)).toEqual(['Maths', 'Writing', 'Revision', 'Easy reading', 'Journal'])
  })
  it('only set what a pack may set — never theme, accent or corners', () => {
    for (const p of BUILT_IN_PACKS) {
      for (const k of Object.keys(p.look)) expect(PACK_KEYS as readonly string[]).toContain(k)
    }
  })
  it('name page looks and fonts that exist', () => {
    for (const p of BUILT_IN_PACKS) {
      if (p.look.pageLook) expect(findPageLook(p.look.pageLook), p.id).toBeDefined()
      for (const f of [p.look.font, p.look.dyslexiaFont]) if (f) expect(findFont(f), `${p.id} ${f}`).toBeDefined()
    }
  })
  it('colour with palette names only, so dark mode gets the palette’s dark shade', () => {
    for (const p of BUILT_IN_PACKS) {
      for (const c of Object.values(p.look.formatColors ?? {})) {
        for (const v of [c.tc, c.hl]) if (v) expect(COLOR_NAMES as readonly string[]).toContain(v)
      }
    }
    // Revision's highlighter is the case that was hard to read in dark
    const rev = BUILT_IN_PACKS.find((p) => p.id === 'revision')!
    expect(formatColorCss(rev.look.formatColors!.bold.hl, 'hl')).toBe('var(--hl-amber)')
  })
})

describe('tick and untick', () => {
  it('ticking sets the pack’s settings and leaves the rest alone', () => {
    const s = apply(mine(), tickPatch(mine(), maths))
    expect(s.pageLook).toBe('graph')
    expect(s.font).toBe('ibm-plex-sans')
    expect(s.density).toBe('compact')
    expect(s.formatColors.h1.tc).toBe('sky')
    expect(s.theme).toBe('dark')
    expect(s.corners).toBe('sharp')
    expect(s.pack?.id).toBe('maths')
  })
  it('unticking puts back exactly the look from before', () => {
    const before = mine()
    const s = apply(apply(before, tickPatch(before, maths)), {})
    const back = apply(s, untickPatch(s))
    expect(back.pack).toBeNull()
    for (const k of PACK_KEYS) expect(back[k], k).toEqual(before[k])
  })
  it('switching packs goes back through the first look, so nothing leaks between packs', () => {
    const before = mine()
    const a = apply(before, tickPatch(before, maths)) // compact sidebar
    const b = apply(a, tickPatch(a, writing)) // Writing doesn't touch the sidebar
    expect(b.density).toBe('large') // yours again, not Maths' compact
    expect(b.font).toBe('lora')
    expect(b.pack?.before).toEqual(packLookOf(before))
    const back = apply(b, untickPatch(b))
    for (const k of PACK_KEYS) expect(back[k], k).toEqual(before[k])
  })
  it('the remembered look is a copy — changing the space afterwards can’t change it', () => {
    const before = mine()
    const s = apply(before, tickPatch(before, easy))
    s.formatColors.h1.tc = '#00ff00'
    expect(s.pack?.before.formatColors?.h1.tc).toBe('#ff0000')
  })
  it('unticking with no pack on does nothing', () => {
    expect(untickPatch(mine())).toEqual({})
  })
})

describe('changed since ticked', () => {
  it('is false straight after ticking and true after a hand change to one of its settings', () => {
    const s = apply(mine(), tickPatch(mine(), writing))
    expect(packChanged(s, writing)).toBe(false)
    expect(packChanged({ ...s, font: 'inter' }, writing)).toBe(true)
  })
  it('ignores settings the pack doesn’t set', () => {
    const s = apply(mine(), tickPatch(mine(), writing))
    expect(packChanged({ ...s, theme: 'light', density: 'compact' }, writing)).toBe(false)
  })
})

describe('fonts to fetch', () => {
  it('lists only fonts that don’t come with the app', () => {
    expect(packFontsToFetch(maths)).toEqual(['ibm-plex-sans'])
    expect(packFontsToFetch(easy)).toEqual(['lexend'])
    expect(packFontsToFetch(BUILT_IN_PACKS.find((p) => p.id === 'journal')!)).toEqual([]) // Fraunces is built in
  })
})

describe('your own packs', () => {
  it('saves this space’s pack settings, under a fresh id, after the five', () => {
    const u = newUserPack(mine(), '  Biology look ', [])!
    expect(u.id).toMatch(/^u-[a-z0-9]+$/)
    expect(u.name).toBe('Biology look')
    expect(Object.keys(u.look).sort()).toEqual([...PACK_KEYS].sort())
    expect(u.look.font).toBe('fraunces')
    const list = allPacks([u])
    expect(list.slice(0, 5).every((p) => p.builtIn)).toBe(true)
    expect(findPack(u.id, [u])?.builtIn).toBe(false)
  })
  it('stops at the limit', () => {
    const full = Array.from({ length: USER_PACK_MAX }, (_, i) => ({ id: `u-${i}`, name: `P${i}`, look: {} }))
    expect(newUserPack(mine(), 'one more', full)).toBeNull()
  })
})

describe('in settings.json', () => {
  it('a ticked pack and your own packs survive a save and a read', () => {
    const s = apply(mine(), tickPatch(mine(), maths))
    const u = newUserPack(s, 'Mine', [])!
    const read = normalizeSettings(JSON.parse(JSON.stringify({ spaces: [s], userPacks: [u] })))
    expect(read.spaces[0].pack).toEqual(s.pack)
    expect(read.spaces[0].formatColors.h1.tc).toBe('sky')
    expect(read.userPacks).toEqual([u])
  })
  it('throws away junk without losing the space', () => {
    const read = normalizeSettings({
      spaces: [{ folder: 'A', pack: { id: '../x', before: 5 } }],
      userPacks: [{ id: 'maths', name: 'pretends to be built in' }, { id: 'u-ok', name: '' }, 'x']
    })
    expect(read.spaces[0].folder).toBe('A')
    expect(read.spaces[0].pack).toBeNull()
    expect(read.userPacks).toEqual([])
  })
  it('a saved preset never carries the pack', () => {
    const s = apply(mine(), tickPatch(mine(), maths))
    expect('pack' in spaceLook(s)).toBe(false)
  })
  it('a note colour can be a palette name or a hex, and nothing else', () => {
    const read = normalizeSettings({
      spaces: [{ folder: 'A', formatColors: { bold: { tc: 'amber', hl: '#ABCDEF' }, italic: { tc: 'url(x)', hl: 'nope' } } }]
    })
    expect(read.spaces[0].formatColors.bold).toEqual({ tc: 'amber', hl: '#abcdef' })
    expect(read.spaces[0].formatColors.italic).toEqual({ tc: '', hl: '' })
  })
})
