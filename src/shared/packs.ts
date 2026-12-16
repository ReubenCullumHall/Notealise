// Packs — a ready-made look for a space, switched on with one tick (Reuben, 2026-12-15).
//
// WHAT A PACK IS. A handful of a space's own settings, set together: the page look, the fonts,
// the colours of headings / bold / italic / links, and (for two of them) the sidebar spacing —
// `PACK_KEYS` in settings.ts. Never the theme, the accent or the corners: those are the person's
// own, and corners reshape every button in the app, not the page (his calls, mock-up 2026-12-15:
// https://claude.ai/artifact/4FWcQFcjT7jm2ekMUFaohX, plan in docs/plans/setting-packs.md).
//
// HOW TICKING WORKS. A space remembers which pack is on and what its pack settings were the
// moment before (`Space.pack`). Unticking writes that back — "back to how it was". Ticking a
// different pack while one is on goes through the same remembered look, so the FIRST `before`
// is what unticking returns to, however many packs were tried in between. Changing one of a
// pack's settings by hand leaves it ticked; the card then says "changed" (`packChanged`).
//
// The colours are palette NAMES, not hexes: `--tc-NAME` / `--hl-NAME` have their own light and
// dark shades, which is what keeps Revision's highlighter readable in dark (settings.ts
// `formatColorCss`).

import { findFont } from './fonts'
import {
  emptyFormatColors,
  normalizeFormatColors,
  PACK_KEYS,
  type FormatColors,
  type FormatKind,
  type PackLook,
  type Space,
  type UserPack,
  USER_PACK_MAX
} from './settings'
import type { ColorName } from './palette'

export interface Pack {
  id: string
  name: string
  emoji: string
  /** one line, what it does — on the card under the name */
  blurb: string
  look: PackLook
  /** one of the five that come with the app (can't be deleted) */
  builtIn: boolean
}

type Fmt = Partial<Record<FormatKind, { tc?: ColorName; hl?: ColorName }>>
/** A pack's note colours, every kind present: a pack sets them all, so ticking Journal after a
 *  space had coloured headings gives Journal's plain ones, and unticking gives the headings back. */
function fmt(kinds: Fmt): FormatColors {
  const out = emptyFormatColors()
  for (const [k, v] of Object.entries(kinds) as [FormatKind, { tc?: ColorName; hl?: ColorName }][]) {
    out[k] = { tc: v.tc ?? '', hl: v.hl ?? '' }
  }
  return out
}

export const BUILT_IN_PACKS: readonly Pack[] = [
  {
    id: 'maths',
    name: 'Maths',
    emoji: '📐',
    blurb: 'Graph paper, clear numbers, blue headings and bold',
    builtIn: true,
    look: {
      pageLook: 'graph',
      font: 'ibm-plex-sans',
      density: 'compact',
      formatColors: fmt({
        h1: { tc: 'sky' }, h2: { tc: 'sky' }, h3: { tc: 'sky' }, h4: { tc: 'sky' },
        bold: { tc: 'sky' }, italic: { tc: 'slate' }, noteLink: { tc: 'teal' }, webLink: { tc: 'teal' }
      })
    }
  },
  {
    id: 'writing',
    name: 'Writing',
    emoji: '✒️',
    blurb: 'Lined page, a book font, soft italics',
    builtIn: true,
    look: { pageLook: 'lined', font: 'lora', formatColors: fmt({ italic: { tc: 'slate' } }) }
  },
  {
    id: 'revision',
    name: 'Revision',
    emoji: '🗂️',
    blurb: 'Highlighter bold, a colour for each heading, bright links',
    builtIn: true,
    look: {
      pageLook: 'lined',
      formatColors: fmt({
        h1: { tc: 'coral' }, h2: { tc: 'amber' }, h3: { tc: 'teal' }, h4: { tc: 'teal' },
        bold: { hl: 'amber' }, italic: { tc: 'violet' }, noteLink: { tc: 'violet' }, webLink: { tc: 'sky' }
      })
    }
  },
  {
    id: 'easy-reading',
    name: 'Easy reading',
    emoji: '👓',
    blurb: 'Lexend, a roomy sidebar, a plain page, one link colour',
    builtIn: true,
    look: {
      pageLook: '',
      dyslexiaFont: 'lexend',
      density: 'large',
      formatColors: fmt({ noteLink: { tc: 'indigo' }, webLink: { tc: 'indigo' } })
    }
  },
  {
    id: 'journal',
    name: 'Journal',
    emoji: '📓',
    blurb: 'A worn page, Fraunces throughout, no colour',
    builtIn: true,
    look: { pageLook: 'worn', font: 'fraunces', formatColors: fmt({}) }
  }
]

/** The five, then your own. */
export function allPacks(user: readonly UserPack[]): Pack[] {
  return [
    ...BUILT_IN_PACKS,
    ...user.map((u) => ({ id: u.id, name: u.name, emoji: '', blurb: '', look: u.look, builtIn: false }))
  ]
}

export function findPack(id: string, user: readonly UserPack[]): Pack | undefined {
  return allPacks(user).find((p) => p.id === id)
}

/** Copy, so a pack's object is never shared with a space that can then be edited. */
function cloneLook(l: PackLook): PackLook {
  const out: PackLook = { ...l }
  if (l.formatColors) out.formatColors = normalizeFormatColors(l.formatColors)
  return out
}

/** A space's pack settings as they are now — what `before` holds. */
export function packLookOf(space: Space): PackLook {
  const out: Record<string, unknown> = {}
  for (const k of PACK_KEYS) out[k] = space[k]
  return cloneLook(out as PackLook)
}

/** Tick `pack` on `space`: the patch to write. Through the remembered look when another pack is
 *  already on, so its settings don't leak into this one and unticking still goes all the way back. */
export function tickPatch(space: Space, pack: Pack): Partial<Space> {
  const before = space.pack ? cloneLook(space.pack.before) : packLookOf(space)
  return { ...cloneLook(before), ...cloneLook(pack.look), pack: { id: pack.id, before } }
}

/** Untick: the look from before the pack, and no pack. Nothing to do when none is on. */
export function untickPatch(space: Space): Partial<Space> {
  if (!space.pack) return {}
  return { ...cloneLook(space.pack.before), pack: null }
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Has one of the pack's own settings been changed by hand since it was ticked? */
export function packChanged(space: Space, pack: Pack): boolean {
  return (Object.keys(pack.look) as (keyof PackLook)[]).some((k) => {
    const want = k === 'formatColors' ? normalizeFormatColors(pack.look[k]) : pack.look[k]
    return !same(space[k], want)
  })
}

/** The fonts a pack needs that don't come with the app — fetched once when it is ticked. */
export function packFontsToFetch(pack: Pack): string[] {
  return [pack.look.font, pack.look.dyslexiaFont].filter(
    (id): id is string => !!id && findFont(id)?.source === 'downloadable'
  )
}

/** "Save as a pack": this space's pack settings as a pack of your own. `null` when the list is full. */
export function newUserPack(space: Space, name: string, existing: readonly UserPack[]): UserPack | null {
  if (existing.length >= USER_PACK_MAX) return null
  let id = ''
  do id = 'u-' + Math.random().toString(36).slice(2, 10)
  while (existing.some((p) => p.id === id))
  return { id, name: name.trim().slice(0, 40) || 'My pack', look: packLookOf(space) }
}
