import { describe, expect, it } from 'vitest'
import {
  activeSpace,
  DEFAULT_SETTINGS,
  DEFAULT_SPACE,
  normalizeSettings,
  normalizeThemeCache,
  numberSpaces,
  reconcileSpaces,
  settingsFromThemeCache,
  shownEmoji,
  SPACE_CAP,
  withArchivedSpaceMoved,
  withNewSpace,
  withoutSpace,
  withSpaceArchived,
  withSpaceBack,
  withSpaceMoved,
  withSpacePatch,
  withSpaceRenamed,
  type AppSettings
} from './settings'
import { DEFAULT_UPDATE_PREFS, normalizeUpdatePrefs } from './update'

// Both of these read files a user can hand-edit or a sync client can half-write.
// The contract is the same in each case: never throw, fall back to the default.

describe('normalizeSettings', () => {
  it('never throws, and defaults on junk', () => {
    const junk = [null, undefined, 0, '', 'nope', [], true, NaN, { spaces: 'x' }, { spaces: [null, 7, [], 'a'] }]
    for (const j of junk) {
      expect(() => normalizeSettings(j)).not.toThrow()
      expect(normalizeSettings(j)).toEqual({ ...DEFAULT_SETTINGS, spaces: [DEFAULT_SPACE] })
    }
  })

  it('rejects out-of-range values field by field', () => {
    // one bad field must not discard the good ones alongside it
    const s = activeSpace(normalizeSettings({ theme: 'neon', density: 'ultra' }))
    expect(s.theme).toBe(DEFAULT_SPACE.theme)
    expect(s.density).toBe('ultra')
  })

  it('accepts every theme it offers, including extra dark', () => {
    for (const theme of ['dark', 'light', 'black']) {
      expect(activeSpace(normalizeSettings({ theme })).theme).toBe(theme)
    }
  })

  it('defaults text tone to grey and takes only the two it knows', () => {
    // grey is the long-standing ramp, so an existing settings.json with no
    // textTone key must keep looking exactly as it did
    expect(activeSpace(normalizeSettings({})).textTone).toBe('grey')
    expect(activeSpace(normalizeSettings({ textTone: 'white' })).textTone).toBe('white')
    for (const bad of ['WHITE', 'silver', '', 1, null]) {
      expect(activeSpace(normalizeSettings({ textTone: bad })).textTone).toBe('grey')
    }
  })

  it('defaults corners to rounded and takes only the three it knows', () => {
    // rounded is how the app has always looked, so a settings.json written
    // before corners existed must keep looking exactly as it did
    expect(activeSpace(normalizeSettings({ spaces: [{ folder: 'A' }] })).corners).toBe('rounded')
    for (const corners of ['sharp', 'rounded', 'round'] as const) {
      expect(activeSpace(normalizeSettings({ spaces: [{ folder: 'A', corners }] })).corners).toBe(corners)
    }
    for (const bad of ['Sharp', 'extra', '', 1, null]) {
      expect(activeSpace(normalizeSettings({ spaces: [{ folder: 'A', corners: bad }] })).corners).toBe('rounded')
    }
  })

  it('starts a space with the chrome a new user should see', () => {
    // The links strip and the path bar are the features, not decorations on
    // them: a space that started without either read as the feature missing
    // rather than switched off. Pinning the strip defaults on too, with the
    // other three "while scrolling" settings (SpaceForm) — nothing about how
    // the app looks changes for anyone until they opt a bar into hiding.
    expect(activeSpace(normalizeSettings({}))).toMatchObject({
      showLinks: true,
      showPath: true,
      pinLinks: true,
      showNoteInfo: false
    })
  })

  it('starts a new space with notes and folders mixed into one order', () => {
    // freeArrange defaults ON (2026-08-31): a hand-arranged sidebar is the shape
    // most people expect, and the onboarding welcome notes need it — the demo
    // folder is seeded above "Start here", which folders-on-top cannot express.
    // A settings.json that predates the change still gets the default; one that
    // records `false` explicitly keeps it (the next assertion).
    expect(DEFAULT_SPACE.freeArrange).toBe(true)
    expect(activeSpace(normalizeSettings({})).freeArrange).toBe(true)
    expect(activeSpace(normalizeSettings({ spaces: [{ folder: 'a', freeArrange: false }] })).freeArrange).toBe(
      false
    )
  })

  it('puts new notes and folders at the top unless a space says otherwise', () => {
    // newAtTop defaults ON (Reuben, 2026-12-04); a stored false keeps the bottom,
    // and a non-boolean falls back to the default rather than flipping it.
    expect(DEFAULT_SPACE.newAtTop).toBe(true)
    expect(activeSpace(normalizeSettings({})).newAtTop).toBe(true)
    expect(activeSpace(normalizeSettings({ spaces: [{ folder: 'a', newAtTop: false }] })).newAtTop).toBe(false)
    expect(activeSpace(normalizeSettings({ spaces: [{ folder: 'a', newAtTop: 'false' }] })).newAtTop).toBe(true)
  })

  it('never turns a chrome option on or off on a coercion', () => {
    // 'false' and 0 are the ones that matter: coercing either would flip a
    // setting for someone who never asked, and all four of these MOVE the note
    // text on screen. Junk falls back to the default, whatever that default is.
    for (const bad of ['true', 'false', 1, 0, null, undefined, {}]) {
      expect(
        activeSpace(
          normalizeSettings({
            spaces: [{ folder: 'a', pinLinks: bad, showPath: bad, showLinks: bad, showNoteInfo: bad }]
          })
        )
      ).toMatchObject({ showLinks: true, showPath: true, pinLinks: true, showNoteInfo: false })
    }
    // and a real boolean is always obeyed, in both directions
    expect(
      activeSpace(normalizeSettings({ spaces: [{ folder: 'a', showPath: false, pinLinks: true }] }))
    ).toMatchObject({ showPath: false, pinLinks: true })
  })

  it('does not carry a top-level value into a field that was never global', () => {
    // showNoteInfo has only ever lived on a space. A stray top-level key of the
    // same name is someone's hand-edit, not a setting this app wrote, and must
    // not turn the option on everywhere.
    const s = normalizeSettings({ showNoteInfo: true, spaces: [{ folder: 'Physics' }] })
    expect(s.spaces[0].showNoteInfo).toBe(false)
    expect(activeSpace(normalizeSettings({ spaces: [{ folder: 'a', showNoteInfo: true }] })).showNoteInfo).toBe(true)
  })

  it('carries an old app-wide chrome setting down into every space', () => {
    // showPath / pinLinks were global before 2026-08-02. Someone who had turned
    // the path bar on must not find it silently off after an update, and each
    // space is where the answer lives now.
    const s = normalizeSettings({
      showPath: true,
      pinLinks: true,
      spaces: [{ folder: 'Physics' }, { folder: 'Maths' }]
    })
    expect(s.spaces.map((x) => x.showPath)).toEqual([true, true])
    expect(s.spaces.map((x) => x.pinLinks)).toEqual([true, true])
    // and it is idempotent: re-normalising keeps the values, and the top level
    // is not written back out
    expect(normalizeSettings(s)).toEqual(s)
    expect('showPath' in s).toBe(false)
  })

  it('lets a space that has its own answer beat the old global one', () => {
    const s = normalizeSettings({
      showPath: true,
      spaces: [{ folder: 'Physics', showPath: false }, { folder: 'Maths' }]
    })
    expect(s.spaces.map((x) => x.showPath)).toEqual([false, true])
  })

  it('keeps button definition off unless it is really a true', () => {
    expect(activeSpace(normalizeSettings({})).buttonDefinition).toBe(false)
    expect(activeSpace(normalizeSettings({ buttonDefinition: true })).buttonDefinition).toBe(true)
    // 'false' and 0 are the ones that matter: coercing either would turn the
    // option on for someone who never asked for it
    for (const bad of ['true', 'false', 1, 0, null]) {
      expect(activeSpace(normalizeSettings({ buttonDefinition: bad })).buttonDefinition).toBe(false)
    }
  })

  it('accepts any non-empty accent string but not an empty one', () => {
    expect(activeSpace(normalizeSettings({ accent: 'ocean' })).accent).toBe('ocean')
    expect(activeSpace(normalizeSettings({ accent: '' })).accent).toBe(DEFAULT_SPACE.accent)
    expect(activeSpace(normalizeSettings({ accent: 42 })).accent).toBe(DEFAULT_SPACE.accent)
  })

  it('rejects a folder that is not a single path segment', () => {
    // the value is a vault-relative folder NAME; anything with a separator or a
    // traversal must not survive into a path
    for (const bad of ['a/b', 'a\\b', '..', '.', '   ', 5, null]) {
      expect(normalizeSettings({ spaces: [{ folder: bad }] }).spaces[0].folder).toBe('')
    }
    expect(normalizeSettings({ spaces: [{ folder: ' Work ' }] }).spaces[0].folder).toBe('Work')
  })

  it('keeps a long folder name intact rather than truncating it', () => {
    // `folder` is the space's IDENTITY — the real folder name on disk — so a
    // slice here doesn't shorten a label, it renames the space to a folder that
    // does not exist. That is not cosmetic: the sidebar then scopes to nothing
    // and "delete space" fails with "doesn't exist". A 40-char cap did this to
    // every space named past 40 characters. Long names are a display problem,
    // and `.space-tab`'s max-width + ellipsis already handles that.
    const long = 'Tracker test Meiosis, DNA and Protein synthesis'
    expect(long.length).toBeGreaterThan(40) // the cap this regressed against
    expect(normalizeSettings({ spaces: [{ folder: long }] }).spaces[0].folder).toBe(long)
  })

  it('unbinds a folder name too long for any filesystem', () => {
    // Not truncated either — a 300-byte name can't be a folder that exists, so
    // it's invalid input and goes unbound ('') like every other invalid value,
    // letting reconcileSpaces rebind or drop it.
    const tooLong = 'x'.repeat(300)
    expect(normalizeSettings({ spaces: [{ folder: tooLong }] }).spaces[0].folder).toBe('')
  })

  it('drops a duplicated folder, keeping the first', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A', theme: 'light' }, { folder: 'A' }, { folder: 'B' }] })
    expect(s.spaces.map((x) => x.folder)).toEqual(['A', 'B'])
    expect(s.spaces[0].theme).toBe('light')
  })

  it('caps at SPACE_CAP', () => {
    const many = Array.from({ length: SPACE_CAP + 2 }, (_, i) => ({ folder: `f${i}` }))
    expect(normalizeSettings({ spaces: many }).spaces).toHaveLength(SPACE_CAP)
  })

  it('resolves activeSpaceFolder, falling back to the first space', () => {
    const two = { spaces: [{ folder: 'A' }, { folder: 'B' }] }
    expect(normalizeSettings({ ...two, activeSpaceFolder: 'B' }).activeSpaceFolder).toBe('B')
    expect(normalizeSettings({ ...two, activeSpaceFolder: 'zzz' }).activeSpaceFolder).toBe('A')
    expect(normalizeSettings(two).activeSpaceFolder).toBe('A')
  })

  it('always gives a space exactly four toolbar slots', () => {
    for (const slots of [undefined, ['a'], [1, 2, 3, 4], Array(9).fill('x'), 'nope']) {
      expect(activeSpace(normalizeSettings({ toolbarSlots: slots })).toolbarSlots).toHaveLength(4)
    }
  })

  it('never shares a mutable reference with DEFAULT_SETTINGS', () => {
    const s = normalizeSettings({})
    s.spaces[0].theme = 'light'
    s.spaces[0].toolbarSlots[0] = 'h1'
    s.spaces[0].colorPalette.push('#123456')
    expect(DEFAULT_SPACE.theme).toBe('system')
    expect(DEFAULT_SPACE.toolbarSlots).toEqual(['', '', '', ''])
    expect(DEFAULT_SPACE.colorPalette).not.toContain('#123456')
    expect(DEFAULT_SETTINGS.spaces).toHaveLength(1)
  })

  it('gives a settings.json written before colours the starter palette', () => {
    // A MISSING key means "this file predates the feature", and inheriting the
    // starter hues is what lets someone switch auto-colour on without first
    // being sent to build a palette.
    expect(activeSpace(normalizeSettings({ theme: 'dark' })).colorPalette.length).toBeGreaterThan(0)
  })

  it('keeps an EMPTY palette empty', () => {
    // The distinction the line above turns on. An empty array is a decision the
    // user made with the remove buttons; refilling it from the defaults would
    // make clearing the palette look like a bug in the clear button. The
    // settings page offers "Restore the starter set" for going back.
    expect(activeSpace(normalizeSettings({ colorPalette: [] })).colorPalette).toEqual([])
  })

  it('drops junk from a palette rather than rejecting the space around it', () => {
    const s = activeSpace(normalizeSettings({ colorPalette: ['#fff', 'banana', '#FFFFFF', '#0a0a0a'] }))
    expect(s.colorPalette).toEqual(['#ffffff', '#0a0a0a'])
  })

  it('falls back on an out-of-range colour style', () => {
    expect(activeSpace(normalizeSettings({ colorStyle: 'sideways' })).colorStyle).toBe(
      DEFAULT_SPACE.colorStyle
    )
  })

  it('carries the collection through, keeping only what this build can draw', () => {
    // shared/looks.ts owns the rules and tests them; this pins that the fields
    // are actually read by the normaliser, which is what a hand-edited or
    // half-synced settings.json meets first.
    const s = normalizeSettings({ pageLookLibrary: ['dots', 'nope'], tintLibrary: ['#ABCDEF@12', 'x'] })
    expect(s.pageLookLibrary).toEqual(['dots'])
    expect(s.tintLibrary).toEqual(['#abcdef@12'])
    expect(normalizeSettings({}).pageLookLibrary).toEqual([])
  })

  it('keeps space emoji in full colour unless accent was chosen', () => {
    // a settings.json from before the accent face existed must look unchanged
    expect(normalizeSettings({}).emojiStyle).toBe('colour')
    expect(normalizeSettings({ emojiStyle: 'accent' }).emojiStyle).toBe('accent')
    for (const bad of ['color', 'mono', '', 1, null]) {
      expect(normalizeSettings({ emojiStyle: bad }).emojiStyle).toBe('colour')
    }
  })

  it('keeps each voice note skip button on one of its five choices', () => {
    // set by right-clicking either button; a file from before they could be set
    // reads as the 10 seconds they always were
    expect(normalizeSettings({}).voiceSkip).toEqual({ back: 10, forward: 10 })
    expect(normalizeSettings({ voiceSkip: { back: 5, forward: 60 } }).voiceSkip).toEqual({ back: 5, forward: 60 })
    // hand-edited or half-synced: each side falls back on its own
    expect(normalizeSettings({ voiceSkip: { back: 7, forward: 30 } }).voiceSkip).toEqual({ back: 10, forward: 30 })
    expect(normalizeSettings({ voiceSkip: { back: '15', forward: null } }).voiceSkip).toEqual({ back: 10, forward: 10 })
    expect(normalizeSettings({ voiceSkip: 'x' }).voiceSkip).toEqual({ back: 10, forward: 10 })
  })

  it('drops the colour marker from an emoji only for the accent face', () => {
    // U+FE0F makes Chromium skip the one-colour font; colour mode needs it,
    // or a pencil draws as a black text glyph
    const detective = '\u{1F575}️‍♂️'
    expect(shownEmoji(detective, 'accent')).toBe('\u{1F575}‍♂')
    expect(shownEmoji(detective, 'colour')).toBe(detective)
    expect(shownEmoji('\u{1F4DA}', 'accent')).toBe('\u{1F4DA}')
  })

})

// The migration is the part that touches every existing user's real settings, so
// it gets tested from a realistic old file rather than from synthetic fragments.
describe('normalizeSettings — migration from the flat pre-Spaces shape', () => {
  const OLD = {
    theme: 'light',
    density: 'compact',
    accent: 'blue',
    accentMode: 'tint',
    freeArrange: true,
    compactNav: true,
    toolbarSlots: ['h1', '', 'link', ''],
    startup: 'last',
    lastNotePath: 'notes/a.md',
    dateFormat: 'ymd',
    numberFormat: 'comma',
    timezone: 'Europe/London'
  }

  it('lifts every per-space value into one unbound space, verbatim', () => {
    const s = normalizeSettings(OLD)
    expect(s.spaces).toHaveLength(1)
    expect(s.spaces[0]).toEqual({
      ...DEFAULT_SPACE,
      folder: '', // unbound — reconcileSpaces binds it to the vault's first folder
      theme: 'light',
      density: 'compact',
      accent: 'blue',
      accentMode: 'tint',
      freeArrange: true,
      compactNav: true,
      toolbarSlots: ['h1', '', 'link', '']
    })
  })

  it('leaves the global fields at the top level', () => {
    const s = normalizeSettings(OLD)
    // If one of these ever gets demoted into a Space by a refactor, this is what
    // notices: a per-space `startup` would mean the app opened differently
    // depending on which space was last active, which is nonsense.
    expect(s.startup).toBe('last')
    expect(s.dateFormat).toBe('ymd')
    expect(s.numberFormat).toBe('comma')
    expect(s.timezone).toBe('Europe/London')
  })

  it('reads a pre-tabs `lastNotePath` as a one-tab session', () => {
    // The note someone had open before tabs existed IS their session, so it
    // comes back on the next launch instead of being dropped as an unknown key.
    const s = normalizeSettings(OLD)
    expect(s.session).toEqual({ tabs: ['notes/a.md'], panes: ['notes/a.md'], focus: 0 })
    // ...and once `session` exists it wins: the stale key is never read again,
    // which is what keeps the migration idempotent.
    const next = normalizeSettings({
      ...OLD,
      session: { tabs: ['b.md', 'c.md'], panes: ['c.md'], focus: 0 }
    })
    expect(next.session.tabs).toEqual(['b.md', 'c.md'])
  })

  it('keeps a junk session from reaching the layout', () => {
    const s = normalizeSettings({ session: { tabs: ['a.md', 7, null], panes: 'nope', focus: -3 } })
    expect(s.session).toEqual({ tabs: ['a.md'], panes: [], focus: 0 })
  })

  it('lets spaces win over leftover top-level keys', () => {
    // only reachable by hand-editing, but it is the rule that keeps the
    // function idempotent
    const s = normalizeSettings({ theme: 'light', spaces: [{ folder: 'A', theme: 'dark' }] })
    expect(activeSpace(s).theme).toBe('dark')
  })

  it('is idempotent', () => {
    // the test that catches a migration which re-migrates its own output
    for (const raw of [OLD, {}, null, { spaces: [{ folder: 'A' }, { folder: 'A' }] }]) {
      const once = normalizeSettings(raw)
      expect(normalizeSettings(once)).toEqual(once)
    }
  })

  it('carries an existing user through to a real folder', () => {
    // the whole point of migrating unbound: their theme and density must survive
    // becoming folder-shaped, not reset to defaults
    const migrated = normalizeSettings(OLD)
    const next = reconcileSpaces(migrated, ['Revision', 'Journal'])
    expect(next?.spaces?.[0]).toMatchObject({ folder: 'Revision', theme: 'light', density: 'compact' })
    expect(next?.spaces?.[1]).toMatchObject({ folder: 'Journal', theme: DEFAULT_SPACE.theme })
    expect(next?.activeSpaceFolder).toBe('Revision')
  })
})

describe('reconcileSpaces', () => {
  const withFolders = (...folders: string[]): AppSettings =>
    normalizeSettings({ spaces: folders.map((folder) => ({ folder })), activeSpaceFolder: folders[0] })

  it('returns null when the folders already match', () => {
    expect(reconcileSpaces(withFolders('A', 'B'), ['A', 'B'])).toBeNull()
  })

  it('adopts a folder created outside the app', () => {
    const next = reconcileSpaces(withFolders('A'), ['A', 'B'])
    expect(next?.spaces?.map((x) => x.folder)).toEqual(['A', 'B'])
  })

  it('keeps each surviving space settings and position', () => {
    const s = normalizeSettings({
      spaces: [{ folder: 'A', theme: 'light' }, { folder: 'B', density: 'ultra' }]
    })
    const next = reconcileSpaces(s, ['B', 'A', 'C'])
    // order follows the SAVED order for known folders, not the disk order
    expect(next?.spaces?.map((x) => x.folder)).toEqual(['A', 'B', 'C'])
    expect(next?.spaces?.[0].theme).toBe('light')
    expect(next?.spaces?.[1].density).toBe('ultra')
  })

  it('rebinds a space whose folder was renamed outside the app', () => {
    // "A" is gone and "Renamed" is new: the orphan adopts it and keeps its look,
    // which is what stops an Explorer rename wiping a space's settings
    const s = normalizeSettings({ spaces: [{ folder: 'A', theme: 'light' }] })
    const next = reconcileSpaces(s, ['Renamed'])
    expect(next?.spaces).toHaveLength(1)
    expect(next?.spaces?.[0]).toMatchObject({ folder: 'Renamed', theme: 'light' })
  })

  it('drops a space whose folder is gone with nothing to adopt', () => {
    const next = reconcileSpaces(withFolders('A', 'B'), ['A'])
    expect(next?.spaces?.map((x) => x.folder)).toEqual(['A'])
  })

  it('repoints the active space when its folder disappears', () => {
    const s = { ...withFolders('A', 'B'), activeSpaceFolder: 'B' }
    expect(reconcileSpaces(s, ['A'])?.activeSpaceFolder).toBe('A')
  })

  // REGRESSION. Dropping the last space when there's nothing to bind to reset
  // the user's theme and density to the defaults — silently, on a vault whose
  // top level holds only notes, and on deleting your last space.
  it('keeps the last space as the whole-vault space rather than losing its look', () => {
    const s = normalizeSettings({ theme: 'light', density: 'ultra', compactNav: true })
    const next = reconcileSpaces(s, [])
    const after = { ...s, ...next }
    expect(after.spaces).toHaveLength(1)
    expect(after.spaces[0].folder).toBe('')
    expect(activeSpace(after)).toMatchObject({ theme: 'light', density: 'ultra', compactNav: true })
  })

  it('converges once unbound — no write on every tree load', () => {
    // the reference-preserving half of the fix above: rebuilding the object
    // each time would make `same` always false and rewrite settings.json on
    // every watcher event
    const s = normalizeSettings({ theme: 'light' })
    const after = { ...s, ...reconcileSpaces(s, []) }
    expect(reconcileSpaces(after, [])).toBeNull()
  })

  it('binds the kept whole-vault space once a folder appears', () => {
    const s = normalizeSettings({ theme: 'light' })
    const flat = { ...s, ...reconcileSpaces(s, []) }
    const next = reconcileSpaces(flat, ['Revision'])
    expect(next?.spaces?.[0]).toMatchObject({ folder: 'Revision', theme: 'light' })
  })

  it('leaves a brand-new vault alone', () => {
    expect(reconcileSpaces(DEFAULT_SETTINGS, [])).toBeNull()
  })

  // REGRESSION. With no spaces at all, withSpacePatch matched nothing, so on a
  // vault whose top level holds only notes every theme/accent/density control
  // silently did nothing.
  it('leaves a fresh vault with a patchable space', () => {
    const s = DEFAULT_SETTINGS
    const patched = { ...s, ...withSpacePatch(s, activeSpace(s).folder, { theme: 'light' }) }
    expect(activeSpace(patched).theme).toBe('light')
  })

  it('never exceeds the cap, however many folders exist', () => {
    const folders = Array.from({ length: 20 }, (_, i) => `f${i}`)
    const next = reconcileSpaces(DEFAULT_SETTINGS, folders)
    expect(next?.spaces).toHaveLength(SPACE_CAP)
  })

  it('does not mutate the settings it was given', () => {
    const s = withFolders('A')
    const before = JSON.stringify(s)
    reconcileSpaces(s, ['A', 'B'])
    expect(JSON.stringify(s)).toBe(before)
  })
})

describe('activeSpace', () => {
  it('finds the active space', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A' }, { folder: 'B' }], activeSpaceFolder: 'B' })
    expect(activeSpace(s).folder).toBe('B')
  })

  it('falls back to the first space when the folder is unknown', () => {
    const s = { ...normalizeSettings({ spaces: [{ folder: 'A' }] }), activeSpaceFolder: 'nope' }
    expect(activeSpace(s).folder).toBe('A')
  })

  it('returns the whole-vault space when there are none', () => {
    // a vault with no top-level folders still has to paint and still has to
    // show its notes — folder '' means the vault root
    const s = activeSpace(DEFAULT_SETTINGS)
    expect(s.folder).toBe('')
    expect(s.theme).toBe(DEFAULT_SPACE.theme)
  })
})

describe('withSpacePatch / withSpaceRenamed / withNewSpace / withoutSpace', () => {
  const three = (): AppSettings =>
    normalizeSettings({ spaces: [{ folder: 'A' }, { folder: 'B' }, { folder: 'C' }], activeSpaceFolder: 'A' })

  it('patches only the named space and does not mutate the input', () => {
    const s = three()
    const before = JSON.stringify(s)
    const next = withSpacePatch(s, 'B', { theme: 'light' })
    expect(next.spaces?.map((x) => x.theme)).toEqual(['system', 'light', 'system'])
    expect(JSON.stringify(s)).toBe(before)
  })

  it('ignores an unknown folder rather than appending a phantom space', () => {
    const s = three()
    expect(withSpacePatch(s, 'nope', { theme: 'light' }).spaces).toEqual(s.spaces)
  })

  it('refuses to let a patch change the folder', () => {
    // folder is the identity AND a real directory — only withSpaceRenamed may
    // move it, because that has to happen on disk too
    const next = withSpacePatch(three(), 'A', { folder: 'hacked', theme: 'light' } as never)
    expect(next.spaces?.[0].folder).toBe('A')
    expect(next.spaces?.[0].theme).toBe('light')
  })

  it('re-keys a renamed space, following the active one', () => {
    // (This used to rename to "Archive" — since 2026-10-08 that name belongs
    // to the archive and is refused; see the archive block below.)
    const next = withSpaceRenamed(three(), 'A', 'Atlas')
    expect(next.spaces?.map((x) => x.folder)).toEqual(['Atlas', 'B', 'C'])
    expect(next.activeSpaceFolder).toBe('Atlas')
  })

  it('leaves the active space alone when renaming a different one', () => {
    expect(withSpaceRenamed(three(), 'C', 'Zed').activeSpaceFolder).toBe('A')
  })

  it('ignores a rename of an unknown space, or a no-op rename', () => {
    expect(withSpaceRenamed(three(), 'nope', 'X')).toEqual({})
    expect(withSpaceRenamed(three(), 'A', 'A')).toEqual({})
  })

  it('registers a new space and switches to it', () => {
    const next = withNewSpace(three(), 'D')
    expect(next.spaces?.map((x) => x.folder)).toEqual(['A', 'B', 'C', 'D'])
    expect(next.activeSpaceFolder).toBe('D')
  })

  it('refuses a duplicate, an empty name, or one past the cap', () => {
    expect(withNewSpace(three(), 'B')).toEqual({})
    expect(withNewSpace(three(), '')).toEqual({})
    const full = normalizeSettings({
      spaces: Array.from({ length: SPACE_CAP }, (_, i) => ({ folder: `f${i}` }))
    })
    expect(withNewSpace(full, 'extra')).toEqual({})
  })

  // REGRESSION. Adding your first real space used to APPEND beside the lone
  // unbound placeholder rather than replacing it, leaving a ghost entry
  // (folder: '') in the switcher: indistinguishable from a real space, and
  // silently sending every new note/folder to the vault root once clicked.
  it('rebinds the lone unbound placeholder instead of appending beside it', () => {
    const fresh = normalizeSettings({ theme: 'light' }) // one space, folder ''
    const next = withNewSpace(fresh, 'Work')
    expect(next.spaces).toHaveLength(1)
    expect(next.spaces?.[0]).toMatchObject({ folder: 'Work', theme: 'light' })
    expect(next.activeSpaceFolder).toBe('Work')
  })

  it('still appends normally once a real space already exists', () => {
    const one = normalizeSettings({ spaces: [{ folder: 'A' }] })
    const next = withNewSpace(one, 'B')
    expect(next.spaces?.map((x) => x.folder)).toEqual(['A', 'B'])
  })

  it('selects the LEFT neighbour when the active space is removed', () => {
    // positional switcher, so selection lands next to where the finger was
    const s = { ...three(), activeSpaceFolder: 'B' }
    expect(withoutSpace(s, 'B').activeSpaceFolder).toBe('A')
  })

  it('selects the new first space when the leftmost active one is removed', () => {
    expect(withoutSpace(three(), 'A').activeSpaceFolder).toBe('B')
  })

  it('leaves the active space alone when removing a different one', () => {
    expect(withoutSpace(three(), 'C').activeSpaceFolder).toBe('A')
  })

  it('turns the last space into the whole-vault space rather than removing it', () => {
    // spaces is never empty: with none, withSpacePatch has nothing to match and
    // every appearance control silently stops working
    const one = normalizeSettings({ spaces: [{ folder: 'A', theme: 'light' }], activeSpaceFolder: 'A' })
    const next = withoutSpace(one, 'A')
    expect(next.spaces).toHaveLength(1)
    expect(next.spaces?.[0]).toMatchObject({ folder: '', theme: 'light' })
    expect(next.activeSpaceFolder).toBe('')
  })

  it('ignores an unknown folder', () => {
    expect(withoutSpace(three(), 'nope')).toEqual({})
  })

  // Settings → Spaces drag-to-reorder. The sidebar switcher reads this same
  // list, so the order set here is the order shown everywhere.
  it('moves a space before another, keeping its settings and the open space', () => {
    const s = withSpacePatch(three(), 'C', { theme: 'light' })
    const next = withSpaceMoved({ ...three(), ...s }, 'C', 'A')
    expect(next.spaces?.map((x) => x.folder)).toEqual(['C', 'A', 'B'])
    expect(next.spaces?.[0].theme).toBe('light')
    expect(next.activeSpaceFolder).toBeUndefined()
  })

  it('moves a space to the end when dropped after the last one', () => {
    expect(withSpaceMoved(three(), 'A', null).spaces?.map((x) => x.folder)).toEqual(['B', 'C', 'A'])
  })

  it('moves a space rightwards to sit before the target', () => {
    expect(withSpaceMoved(three(), 'A', 'C').spaces?.map((x) => x.folder)).toEqual(['B', 'A', 'C'])
  })

  it('does nothing for a drop that would not change the order', () => {
    // dropping on itself, or just before its own right-hand neighbour, is a
    // no-op — an empty patch means no pointless settings.json write
    expect(withSpaceMoved(three(), 'B', 'B')).toEqual({})
    expect(withSpaceMoved(three(), 'A', 'B')).toEqual({})
    expect(withSpaceMoved(three(), 'C', null)).toEqual({})
  })

  // Reuben, 2026-10-03: "the numbers shouldn't change, it prompts them to add
  // a name and a logo" — a number belongs to its space, not to a position.
  it('keeps each space its own number when the order changes', () => {
    const moved = withSpaceMoved(three(), 'C', 'A')
    expect(moved.spaces?.map((x) => [x.folder, x.num])).toEqual([['C', 3], ['A', 1], ['B', 2]])
  })

  it('numbers a file from before numbers by position, then leaves them alone', () => {
    expect(three().spaces.map((x) => x.num)).toEqual([1, 2, 3])
    const reordered = normalizeSettings({ spaces: [{ folder: 'C', num: 3 }, { folder: 'A', num: 1 }] })
    expect(reordered.spaces.map((x) => x.num)).toEqual([3, 1])
  })

  it('gives a new space the lowest number free, and fixes a repeat', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A', num: 1 }, { folder: 'C', num: 3 }], activeSpaceFolder: 'A' })
    expect(withNewSpace(s, 'D').spaces?.map((x) => x.num)).toEqual([1, 3, 2])
    const twice = [{ ...s.spaces[0] }, { ...s.spaces[1], num: 1 }]
    expect(numberSpaces(twice).map((x) => x.num)).toEqual([1, 2])
    expect(numberSpaces(s.spaces)).toBe(s.spaces) // unchanged list, same reference
  })

  it('ignores an unknown folder or target', () => {
    expect(withSpaceMoved(three(), 'nope', 'A')).toEqual({})
    expect(withSpaceMoved(three(), 'A', 'nope')).toEqual({})
  })
})

describe('normalizeThemeCache / settingsFromThemeCache', () => {
  const DEFAULT_CACHE = {
    theme: DEFAULT_SPACE.theme,
    density: DEFAULT_SPACE.density,
    textTone: DEFAULT_SPACE.textTone,
    buttonDefinition: DEFAULT_SPACE.buttonDefinition,
    corners: DEFAULT_SPACE.corners
  }

  it('never throws, and defaults on junk', () => {
    for (const j of [null, undefined, 0, 'nope', [], { theme: 'neon', density: 9, corners: 'wobbly' }]) {
      expect(normalizeThemeCache(j)).toEqual(DEFAULT_CACHE)
    }
  })

  it('reads a cache file written by an older build', () => {
    // the keys added since (textTone, buttonDefinition) must default rather
    // than throw or blank the two that were always there — this is the file
    // read synchronously before first paint, so a bad read is a visible flash
    expect(normalizeThemeCache({ theme: 'light', density: 'ultra' })).toEqual({
      ...DEFAULT_CACHE,
      theme: 'light',
      density: 'ultra'
    })
  })

  it('round-trips every paint value <html> needs', () => {
    const cache = { theme: 'black', density: 'ultra', textTone: 'white', buttonDefinition: true, corners: 'sharp' } as const
    expect(normalizeThemeCache(cache)).toEqual(cache)
  })

  it('builds a valid no-vault AppSettings from the cache', () => {
    const s = settingsFromThemeCache({
      theme: 'black',
      density: 'ultra',
      textTone: 'white',
      buttonDefinition: true,
      corners: 'round'
    })
    expect(activeSpace(s)).toMatchObject({
      theme: 'black',
      density: 'ultra',
      textTone: 'white',
      buttonDefinition: true,
      corners: 'round'
    })
    expect(normalizeSettings(s)).toEqual(s)
  })
})

describe('normalizeUpdatePrefs', () => {
  it('defaults to auto-update on', () => {
    expect(DEFAULT_UPDATE_PREFS.autoUpdate).toBe(true)
    for (const junk of [null, undefined, 0, 'nope', [], NaN]) {
      expect(normalizeUpdatePrefs(junk)).toEqual(DEFAULT_UPDATE_PREFS)
    }
  })

  it('honours an explicit false', () => {
    // the one value that must survive a round trip, or turning updates off
    // silently turns itself back on
    expect(normalizeUpdatePrefs({ autoUpdate: false }).autoUpdate).toBe(false)
  })

  it('ignores a non-boolean rather than coercing it', () => {
    expect(normalizeUpdatePrefs({ autoUpdate: 'false' }).autoUpdate).toBe(true)
    expect(normalizeUpdatePrefs({ autoUpdate: 0 }).autoUpdate).toBe(true)
  })

  it('ignores a stale betaChannel key from a config an older build wrote', () => {
    // the beta channel is gone; an old config that still carries it must import
    // cleanly, not be rejected
    expect(normalizeUpdatePrefs({ autoUpdate: false, betaChannel: true })).toEqual({
      autoUpdate: false
    })
  })
})

describe('a space saved on the removed Narrow lined look', () => {
  // Through the real loader, and through the preset path that shares it.
  it('loads as Lined, in settings and in a saved preset', async () => {
    const { normalizeSettings, normalizeLook } = await import('./settings')
    expect(normalizeSettings({ spaces: [{ pageLook: 'lined-tight' }] }).spaces[0].pageLook).toBe('lined')
    expect(normalizeLook({ pageLook: 'lined-tight' }).pageLook).toBe('lined')
  })
})

describe('colour picker memory + note formatting colours (2026-10-03)', () => {
  it('keeps recent and starred colours app-wide, cleaned and capped', async () => {
    const { normalizeSettings, RECENT_COLORS_MAX, SAVED_COLORS_MAX } = await import('./settings')
    const s = normalizeSettings({
      recentColors: ['#ABC', 'junk', '#aabbcc', '#111111', '#222222', '#333333'],
      savedColors: ['#010101', '#020202', '#030303', '#040404', '#050505', '#060606']
    })
    // '#ABC' and '#aabbcc' are one colour, so the duplicate goes
    expect(s.recentColors).toEqual(['#aabbcc', '#111111', '#222222'])
    expect(s.recentColors).toHaveLength(RECENT_COLORS_MAX)
    expect(s.savedColors).toHaveLength(SAVED_COLORS_MAX)
    // an old settings.json has neither, and that is an empty list, not an error
    expect(normalizeSettings({}).recentColors).toEqual([])
    expect(normalizeSettings({}).savedColors).toEqual([])
  })

  it('gives every space every formatting kind, unset by default', async () => {
    const { normalizeSettings, FORMAT_KINDS } = await import('./settings')
    const fc = normalizeSettings({}).spaces[0].formatColors
    expect(Object.keys(fc)).toEqual([...FORMAT_KINDS])
    for (const k of FORMAT_KINDS) expect(fc[k]).toEqual({ tc: '', hl: '' })
  })

  it('keeps a good colour beside a bad one, per kind and per layer', async () => {
    const { normalizeSettings } = await import('./settings')
    const fc = normalizeSettings({
      spaces: [{ formatColors: { h1: { tc: '#FF0', hl: 'red' }, bold: 'yellow', nope: { tc: '#000000' } } }]
    }).spaces[0].formatColors
    expect(fc.h1).toEqual({ tc: '#ffff00', hl: '' })
    expect(fc.bold).toEqual({ tc: '', hl: '' })
    expect('nope' in fc).toBe(false)
  })

  it('copies formatting colours into a look rather than sharing them', async () => {
    const { normalizeSettings, spaceLook } = await import('./settings')
    const space = normalizeSettings({ spaces: [{ formatColors: { h1: { tc: '#ffff00' } } }] }).spaces[0]
    const look = spaceLook(space)
    expect(look.formatColors.h1.tc).toBe('#ffff00')
    look.formatColors.h1.tc = '#000000'
    expect(space.formatColors.h1.tc).toBe('#ffff00')
  })
})

// THE ARCHIVE (2026-10-08). One more top-level folder with a look of its own,
// kept OUT of the spaces list (Reuben: "make sure it's separate from main space
// customisation"). These pin the separation — the bugs it guards against are
// the archive turning up as a space, or a space's look silently resetting.
describe('the archive', () => {
  it('starts as a fresh look on a folder called Archive, outside the spaces', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A' }] })
    expect(s.archive.folder).toBe('Archive')
    expect(s.spaces.map((x) => x.folder)).toEqual(['A'])
  })

  it('takes over a space that was already called Archive, keeping its look', () => {
    const s = normalizeSettings({
      spaces: [{ folder: 'Work' }, { folder: 'archive', theme: 'light', emoji: '📦' }],
      activeSpaceFolder: 'Work'
    })
    expect(s.spaces.map((x) => x.folder)).toEqual(['Work'])
    expect(s.archive).toMatchObject({ folder: 'archive', theme: 'light', emoji: '📦' })
  })

  it('leaves a whole-vault space with the same look when the archive was the only space', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'Archive', theme: 'light' }] })
    expect(s.spaces).toHaveLength(1)
    expect(s.spaces[0]).toMatchObject({ folder: '', theme: 'light' })
  })

  it('keeps being in the archive across a save', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A' }], activeSpaceFolder: 'Archive' })
    expect(s.activeSpaceFolder).toBe('Archive')
    expect(activeSpace(s)).toBe(s.archive)
  })

  it('round-trips: normalising its own output changes nothing', () => {
    const once = normalizeSettings({
      spaces: [{ folder: 'A' }, { folder: 'Archive', density: 'compact' }],
      activeSpaceFolder: 'Archive'
    })
    expect(normalizeSettings(JSON.parse(JSON.stringify(once)))).toEqual(once)
  })

  it('is never adopted as a space by a reconcile, whatever its spelling', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A' }] })
    const next = reconcileSpaces(s, ['A', 'ARCHIVE', 'B'])
    expect(next?.spaces?.map((x) => x.folder)).toEqual(['A', 'B'])
    // and the archive's recorded name follows what is on disk
    expect(next?.archive?.folder).toBe('ARCHIVE')
  })

  it('keeps you in the archive through a reconcile, even before its folder exists', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A' }], activeSpaceFolder: 'Archive' })
    expect(reconcileSpaces(s, ['A'])).toBeNull()
  })

  it('takes the same patches as a space, on its own', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A' }] })
    const next = withSpacePatch(s, 'Archive', { theme: 'light' })
    expect(next.archive?.theme).toBe('light')
    expect(next.archive?.folder).toBe('Archive')
    expect(next.spaces).toBeUndefined()
  })

  it('cannot be taken by renaming a space, or made into a second one', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A' }] })
    expect(withSpaceRenamed(s, 'A', 'Archive')).toEqual({})
    expect(withSpaceRenamed(s, 'A', 'archive')).toEqual({})
    expect(withNewSpace(s, 'Archive')).toEqual({})
  })

  it('cannot be deleted or reordered as a space', () => {
    const s = normalizeSettings({ spaces: [{ folder: 'A' }, { folder: 'B' }] })
    expect(withoutSpace(s, 'Archive')).toEqual({})
    expect(withSpaceMoved(s, 'Archive', 'A')).toEqual({})
  })

  it('does not count against the space cap', () => {
    const full = normalizeSettings({
      spaces: [...Array.from({ length: SPACE_CAP }, (_, i) => ({ folder: `f${i}` })), { folder: 'Archive' }]
    })
    expect(full.spaces).toHaveLength(SPACE_CAP)
    expect(full.archive.folder).toBe('Archive')
  })

  it('has a look on the pre-paint fallback too', () => {
    expect(settingsFromThemeCache(normalizeThemeCache({})).archive.folder).toBe('Archive')
    expect(DEFAULT_SETTINGS.archive.folder).toBe('Archive')
  })
})

// Round 2 of the archive (Reuben, 2026-10-26): its sort is saved, and a whole
// space can go into it and come back as a space, look and all.
describe('the archive, round 2', () => {
  const three = (): AppSettings =>
    normalizeSettings({
      spaces: [
        { folder: 'Journal', emoji: '📓' },
        { folder: 'Revision', theme: 'light', emoji: '📚' },
        { folder: 'Work' }
      ],
      activeSpaceFolder: 'Revision'
    })

  it('keeps the archive sort you picked, and falls back to Recently archived on junk', () => {
    expect(normalizeSettings({}).archiveSort).toBe('recent')
    expect(normalizeSettings({ archiveSort: 'az' }).archiveSort).toBe('az')
    expect(normalizeSettings({ archiveSort: 'sideways' }).archiveSort).toBe('recent')
  })

  it('groups the archive by month only when asked, and only for a real yes', () => {
    expect(normalizeSettings({}).archiveByMonth).toBe(false)
    expect(normalizeSettings({ archiveByMonth: true }).archiveByMonth).toBe(true)
    expect(normalizeSettings({ archiveByMonth: 'yes' }).archiveByMonth).toBe(false)
  })

  it('drops archived-space records that are not a path and a space, and repeats', () => {
    const s = normalizeSettings({
      archivedSpaces: [
        { path: 'Archive/Revision', space: { folder: 'Revision', theme: 'light' } },
        { path: 'Archive/Revision', space: { folder: 'Revision', theme: 'dark' } },
        { path: '', space: {} },
        { path: 'Archive/X' },
        'nope',
        null
      ]
    })
    expect(s.archivedSpaces).toHaveLength(1)
    expect(s.archivedSpaces[0].path).toBe('Archive/Revision')
    expect(s.archivedSpaces[0].space.theme).toBe('light')
  })

  it('round-trips with an archived space on record', () => {
    const once = normalizeSettings({
      ...three(),
      archiveSort: 'oldest',
      archivedSpaces: [{ path: 'Archive/Old', space: { folder: 'Old', theme: 'light' } }]
    })
    expect(normalizeSettings(JSON.parse(JSON.stringify(once)))).toEqual(once)
  })

  it('archiving a space forgets it, selects its neighbour, and keeps its look', () => {
    const s = three()
    const next = { ...s, ...withSpaceArchived(s, 'Revision', 'Archive/Revision') }
    expect(next.spaces.map((x) => x.folder)).toEqual(['Journal', 'Work'])
    expect(next.activeSpaceFolder).toBe('Journal')
    expect(next.archivedSpaces).toHaveLength(1)
    expect(next.archivedSpaces[0]).toMatchObject({ path: 'Archive/Revision' })
    expect(next.archivedSpaces[0].space).toMatchObject({ folder: 'Revision', theme: 'light', emoji: '📚' })
  })

  it('archiving a space nobody has does nothing', () => {
    expect(withSpaceArchived(three(), 'Nope', 'Archive/Nope')).toEqual({})
  })

  it('the record follows its folder when it landed as "Revision (2)"', () => {
    const s = three()
    const a = { ...s, ...withSpaceArchived(s, 'Revision', 'Archive/Revision') }
    const b = { ...a, ...withArchivedSpaceMoved(a, 'Archive/Revision', 'Archive/Revision (2)') }
    expect(b.archivedSpaces.map((r) => r.path)).toEqual(['Archive/Revision (2)'])
    expect(withArchivedSpaceMoved(b, 'Archive/Nope', 'Archive/X')).toEqual({})
  })

  it('put back as its own space: a space again, with its look, and not selected', () => {
    const s = three()
    const a = { ...s, ...withSpaceArchived(s, 'Revision', 'Archive/Revision') }
    const b = { ...a, ...withSpaceBack(a, 'Archive/Revision', 'Revision') }
    expect(b.spaces.map((x) => x.folder)).toEqual(['Journal', 'Work', 'Revision'])
    expect(b.spaces[2]).toMatchObject({ theme: 'light', emoji: '📚' })
    expect(b.activeSpaceFolder).toBe('Journal')
    expect(b.archivedSpaces).toEqual([])
  })

  it('a reconcile that got there first is given the look back, not a second space', () => {
    const s = three()
    const a = { ...s, ...withSpaceArchived(s, 'Revision', 'Archive/Revision') }
    const raced = { ...a, ...reconcileSpaces(a, ['Journal', 'Work', 'Revision', 'Archive']) }
    expect(raced.spaces.find((x) => x.folder === 'Revision')?.theme).not.toBe('light')
    const b = { ...raced, ...withSpaceBack(raced, 'Archive/Revision', 'Revision') }
    expect(b.spaces.filter((x) => x.folder === 'Revision')).toHaveLength(1)
    expect(b.spaces.find((x) => x.folder === 'Revision')).toMatchObject({ theme: 'light', emoji: '📚' })
  })

  it('with no record it still comes back as a space, with the default look', () => {
    const s = three()
    const b = { ...s, ...withSpaceBack(s, 'Archive/Old', 'Old') }
    expect(b.spaces.map((x) => x.folder)).toContain('Old')
    expect(b.spaces.find((x) => x.folder === 'Old')?.theme).toBe(DEFAULT_SPACE.theme)
  })

  it('put INTO another space it is a folder, and its kept look is let go', () => {
    const s = three()
    const a = { ...s, ...withSpaceArchived(s, 'Revision', 'Archive/Revision') }
    const b = { ...a, ...withSpaceBack(a, 'Archive/Revision', 'Journal/Revision') }
    expect(b.spaces.map((x) => x.folder)).toEqual(['Journal', 'Work'])
    expect(b.archivedSpaces).toEqual([])
  })

  it('at the space cap nothing changes and the record is kept for later', () => {
    const full = normalizeSettings({
      spaces: Array.from({ length: SPACE_CAP }, (_, i) => ({ folder: `S${i}` })),
      archivedSpaces: [{ path: 'Archive/Old', space: { folder: 'Old' } }]
    })
    expect(withSpaceBack(full, 'Archive/Old', 'Old')).toEqual({})
  })
})

describe('normalizeSettings — how often an earlier version is kept', () => {
  it('starts on "when you close the note", for a new file and an old one', () => {
    expect(DEFAULT_SETTINGS.versionEvery).toBe('close')
    expect(normalizeSettings({}).versionEvery).toBe('close')
  })
  it('keeps every real choice and drops anything else', () => {
    for (const v of ['close', 'quit', '1', '5', '15'] as const) expect(normalizeSettings({ versionEvery: v }).versionEvery).toBe(v)
    expect(normalizeSettings({ versionEvery: '30' }).versionEvery).toBe('close')
    expect(normalizeSettings({ versionEvery: 5 }).versionEvery).toBe('close')
  })
})
