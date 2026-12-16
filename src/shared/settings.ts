// App settings — the contract shared by main, preload, and renderer.
// Pure types + validation, no fs and no DOM, so it is safe to import anywhere.
// Persisted per-vault in <vault>/.mdnotes/settings.json (rule 2); a theme+density
// mirror is cached in userData purely for pre-vault first paint.
//
// SPACES. The vault's top-level folders ARE the spaces — the layer between the
// vault and the folders you see in the sidebar:
//
//     <vault>/            the folder picked at onboarding
//       Revision/         a SPACE
//         Physics/        an ordinary folder, shown in the sidebar
//           waves.md
//       Journal/          another space
//
// **The folders on disk are the source of truth** (rule 1): this file only
// decorates them with a look — emoji, theme, accent, density, arranging, the
// four format-bar buttons. `reconcileSpaces` adopts folders that appeared and
// drops entries whose folder is gone, so making a folder in Explorer makes a
// space, and deleting one removes it. A space is identified by its `folder`,
// which is also its display name (renaming a space renames the folder).
//
// `folder: ''` means "the whole vault" — the fallback when a vault has no
// top-level folders yet, so a fresh or flat vault still shows its notes.
//
// DOWNGRADE CAVEAT: an older build reading this file drops the unknown `spaces`
// key and writes a flat file back; upgrading then re-migrates from one space
// only. Unavoidable without a schema-version refusal path — documented rather
// than engineered around.

import { COLOR_NAMES, isColorToken, type ColorToken } from './palette'
import { DEFAULT_PALETTE, normalizeHex, normalizePalette } from './color'
import {
  normalizePageLookIntensity,
  migratePageLook,
  normalizePageLookLibrary,
  normalizeTintLibrary,
  PAGE_LOOK_INTENSITY_DEFAULT
} from './looks'
import { normalizeVoiceSkip, VOICE_SKIP_DEFAULT, type VoiceSkip } from './voiceNote'
import { DEFAULT_VERSION_EVERY, isVersionEvery, type VersionEveryId } from './noteVersions'

/** 'black' is Extra dark: the dark ramp with every surface taken to (near)
 *  pitch black, for OLED panels and dim rooms. It is a VARIANT of dark, not a
 *  third independent palette — theme.css only overrides what differs. */
/** 'slate' is Slate (2026-10-03, Reuben asked for a grey theme and picked
 *  #303446, a dark blue-grey): another VARIANT of dark, like 'black' — light
 *  ink on a blue-grey page. */
export type ResolvedThemeId = 'dark' | 'light' | 'black' | 'slate'
/** 'system' follows the OS light/dark setting rather than naming a ramp
 *  directly — theme.css has no rule for it, so anything that paints from a
 *  theme (applySettings, the pre-paint script in index.html) must resolve it
 *  to a ResolvedThemeId via the OS preference first. Stored as-is in
 *  settings.json/theme-cache.json: main never resolves it, only the renderer
 *  does, since that's the only process with a `prefers-color-scheme` to ask. */
export type ThemeId = ResolvedThemeId | 'system'
/** The two ways the revealed syntax marks can read in Markdown pro. */
export const RAW_MARK_STYLES = ['faded', 'colour'] as const
export type RawMarkStyleId = (typeof RAW_MARK_STYLES)[number]

/** How bright body text is on a dark theme. 'grey' is the long-standing soft
 *  ramp (#d6d6d6 at the top); 'white' pushes it to full white for maximum
 *  contrast. Ignored by the light theme, which has no white to give. */
export type TextToneId = 'grey' | 'white'
export type DensityId = 'large' | 'cozy' | 'compact' | 'ultra'
/** How wide the editor's text column is allowed to grow. 'normal' is the
 *  long-standing reading width; 'wide' and 'full' trade line length for using
 *  more of a large monitor, which 'normal' leaves as empty space either side. */
export type EditorWidthId = 'normal' | 'wide' | 'full'
/** The shape of every corner in the app — buttons, tabs, panels, the space
 *  buttons, maths boxes (Reuben, 2026-10-26). 'rounded' is the look the app
 *  has always had; 'round' (shown as "Extra round") makes every corner about a
 *  quarter rounder, for a softer read; 'sharp' squares them all off, round-ended
 *  things included, for an even, stacked look. theme.css turns it into the
 *  three corner sizes (`--r-*`) and the sidebar's row corner, so nothing that
 *  draws a corner has to know this setting exists. */
export type CornerStyleId = 'sharp' | 'rounded' | 'round'
export type AccentMode = 'text' | 'tint'
/** How every space's emoji is drawn: the OS's own full-colour emoji, or the
 *  bundled one-colour Noto Emoji set painted in the accent (theme.css). */
export type EmojiStyle = 'colour' | 'accent'

/** A space emoji as it should be drawn. Stored in Unicode's full form, whose
 *  U+FE0F means "show me in colour" — and Chromium honours that by skipping the
 *  one-colour font for a colour one, so ❤️, ✏️, 🕵️‍♂️ and ~400 others came out
 *  in full colour in accent mode (measured 2026-09-28). Stripped for accent
 *  only: in colour mode ✏ without it draws as a plain black text glyph. */
export function shownEmoji(emoji: string, style: EmojiStyle): string {
  return style === 'accent' ? emoji.replace(/️/g, '') : emoji
}
/** Where a note's or folder's own colour is painted in the sidebar, quietest
 *  first. 'tag' puts it on the grip — the 3×2 dot handle at the head of the row
 *  — so the row is marked without being recoloured. 'row' washes the row at low
 *  alpha, keeping the theme's own text colours. 'solid' fills the row with the
 *  colour outright, and is the only one that has to restate the text colour:
 *  the ink flips to black or white by luminance (`inkOn`), because at full
 *  strength the theme's ramp has nothing to say about what is readable on a
 *  colour the user chose. */
export type ColorStyle = 'tag' | 'row' | 'solid'
/** Where a note's links strip sits. 'top' is the long-standing spot, under the
 *  format bar; 'bottom' fixes it to the bottom of the note instead, for a space
 *  whose header is already busy with tabs, the path bar and the title. */
export type LinksPosition = 'top' | 'bottom'
export type StartupId = 'empty' | 'last'
export type DateFormatId = 'full' | 'short' | 'mdy' | 'dmy' | 'ymd' | 'relative'
export type NumberFormatId = 'default' | 'comma' | 'dot'

/** Assignable buttons on the format bar: two left of the built-in group, two
 *  right of it. Fixed at four so the bar's shape never depends on the file. */
export const TOOLBAR_SLOTS = 4

/** How many spaces a vault may have. Capped so the sidebar switcher stays
 *  glanceable — a few short rows of emoji (seven to a row at the default
 *  sidebar width, so 15 is three rows; see the switcher in Sidebar.tsx) rather
 *  than a crowded strip. Raised from 10 to 15 on 2026-10-02 (Reuben). */
export const SPACE_CAP = 15

export type SidebarSide = 'left' | 'right'

/** One space: a top-level vault folder, plus how the app looks while you're in
 *  it. */
export interface Space {
  /** The top-level folder name, vault-relative — the identity AND the display
   *  name (renaming a space renames the folder). '' is the whole vault, used
   *  when there are no top-level folders yet. */
  folder: string
  /** The number a space shows until it is given an emoji (Settings → Spaces
   *  and the sidebar's switcher). Handed out once — the lowest one free — and
   *  then it stays with the space: dragging spaces into a new order does NOT
   *  renumber them (Reuben, 2026-10-03: the number is a nudge to give the space
   *  a name and an emoji, not a position). 0 = not numbered yet; every list
   *  that leaves this file has been through `numberSpaces`. Not part of a look
   *  (`SpaceLook`), so a preset never carries one to another space. */
  num: number
  emoji: string
  // --- appearance ---
  theme: ThemeId
  /** brightness of body text on the dark themes; the light theme ignores it */
  textTone: TextToneId
  /** stronger edges on buttons and controls. Off is the app's own borders; on
   *  swaps them for a per-theme colour that stands further off the background.
   *  Works in every theme, unlike `textTone`. */
  buttonDefinition: boolean
  /** how tightly the sidebar packs rows */
  density: DensityId
  /** the shape of every corner — see CornerStyleId */
  corners: CornerStyleId
  /** how wide the editor's text column grows — the sidebar and note chrome are
   *  unaffected, this is only the writing area itself */
  editorWidth: EditorWidthId
  /** accent id from the renderer palette; 'default' means no accent */
  accent: string
  /** whether the accent recolours just the text or surfaces too */
  accentMode: AccentMode
  /** In `text` mode only: colour EVERY piece of interface text with the accent
   *  — settings hints and labels, sidebar previews, the tab strip, the path
   *  bar — not just the named list `text` mode paints on its own. OFF by
   *  default.
   *
   *  **A note's own body is never included, in either state.** That was tried
   *  for one afternoon (2026-09-06, as `accentNoteText`) and withdrawn the same
   *  day: the colour of the words in a note is already the user's to set, per
   *  selection, through highlight and text colour (rule 4). One space-wide
   *  switch quietly overriding all of it is two features fighting over the same
   *  pixels, and the note always loses. Off, `text` mode paints headings,
   *  sidebar titles, a note's properties and the sidebar's own furniture; on,
   *  it paints those and every other label in the interface. Neither touches
   *  what you wrote.
   *
   *  Meaningless in `tint` mode, whose ramp tints the ink lightly by design.
   *  Stored regardless so switching modes and back doesn't forget it. */
  accentUiText: boolean
  // --- entry colour ---
  // The accent above is ONE colour for the whole app. These are about telling
  // individual rows apart from each other, which is a different job: the colour
  // lives on the entry (workspace.json's `EntryMeta.color`) and only how it is
  // PAINTED is decided here, per space — a revision space full of subject
  // folders wants the whole row washed, a journal wants a quiet tag or nothing.
  /** paint an entry's colour on the grip, or across the whole row */
  colorStyle: ColorStyle
  /** give a folder a colour from `colorPalette` the moment it is created, so a
   *  sidebar of folders looks different folder-to-folder with nothing assigned
   *  by hand. Notes are deliberately NOT auto-coloured — they take their
   *  folder's colour by inheritance, and colouring each one individually would
   *  make the sidebar louder, not clearer. */
  colorAuto: boolean
  /** whether a note (or subfolder) with no colour of its own shows the nearest
   *  coloured ancestor's. Off, only what you coloured is coloured. */
  colorInherit: boolean
  /** turn a coloured row's opacity down once it's nested inside a folder — the
   *  colour itself is untouched (same hue, same saturation), only how strongly
   *  it's painted. Off by default: a coloured row reads the same whether it's
   *  top-level or nested unless this is deliberately switched on. */
  colorFadeNested: boolean
  /** the hexes offered as quick picks and drawn from by `colorAuto`. Validated
   *  loosely, like `accent` and `toolbarSlots`: junk entries are dropped rather
   *  than failing the file. */
  colorPalette: string[]
  /** A colour for each kind of formatting in a NOTE — headings, bold, links…
   *  (Reuben, 2026-10-03: "heading 1 is a bright yellow so it stands out").
   *  Every kind is always present; '' means "as it is now" (the heading's own
   *  colour, the body text's for the rest). Painted through `--fmt-*` custom
   *  properties by applySettings, never written into the note itself. */
  formatColors: FormatColors
  // --- arranging ---
  /** off: folders sit above notes at each level; on: one shared drag order */
  freeArrange: boolean
  /** off: the Note/Folder nav buttons always show their text label.
   *  on: they're icon-only, centred as a group — same look the sidebar
   *  already falls back to on its own once dragged narrower than ~220px. */
  compactNav: boolean
  /** on: New note / New folder put the new entry at the TOP of its level (under
   *  the Pinned section, which sits above the list anyway); off: at the bottom.
   *  On by default (Reuben, 2026-12-04). */
  newAtTop: boolean
  /** Which side of the window the sidebar sits on (Reuben, 2026-12-15). Its edge line,
   *  resize strip, slide-away and "Show sidebar" button all go with it. Left by default. */
  sidebarSide: SidebarSide
  // --- the note's own chrome ---
  // These three belong to a space rather than the app because how a set of
  // notes READS is a property of that set: a revision space wants its links in
  // front of it and its folder trail visible, a journal wants neither. Settings
  // → Links and → Note extras can push any of them to every space at once.
  /** show the strip of this note's links — what it points at, what points back */
  showLinks: boolean
  // --- while scrolling ---
  // Four bars, one behaviour: ON (the default for all four) keeps the bar on
  // screen no matter how far down the note you are. OFF is something more
  // specific than "let it scroll away" — the bar is hidden entirely from the
  // moment you scroll past the very top, and reappears only once you're back
  // at scrollTop 0, never on a mid-note scroll-up (that pattern, common in
  // mobile browsers, would flicker the bar in and out on ordinary up/down
  // reading anywhere in the middle of a long note). See NotePane.tsx's
  // `scrolledPastTop` (shared by all four) and App.tsx's `focusedScrolledPastTop`
  // (which the tab strip and path bar track, since both render once for
  // whichever pane has the keyboard — see `onScrollTopChange`).
  // Hidden fades the bar in place rather than collapsing its height — the
  // note underneath does NOT reflow to fill the gap. Matches `pinLinks`'
  // original behaviour (its layout space was always reserved, hidden or not)
  // rather than introducing a second, reflowing kind of "hidden" alongside it.
  /** Keep the note's heading row — Bold/Italic/custom buttons, the title,
   *  the word count and dates, the split-view button — on screen while the
   *  note scrolls. Grouped with the other three "while scrolling" settings in
   *  SpaceForm, not "Note extras": the row itself can't be turned off (there
   *  is no `showNoteHeader`), only whether it stays put. */
  pinNoteHeader: boolean
  /** Keep the open-notes tab strip on screen while the focused pane scrolls.
   *  One strip for the whole editor area (TabStrip renders once, above every
   *  pane), so in a split it follows whichever column has the keyboard. */
  pinTabs: boolean
  /** Keep the `Space › Folder › Note` bar (`showPath` below) on screen while
   *  the focused pane scrolls. Same one-bar-for-the-whole-row reasoning as
   *  `pinTabs`. Only meaningful when `showPath` is on — there's nothing to
   *  keep on screen if the bar is off entirely (dimmed in SpaceForm). */
  pinPath: boolean
  /** Keep the links strip on screen while the note scrolls. Before 2026-08-29
   *  this defaulted OFF and meant the strip slid up continuously with the
   *  scroll offset (clamped to LINKS_BLOCK_HEIGHT) — replaced because that
   *  resting position landed squarely on top of the note's own heading row
   *  once scrolled a little way, silently hiding it (CLAUDE.md's "Gotchas":
   *  the heading row was never actually scrolling away, the links strip was
   *  parking on top of it). Now defaults ON, with the rest of this group.
   *  Only meaningful when `linksPosition` is 'top' — a bottom strip is always
   *  fixed, so this is ignored (and dimmed in SpaceForm) once it isn't. */
  pinLinks: boolean
  /** top (under the format bar) or fixed to the bottom of the note */
  linksPosition: LinksPosition
  /** What this space's tab island is called — the collapsible group at the left
   *  of the tab strip holding the notes you keep coming back to. Per space,
   *  because the island is: each space keeps its own set (Reuben, 2026-09-17,
   *  "we'll build one island per space atm").
   *
   *  The NAME is here rather than in workspace.json because it is a label you
   *  chose for this space, like its emoji — the same kind of thing as `pageLook`
   *  beside it. Which notes are in the island is the opposite kind of thing, a
   *  property of each note, and lives in workspace.json with the pins and the
   *  colours (`EntryMeta.island`). Empty string means "never renamed": the
   *  strip then shows ISLAND_NAME_DEFAULT rather than an empty pill, so a space
   *  whose settings.json predates this feature reads correctly. */
  islandName: string
  /** Show the tab island (the bookmark at the start of the tab strip) in this
   *  space at all. ON for every space, including a brand-new one (Reuben,
   *  2026-09-19: "add a setting in spaces to turn the icon off (automatically
   *  one for all spaces when created)"). Off hides the bookmark and gives its
   *  notes back their ordinary tabs; which notes were in it is remembered in
   *  workspace.json, so turning it back on puts them straight back. */
  showIsland: boolean
  /** show the `Space › Folder › Note` bar between the tabs and the format bar */
  showPath: boolean
  /** show when the note was made and last edited, beside its word count */
  showNoteInfo: boolean
  // --- shortcuts ---
  /** The four custom format-bar buttons, in bar order: [farLeft, left, right,
   *  farRight]. Each is an action id from the renderer's catalogue
   *  (`editor/commands.tsx`); '' is an unassigned slot. Validated loosely
   *  for the same reason `accent` is — the catalogue is renderer-side, and an id
   *  this build doesn't know resolves to unassigned rather than being rewritten. */
  toolbarSlots: string[]
  // --- future features: persisted so they land without a second migration,
  //     but nothing reads them yet. '' means unset (there is no catalogue to
  //     hold a 'default' entry, unlike `accent`). ---
  pageLook: string
  /** A whole-NOTE "skin": a font id from `settings/fonts.ts`'s catalogue,
   *  applied to a note's own body, its rendered headings, and its title
   *  (--note-font-sans / --note-font-serif) — uniformly, same family for
   *  both. '' keeps the app's own mixed look (Inter body, Fraunces
   *  headings). Deliberately separate from `uiFont` below: picking a font
   *  for your writing shouldn't also restyle the settings window it's
   *  picked from. Code text is never affected either way — it always
   *  renders in JetBrains Mono. Validated loosely, like `accent`: an id
   *  this build doesn't recognise is stored as typed but resolves to no
   *  override when applied, rather than failing. */
  font: string
  /** The same idea as `font`, for the app's own INTERFACE instead of a note
   *  — sidebar, settings, buttons, onboarding (--font-sans / --font-serif).
   *  Independent of `font`: a space can look one way to write in and
   *  another way in its chrome, or share one look by setting both the
   *  same. '' keeps the app's stock interface look. */
  uiFont: string
  /** A third, independent font id — one of the catalogue's `dyslexia`
   *  entries — that overrides just a note's body text (--note-font-sans),
   *  on top of whatever `font` above is set to. Its own field rather than
   *  folded into `font`'s options: this is reached for as an accessibility
   *  switch, not chosen alongside other looks. '' means off. */
  dyslexiaFont: string
  tint: string
  /** How strongly the page look's pattern draws, 0..100, default 50 — see
   *  shared/looks.ts. Independent of `tint`: this is the pattern's own
   *  strength, not a colour wash. */
  pageLookIntensity: number
  /** When true, the pattern draws in the space's accent colour instead of the
   *  theme's neutral ink wash. Off by default — a page look's rules/dots are
   *  ink-coloured (`--wash`) until you opt in. One field, read from both the
   *  Page look section (where the pattern lives) and the Appearance section
   *  (where the accent is picked) — see SpacePage.tsx and SpaceAppearance in
   *  Spaces.tsx. */
  pageLookAccent: boolean
  /** The pack ticked on this space (Settings → Spaces / Look → Packs, Reuben 2026-12-15), and
   *  what the space's pack settings were just before it was ticked — so unticking puts exactly
   *  that back. null = no pack. Switching from one pack to another keeps the FIRST `before`.
   *  Not part of a look (`SpaceLook` leaves it out), so a saved preset never carries it. */
  pack: SpacePack | null
}

/** What a pack sets (shared/packs.ts): the page look, the fonts, the colours of bold, italic,
 *  links and headings, and the sidebar spacing — never the theme, accent or corners (Reuben's
 *  calls, 2026-12-15). */
export const PACK_KEYS = ['pageLook', 'font', 'dyslexiaFont', 'formatColors', 'density'] as const
export type PackKey = (typeof PACK_KEYS)[number]
/** A pack's settings, or a space's settings from before one — only the keys it names. */
export type PackLook = Partial<Pick<Space, PackKey>>
export interface SpacePack {
  /** a built-in pack's id (shared/packs.ts) or one of `AppSettings.userPacks` */
  id: string
  before: PackLook
}
/** A pack someone saved themselves ("Save as a pack"). */
export interface UserPack {
  /** random, `u-` + letters; never a built-in id */
  id: string
  name: string
  look: PackLook
}
/** How many packs of your own can be saved. */
export const USER_PACK_MAX = 24

/** A space's whole look, with the question of *which folder* removed — every
 *  field of `Space` except its identity. This is what a preset carries
 *  (`shared/presets.ts`), and what pouring one onto a space writes: the folder
 *  and the notes in it are never part of the deal. */
export type SpaceLook = Omit<Space, 'folder' | 'num' | 'pack'>

/** The kinds of formatting a space can colour, in the order Settings lists
 *  them. A storage format (they are keys in settings.json) — add freely, never
 *  rename one. */
export const FORMAT_KINDS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'bold',
  'italic',
  'underline',
  'strike',
  'noteLink',
  'webLink'
] as const
export type FormatKind = (typeof FORMAT_KINDS)[number]
/** `tc` paints the text, `hl` behind it — the same two layers a selection's
 *  colour has. Either, both or neither; '' is unset. Each is a `#rrggbb` (the
 *  same on every theme) or a palette NAME such as `amber` (2026-12-15, for packs):
 *  a name paints through `--tc-NAME` / `--hl-NAME`, which have their own light and
 *  dark shades, so a pack's highlight stays readable in dark — `formatColorCss`. */
export interface FormatColor {
  tc: string
  hl: string
}
export type FormatColors = Record<FormatKind, FormatColor>

export function emptyFormatColors(): FormatColors {
  return Object.fromEntries(FORMAT_KINDS.map((k) => [k, { tc: '', hl: '' }])) as FormatColors
}

/** One stored note colour: a `#rrggbb`, a palette name, or ''. */
function normalizeFormatColor(v: unknown): string {
  const hex = normalizeHex(v)
  if (hex) return hex
  return typeof v === 'string' && (COLOR_NAMES as readonly string[]).includes(v) ? v : ''
}

/** Junk in, every kind out, each colour a `#rrggbb`, a palette name or ''. */
export function normalizeFormatColors(raw: unknown): FormatColors {
  const src = isPlainObject(raw) ? raw : {}
  const out = emptyFormatColors()
  for (const k of FORMAT_KINDS) {
    const v = src[k]
    if (!isPlainObject(v)) continue
    out[k] = { tc: normalizeFormatColor(v.tc), hl: normalizeFormatColor(v.hl) }
  }
  return out
}

/** The CSS for one stored note colour: a hex as itself, a palette name through the theme's own
 *  shade of it (`var(--tc-amber)` / `var(--hl-amber)`), '' as nothing. */
export function formatColorCss(v: string, layer: 'tc' | 'hl'): string | null {
  if (!v) return null
  return v.startsWith('#') ? v : `var(--${layer}-${v})`
}

/** Split a space into "which folder" and "how it looks".
 *
 *  The arrays are copied, not handed over: guarantee 5 above ("never share a
 *  mutable reference") applies to a look held in the preset library exactly as
 *  it does to one held in settings — a saved look that changed under you because
 *  the space it was taken from was edited afterwards would be a bug nothing in
 *  the type system could see. */
export function spaceLook(s: Space): SpaceLook {
  const { folder: _folder, num: _num, pack: _pack, ...look } = s
  return {
    ...look,
    toolbarSlots: [...s.toolbarSlots],
    colorPalette: [...s.colorPalette],
    formatColors: normalizeFormatColors(s.formatColors)
  }
}

/** Coerce arbitrary parsed JSON into a valid SpaceLook — a preset file read off
 *  disk, which is as untrusted as settings.json is. Goes through the same
 *  `normalizeSpace` the settings file does rather than repeating its field list:
 *  a new key on `Space` must not be able to validate in one place and not the
 *  other. The `folder` it derives is discarded, which is the whole point. */
export function normalizeLook(raw: unknown): SpaceLook {
  return spaceLook(normalizeSpace(raw))
}

/** The open tabs and the split, as last seen. Shape only — this file validates
 *  that it IS a layout (strings, a number), never that the paths still exist or
 *  that the panes make sense together. That second job is the renderer's
 *  (`tabs/model.ts`'s `restoreLayout`), because it needs the file tree to answer
 *  it, and main has no business knowing what a pane is. */
export interface SessionLayout {
  /** open notes, in tab-strip order */
  tabs: string[]
  /** the note each pane showed, left to right */
  panes: string[]
  /** index into `panes` */
  focus: number
  /** how wide each pane was dragged, as fractions of the row — one per pane,
   *  left to right. Optional: absent means the columns were even, which is what
   *  every session before this feature existed was, so an old settings.json
   *  needs no migration. Shape only here, as above — that the fractions describe
   *  the panes that actually came back is `restoreLayout`'s call. */
  sizes?: number[]
  /** splits the user had stepped out of, each still one joined tab — the
   *  columns, which one was focused, and their widths. Shape only here too;
   *  `restoreLayout` decides which still hold. Absent means none. */
  parked?: { panes: string[]; focus: number; sizes?: number[] }[]
}

export const EMPTY_SESSION: SessionLayout = { tabs: [], panes: [], focus: 0 }

export interface AppSettings {
  /** 1..SPACE_CAP, folders unique. **Never empty**: a vault with no top-level
   *  folders still has one space, unbound (`folder: ''`), standing for the whole
   *  vault. That invariant is what makes every appearance setting writable —
   *  `withSpacePatch` matches on `folder`, so with no space there is nothing to
   *  patch and the theme controls silently do nothing. */
  spaces: Space[]
  /** The ARCHIVE — one more top-level folder (`archive.folder`, "Archive" unless
   *  the vault already had one spelt differently), with a look of its own like
   *  any space. Kept OUT of `spaces` on purpose (Reuben, 2026-10-08: "make sure
   *  it's separate from main space customisation"): it is not on the switcher,
   *  not counted against SPACE_CAP, not written by Look → Every space, not
   *  mirrored into the preset library, and it cannot be renamed or deleted from
   *  Settings. It has its own page, Settings → Archive. Being IN the archive is
   *  `activeSpaceFolder === archive.folder`, so everything that already follows
   *  the active space — the look, the sidebar's scope, where a new note lands,
   *  the tabs kept per space — follows it there too. See `activeSpace`. */
  archive: Space
  /** How the top of the archive is ordered — the picker beside "Archive · N
   *  items". Saved, so a restart keeps what you picked (Reuben, 2026-10-26:
   *  "it should be like other spaces"). */
  archiveSort: ArchiveSortId
  /** Month headings in the archive's list ("October 2026" above what went in
   *  that month) — a way of LOOKING at it, nothing moves on disk. Off unless the
   *  user turns it on, and only drawn while the archive is sorted by date
   *  (Reuben, 2026-10-31: "the user should decide the grouping themselves"). */
  archiveByMonth: boolean
  /** The looks of spaces archived WHOLE ("Archive this space"), keyed by where
   *  the folder sits in the archive, so Put back can make each a space again,
   *  look and all (Reuben, 2026-10-26). Losable like every sidecar: without its
   *  record a put-back space just comes back with the default look. */
  archivedSpaces: ArchivedSpace[]
  /** the `folder` of the active space — or of the archive, while you're in it */
  activeSpaceFolder: string
  // --- global: one app launch, one locale. Deliberately NOT per-space. ---
  /** what to show when a vault opens */
  startup: StartupId
  /** what was open when the app last closed — the tab strip and how it was
   *  split. Drives "Reopen your tabs".
   *  Global on purpose: it's written on EVERY note open, so nesting it would
   *  make each one rewrite the whole spaces array — and switching space
   *  shouldn't change which notes you're looking at. Replaced the single
   *  `lastNotePath`, which an old settings.json is migrated from below. */
  session: SessionLayout
  /** used for edit times and for the archive and bin */
  dateFormat: DateFormatId
  numberFormat: NumberFormatId
  /** an IANA zone name, or "system" to follow the OS */
  timezone: string
  /** how often an earlier version of a note is kept (Settings → Data → Earlier
   *  versions; shared/noteVersions.ts). Whole-vault: keeping notes safe is not a
   *  look, so not per space. */
  versionEvery: VersionEveryId
  /** play the wordmark clip (StartupSplash.tsx) while a vault opens. Global,
   *  like the rest of this block: it's about the app's own opening moment,
   *  not about any one space. */
  playStartupAnimation: boolean
  /** the app's own interface motion — the settings window's genie open/close,
   *  hover/press transitions, dropdown fades. Off resolves all of it instantly.
   *  Global rather than per-space: this is about how the user wants to
   *  interact with the chrome, not about how any set of notes looks. Separate
   *  from `playStartupAnimation`, which is one specific clip; this is every
   *  transition everywhere. */
  animationsEnabled: boolean
  /** ask before removing a photo or video from a note (the confirmation the
   *  "Delete media?" dialog raises). Global rather than per-space for the same
   *  reason `animationsEnabled` is: it is about how this person wants to be
   *  interrupted, not about how any set of notes looks. Turning it off is what
   *  the dialog's own "Never ask again" does — Settings -> General turns it
   *  back on, so that button is never a one-way door. */
  confirmMediaDelete: boolean
  /** When a web address is pasted into a note, ask that website for its page
   *  title (and a video's picture) and write the title in. Off, a pasted address
   *  stays as it is. Global rather than per-space for the same reason
   *  `confirmMediaDelete` is: it is about what this person lets the app do on the
   *  network, not about how any set of notes looks. On by default (Reuben,
   *  2026-10-05) — pasting is the ask. See main/linkPreview.ts. */
  lookUpLinks: boolean
  /** How far a voice note's two skip buttons jump, each set on its own by
   *  right-clicking it — 5, 10, 15 or 30 seconds, or a minute (Reuben,
   *  2026-10-14; shared/voiceNote.ts). Global for the same reason
   *  `confirmMediaDelete` is: it is how this person likes to listen, not how any
   *  set of notes looks. */
  voiceSkip: VoiceSkip
  /** "Markdown pro": put a button in the corner of every note that switches
   *  between the formatted view and the raw Markdown. ONE switch for the whole
   *  app, in Settings → Extra features (Reuben, 2026-11-07: "one switch for the
   *  whole app in extra features") — it was per space, like the rest of a
   *  space's note extras, until then; a file written before keeps it on if ANY
   *  space had it on (normalizeSettings). Off by default, because the button is
   *  permanent furniture for people who never want to see a `**`. Which notes are currently RAW is not here:
   *  that is a property of each note, and lives in workspace.json. */
  markdownPro: boolean
  /** How the syntax marks read once Markdown pro has revealed them.
   *
   *  'faded' greys them so your eye runs past `<mark class="hl-rose">` to the
   *  words; 'code' gives them a tinted monospace ground so they stand out as
   *  markup. Reuben's call, 2026-08-29 — "make it blend in or stand out
   *  depending on what you want". Faded is the default because the common
   *  reason to be in raw view is to READ the note with its marks showing, not
   *  to audit the markup.
   *
   *  Only ever visible inside raw view; in the formatted view the marks are
   *  hidden, so this setting has nothing to colour. */
  rawMarkStyle: RawMarkStyleId
  /** Which palette colour the marks take when `rawMarkStyle` is 'colour', as the
   *  same `hl-NAME` / `tc-NAME` token a coloured phrase in a note uses — so the
   *  choice is made from the very same eight swatches, in the same two layers.
   *  Reuben, 2026-08-29: the first attempt used a neutral tint and "can't see it
   *  well, even in light mode". Ignored entirely while the style is 'faded'. */
  rawMarkTint: ColorToken
  /** Full-colour or accent-coloured space emoji. Global, against the settings
   *  rule (CLAUDE.md: every look setting belongs to a space) — Reuben's call,
   *  2026-09-28: the switcher shows every space's emoji side by side, and the
   *  point is one colour across the whole app, not a mix. See
   *  docs/product-rulings.md. */
  emojiStyle: EmojiStyle
  // --- your collection: what a space's pickers are allowed to offer ---------
  /** Page look ids added from Settings -> Your collection -> Explore. The
   *  looks that ship in the collection (shared/looks.ts's 'bundled') are NOT
   *  listed here — they are in it by definition — so this array holds exactly
   *  what was added and nothing has to be seeded on first run.
   *
   *  Collected per VAULT, not per install, unlike downloaded fonts. Fonts are
   *  files on this machine and a font you don't have you cannot use; a page
   *  look is CSS that every build already has, so the list is a preference
   *  about what to be offered, and preferences live in settings.json beside
   *  the spaces that consume them. It also means the collection travels with
   *  the vault the way the spaces themselves do. */
  pageLookLibrary: string[]
  /** Saved tints, each a `#rrggbb@nn` token (shared/looks.ts). Same rules as
   *  `pageLookLibrary`: ours aren't stored, only the ones made with the
   *  wheel. */
  tintLibrary: string[]
  // --- the colour picker's memory: app-wide, never per space -----------------
  /** The last colours picked in ANY colour picker, newest first, at most
   *  RECENT_COLORS_MAX. Reuben, 2026-10-03: the recent and starred colours
   *  are "across the app and not space specific" — so they sit here with the
   *  other vault-wide lists rather than on a Space. */
  recentColors: string[]
  /** Colours starred in a picker ("your palette" under the hex field), oldest
   *  first, at most SAVED_COLORS_MAX. Not the same list as a space's
   *  `colorPalette`, which is what the sidebar's row colours offer. */
  savedColors: string[]
  /** Packs you saved yourself (Settings → Packs → Save as a pack), beside the five built in.
   *  Kept with the notes folder's settings, like the page looks you collected. */
  userPacks: UserPack[]
}

/** How many recent colours every picker shows. */
export const RECENT_COLORS_MAX = 3
/** How many colours can be starred. */
export const SAVED_COLORS_MAX = 5

export const DEFAULT_SPACE: Space = {
  folder: '',
  // the first space's number; a space added after it gets the lowest one
  // free from `numberSpaces`, which always lets the earlier holder keep it
  num: 1,
  emoji: '',
  // 'system' rather than a fixed ramp: a brand-new space — the first one most
  // of all — shouldn't hand someone on a dark OS a white flash, or the other
  // way round. Still just this space's own setting; SpaceForm's theme cards
  // let it be pinned to a fixed theme like any other.
  theme: 'system',
  textTone: 'grey',
  buttonDefinition: false,
  density: 'cozy',
  corners: 'rounded',
  editorWidth: 'normal',
  accent: 'default',
  accentMode: 'text',
  accentUiText: false,
  colorStyle: 'tag',
  // Off by default: a fresh vault filling itself with colour nobody asked for
  // is the app making a decision that is the user's. The palette IS pre-filled,
  // so switching it on is one click and not "now go and build a palette".
  colorAuto: false,
  colorInherit: true,
  colorFadeNested: false,
  colorPalette: [...DEFAULT_PALETTE],
  formatColors: emptyFormatColors(),
  // On by default: a hand-arranged sidebar where notes and folders share one
  // order is the shape most people expect, and the onboarding welcome notes
  // rely on it (the demo folder is meant to sit above "Start here", which
  // folders-on-top can't express). Off is still one toggle away, and the order
  // is stored the same way either way, so flipping it never scrambles anything.
  // Existing vaults keep whatever their settings.json already records.
  freeArrange: true,
  compactNav: false,
  newAtTop: true,
  sidebarSide: 'left',
  showLinks: true,
  // All four "while scrolling" settings default ON — nothing about how the
  // app looks changes for anyone until they opt a bar into hiding.
  pinNoteHeader: true,
  pinTabs: true,
  pinPath: true,
  pinLinks: true,
  linksPosition: 'top',
  // On by default: knowing where the note you're reading actually lives is the
  // kind of thing you want in every space, and a new space starting without it
  // read as the feature being missing rather than switched off.
  islandName: '',
  showIsland: true,
  showPath: true,
  showNoteInfo: false,
  toolbarSlots: ['', '', '', ''],
  pageLook: '',
  font: '',
  uiFont: '',
  dyslexiaFont: '',
  tint: '',
  pageLookIntensity: PAGE_LOOK_INTENSITY_DEFAULT,
  pageLookAccent: false,
  pack: null
}

/** The archive's folder name when the vault doesn't already have one. */
export const ARCHIVE_FOLDER = 'Archive'

/** The archive's sorts, in the order its picker lists them (organise/model.ts
 *  holds their labels). */
export const ARCHIVE_SORT_IDS = ['recent', 'oldest', 'az', 'za', 'custom'] as const
export type ArchiveSortId = (typeof ARCHIVE_SORT_IDS)[number]

/** A space that went into the archive whole: where its folder is now, and the
 *  look it had (AppSettings.archivedSpaces). */
export interface ArchivedSpace {
  path: string
  space: Space
}

/** More than anyone archives whole spaces; a bound on a hand-edited file. */
const ARCHIVED_SPACES_MAX = 100

/** Is this top-level folder name the archive's? Any capitalisation — a vault
 *  made elsewhere may already hold an "archive" or an "ARCHIVE", and that is
 *  the user's archive, not a second space beside it. */
export function isArchiveName(name: string): boolean {
  return name.toLowerCase() === ARCHIVE_FOLDER.toLowerCase()
}

export const DEFAULT_SETTINGS: AppSettings = {
  spaces: [DEFAULT_SPACE],
  archive: freshArchive(ARCHIVE_FOLDER),
  archiveSort: 'recent',
  archiveByMonth: false,
  archivedSpaces: [],
  activeSpaceFolder: '',
  // Reopening what you had open is the default, as in every comparable editor:
  // with tabs, "start empty" throws away a whole arrangement rather than one
  // note. Still a preference — Settings → General turns it off.
  startup: 'last',
  session: EMPTY_SESSION,
  dateFormat: 'relative',
  numberFormat: 'default',
  timezone: 'system',
  versionEvery: DEFAULT_VERSION_EVERY,
  playStartupAnimation: true,
  animationsEnabled: true,
  confirmMediaDelete: true,
  lookUpLinks: true,
  voiceSkip: { ...VOICE_SKIP_DEFAULT },
  markdownPro: false,
  rawMarkStyle: 'faded',
  // Violet reads as markup rather than as prose, and its light and dark values
  // are far enough from the body ink to be unmistakable on either theme.
  rawMarkTint: 'tc-violet',
  emojiStyle: 'colour',
  pageLookLibrary: [],
  tintLibrary: [],
  recentColors: [],
  savedColors: [],
  userPacks: []
}

/** A brand-new space, defaults throughout. Every array on DEFAULT_SPACE is
 *  copied here rather than at each call site — guarantee 5 (never share a
 *  mutable reference with the defaults) was previously re-stated at three
 *  places, and a fourth array added to `Space` would have had to remember all
 *  three. */
export function freshSpace(folder: string): Space {
  return {
    ...DEFAULT_SPACE,
    toolbarSlots: [...DEFAULT_SPACE.toolbarSlots],
    colorPalette: [...DEFAULT_SPACE.colorPalette],
    formatColors: emptyFormatColors(),
    folder
  }
}

/** A brand-new archive look. `num` 0: the archive is never on the switcher, so
 *  it never shows a number, and `numberSpaces` never sees it. */
export function freshArchive(folder: string): Space {
  return { ...freshSpace(folder), num: 0 }
}

const THEMES: readonly ThemeId[] = ['system', 'dark', 'light', 'black', 'slate']
const TEXT_TONES: readonly TextToneId[] = ['grey', 'white']
const DENSITIES: readonly DensityId[] = ['large', 'cozy', 'compact', 'ultra']
const CORNER_STYLES: readonly CornerStyleId[] = ['sharp', 'rounded', 'round']
const EDITOR_WIDTHS: readonly EditorWidthId[] = ['normal', 'wide', 'full']
const MODES: readonly AccentMode[] = ['text', 'tint']
const COLOR_STYLES: readonly ColorStyle[] = ['tag', 'row', 'solid']
const LINKS_POSITIONS: readonly LinksPosition[] = ['top', 'bottom']
const STARTUPS: readonly StartupId[] = ['empty', 'last']
const DATE_FORMATS: readonly DateFormatId[] = ['full', 'short', 'mdy', 'dmy', 'ymd', 'relative']
const NUMBER_FORMATS: readonly NumberFormatId[] = ['default', 'comma', 'dot']
const EMOJI_STYLES: readonly EmojiStyle[] = ['colour', 'accent']

const NAME_MAX = 40
/** A ZWJ family emoji is 11 UTF-16 units, so this passes everything real while
 *  stopping a hand-edited 4000-character string blowing out the tab strip. */
const EMOJI_MAX = 16

function isPlainObject(v: unknown): v is Record<string, unknown> {
  // typeof [] === 'object', so the array check is load-bearing: without it a
  // bare [] inside `spaces` would pass as a space.
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function shortString(v: unknown): string {
  return typeof v === 'string' ? v.slice(0, NAME_MAX) : ''
}

/** The longest single path segment every target filesystem accepts (APFS, NTFS
 *  and ext4 all cap a name at 255 bytes). A longer string cannot be the name of
 *  a folder that exists, so it cannot be a space's identity either. */
const SEGMENT_MAX_BYTES = 255

/** A folder name is one path segment: no separators, no traversal. Anything
 *  else is treated as unbound ('') and `reconcileSpaces` will rebind or drop it
 *  — main validates the real path again at the fs boundary regardless.
 *
 *  **`folder` is NEVER truncated.** It is the space's *identity* — the real
 *  folder name on disk — not a label, so shortening it doesn't shorten what the
 *  user reads, it points the space at a folder that does not exist: the sidebar
 *  scopes to nothing and deleting the space fails with "doesn't exist". A
 *  `NAME_MAX` (40) slice here did exactly that to every space whose name ran
 *  long, confirmed 2026-08-05 against a real vault where
 *  "Tracker test Meiosis, DNA and Protein synthesis" was recorded as
 *  "Tracker test Meiosis, DNA and Protein sy". Long names are a *display*
 *  problem, and `.space-tab` already solves it (max-width + ellipsis).
 *  Something too long for the filesystem goes unbound like every other invalid
 *  value here, rather than being reshaped into a plausible-looking lie. */
function normalizeFolder(v: unknown): string {
  if (typeof v !== 'string') return ''
  const f = v.trim()
  if (!f || f === '.' || f === '..' || f.includes('/') || f.includes('\\')) return ''
  return new TextEncoder().encode(f).length > SEGMENT_MAX_BYTES ? '' : f
}

/**
 * What the TOP LEVEL of an older settings.json said about the note's chrome.
 *
 * `showPath` and `pinLinks` shipped as app-wide settings and then moved onto a
 * space, because how a set of notes reads is a property of that set — a revision
 * space wants its links in front of it, a journal doesn't. An existing file has
 * them at the top level; they are handed down here so nobody's choice is
 * silently reset to the default by an update.
 */
interface LegacyChrome {
  showLinks?: unknown
  pinLinks?: unknown
  showPath?: unknown
}

/** Coerce arbitrary parsed JSON into a valid Space, field by field — one bad
 *  field must never discard the good ones beside it. */
function normalizeSpace(raw: unknown, legacy: LegacyChrome = {}): Space {
  const s = isPlainObject(raw) ? raw : {}
  /** A boolean that may have come from the old app-wide setting. `legacy` holds
   *  what the top level of settings.json said before these moved onto a space;
   *  a space that has its own answer always wins. */
  const chrome = (own: unknown, was: unknown, fallback: boolean): boolean =>
    typeof own === 'boolean' ? own : typeof was === 'boolean' ? was : fallback
  return {
    folder: normalizeFolder(s.folder),
    num: typeof s.num === 'number' && Number.isInteger(s.num) && s.num > 0 && s.num <= 99 ? s.num : 0,
    emoji: typeof s.emoji === 'string' ? s.emoji.slice(0, EMOJI_MAX) : DEFAULT_SPACE.emoji,
    theme: THEMES.includes(s.theme as ThemeId) ? (s.theme as ThemeId) : DEFAULT_SPACE.theme,
    textTone: TEXT_TONES.includes(s.textTone as TextToneId)
      ? (s.textTone as TextToneId)
      : DEFAULT_SPACE.textTone,
    buttonDefinition:
      typeof s.buttonDefinition === 'boolean' ? s.buttonDefinition : DEFAULT_SPACE.buttonDefinition,
    density: DENSITIES.includes(s.density as DensityId) ? (s.density as DensityId) : DEFAULT_SPACE.density,
    corners: CORNER_STYLES.includes(s.corners as CornerStyleId)
      ? (s.corners as CornerStyleId)
      : DEFAULT_SPACE.corners,
    editorWidth: EDITOR_WIDTHS.includes(s.editorWidth as EditorWidthId)
      ? (s.editorWidth as EditorWidthId)
      : DEFAULT_SPACE.editorWidth,
    accent: typeof s.accent === 'string' && s.accent ? s.accent : DEFAULT_SPACE.accent,
    accentMode: MODES.includes(s.accentMode as AccentMode)
      ? (s.accentMode as AccentMode)
      : DEFAULT_SPACE.accentMode,
    // FALSE for a settings.json written before this existed — an upgrade
    // quiets the app rather than preserving the every-word-is-accent behaviour
    // for everyone who had already picked one. Deliberate, and the only field
    // here whose default changes what an existing vault looks like.
    accentUiText: typeof s.accentUiText === 'boolean' ? s.accentUiText : DEFAULT_SPACE.accentUiText,
    colorStyle: COLOR_STYLES.includes(s.colorStyle as ColorStyle)
      ? (s.colorStyle as ColorStyle)
      : DEFAULT_SPACE.colorStyle,
    colorAuto: typeof s.colorAuto === 'boolean' ? s.colorAuto : DEFAULT_SPACE.colorAuto,
    colorInherit: typeof s.colorInherit === 'boolean' ? s.colorInherit : DEFAULT_SPACE.colorInherit,
    colorFadeNested:
      typeof s.colorFadeNested === 'boolean' ? s.colorFadeNested : DEFAULT_SPACE.colorFadeNested,
    // An EMPTY palette is a real answer ("I cleared it"), so it is kept as-is
    // rather than refilled from the default — refilling would make the clear
    // button appear not to work. Only a MISSING key falls back, which is what
    // carries the starter hues to a settings.json written before this feature.
    colorPalette: Array.isArray(s.colorPalette)
      ? normalizePalette(s.colorPalette)
      : [...DEFAULT_SPACE.colorPalette],
    formatColors: normalizeFormatColors(s.formatColors),
    freeArrange: typeof s.freeArrange === 'boolean' ? s.freeArrange : DEFAULT_SPACE.freeArrange,
    compactNav: typeof s.compactNav === 'boolean' ? s.compactNav : DEFAULT_SPACE.compactNav,
    newAtTop: typeof s.newAtTop === 'boolean' ? s.newAtTop : DEFAULT_SPACE.newAtTop,
    sidebarSide: s.sidebarSide === 'right' ? 'right' : 'left',
    showLinks: chrome(s.showLinks, legacy.showLinks, DEFAULT_SPACE.showLinks),
    pinNoteHeader: typeof s.pinNoteHeader === 'boolean' ? s.pinNoteHeader : DEFAULT_SPACE.pinNoteHeader,
    pinTabs: typeof s.pinTabs === 'boolean' ? s.pinTabs : DEFAULT_SPACE.pinTabs,
    pinPath: typeof s.pinPath === 'boolean' ? s.pinPath : DEFAULT_SPACE.pinPath,
    pinLinks: chrome(s.pinLinks, legacy.pinLinks, DEFAULT_SPACE.pinLinks),
    linksPosition: LINKS_POSITIONS.includes(s.linksPosition as LinksPosition)
      ? (s.linksPosition as LinksPosition)
      : DEFAULT_SPACE.linksPosition,
    islandName: shortString(s.islandName),
    showIsland: typeof s.showIsland === 'boolean' ? s.showIsland : DEFAULT_SPACE.showIsland,
    showPath: chrome(s.showPath, legacy.showPath, DEFAULT_SPACE.showPath),
    showNoteInfo:
      typeof s.showNoteInfo === 'boolean' ? s.showNoteInfo : DEFAULT_SPACE.showNoteInfo,
    toolbarSlots: normalizeSlots(s.toolbarSlots),
    // through migratePageLook: presets reach here too, via normalizeLook
    pageLook: migratePageLook(shortString(s.pageLook)),
    font: shortString(s.font),
    uiFont: shortString(s.uiFont),
    dyslexiaFont: shortString(s.dyslexiaFont),
    tint: shortString(s.tint),
    pageLookIntensity: normalizePageLookIntensity(s.pageLookIntensity),
    pageLookAccent: typeof s.pageLookAccent === 'boolean' ? s.pageLookAccent : DEFAULT_SPACE.pageLookAccent,
    pack: normalizeSpacePack(s.pack)
  }
}

/** Only the pack keys that are there, each checked the way `normalizeSpace` checks it. */
export function normalizePackLook(raw: unknown): PackLook {
  const s = isPlainObject(raw) ? raw : {}
  const out: PackLook = {}
  if ('pageLook' in s) out.pageLook = migratePageLook(shortString(s.pageLook))
  if ('font' in s) out.font = shortString(s.font)
  if ('dyslexiaFont' in s) out.dyslexiaFont = shortString(s.dyslexiaFont)
  if ('formatColors' in s) out.formatColors = normalizeFormatColors(s.formatColors)
  if (DENSITIES.includes(s.density as DensityId)) out.density = s.density as DensityId
  return out
}

const PACK_ID = /^[a-z0-9-]{1,40}$/

function normalizeSpacePack(raw: unknown): SpacePack | null {
  if (!isPlainObject(raw) || typeof raw.id !== 'string' || !PACK_ID.test(raw.id)) return null
  return { id: raw.id, before: normalizePackLook(raw.before) }
}

function normalizeUserPacks(raw: unknown): UserPack[] {
  if (!Array.isArray(raw)) return []
  const out: UserPack[] = []
  for (const p of raw) {
    if (!isPlainObject(p) || typeof p.id !== 'string' || !PACK_ID.test(p.id) || !p.id.startsWith('u-')) continue
    if (out.some((q) => q.id === p.id)) continue
    const name = typeof p.name === 'string' ? p.name.trim().slice(0, 40) : ''
    if (!name) continue
    out.push({ id: p.id, name, look: normalizePackLook(p.look) })
    if (out.length >= USER_PACK_MAX) break
  }
  return out
}

/** Give every space a number of its own: one it already has is kept, and a
 *  missing or repeated one gets the lowest number free, in list order. So a
 *  settings.json from before numbers existed numbers its spaces by position —
 *  exactly what they showed before — and from then on they stay put. Returns
 *  the SAME array when nothing changed, so `reconcileSpaces`' "did anything
 *  change" check still holds. */
export function numberSpaces(spaces: Space[]): Space[] {
  const taken = new Set<number>()
  const keep = spaces.map((sp) => {
    if (sp.num > 0 && !taken.has(sp.num)) {
      taken.add(sp.num)
      return true
    }
    return false
  })
  if (keep.every(Boolean)) return spaces
  let free = 1
  return spaces.map((sp, i) => {
    if (keep[i]) return sp
    while (taken.has(free)) free++
    taken.add(free)
    return { ...sp, num: free }
  })
}

/** Drop spaces that name the same folder twice; the first wins. Unbound spaces
 *  ('') are kept — `reconcileSpaces` binds them to real folders. */
function dedupeFolders(spaces: Space[]): Space[] {
  const seen = new Set<string>()
  return spaces.filter((sp) => {
    if (!sp.folder) return true
    if (seen.has(sp.folder)) return false
    seen.add(sp.folder)
    return true
  })
}

/**
 * Coerce arbitrary parsed JSON into a valid AppSettings. Never throws.
 *
 * Guarantees, all of them relied on elsewhere:
 *  1. `1 <= spaces.length <= SPACE_CAP`. Never empty — see AppSettings.
 *  2. No two spaces name the same folder.
 *  3. Every space is fully populated; `toolbarSlots.length === TOOLBAR_SLOTS`.
 *  4. Idempotent: normalizeSettings(normalizeSettings(x)) deep-equals normalizeSettings(x).
 *  5. Never shares a mutable reference with DEFAULT_SETTINGS.
 *
 * It does NOT check folders against the disk — that's `reconcileSpaces`, which
 * needs the tree and so runs in the renderer once the vault is loaded.
 */
/** Markdown pro and how its marks look — app-wide since 2026-11-07. MIGRATION: a file
 *  written before has them per space (and a pre-Spaces file at the top level, which
 *  `src` then is). On if ANY space had it on — nobody who used it loses it — and the
 *  marks' look from the first space that had it on. Once written app-wide, that wins. */
function normalizeMarkdownPro(
  s: Record<string, unknown>,
  src: unknown[]
): Pick<AppSettings, 'markdownPro' | 'rawMarkStyle' | 'rawMarkTint'> {
  const spaces = src.filter(isPlainObject)
  const using = spaces.find((x) => x.markdownPro === true)
  const from = typeof s.markdownPro === 'boolean' ? s : (using ?? {})
  const style = from.rawMarkStyle ?? s.rawMarkStyle
  const tint = from.rawMarkTint ?? s.rawMarkTint
  return {
    markdownPro: typeof s.markdownPro === 'boolean' ? s.markdownPro : !!using,
    rawMarkStyle: RAW_MARK_STYLES.includes(style as RawMarkStyleId)
      ? (style as RawMarkStyleId)
      : DEFAULT_SETTINGS.rawMarkStyle,
    rawMarkTint: isColorToken(tint) ? tint : DEFAULT_SETTINGS.rawMarkTint
  }
}

export function normalizeSettings(raw: unknown): AppSettings {
  const s = isPlainObject(raw) ? raw : {}
  const list = Array.isArray(s.spaces) ? s.spaces.filter(isPlainObject) : []
  // MIGRATION. A flat pre-Spaces file is itself a valid raw space, because the
  // per-space keys have the same names at the top level — so the old shape and
  // the new one go through one code path and cannot drift apart. It lands
  // unbound (folder ''), and reconcileSpaces then binds it to the vault's first
  // top-level folder, which is what carries an existing user's theme and
  // density forward instead of resetting them.
  // Not capped yet: the archive comes out of this list first (below), so a
  // vault at the cap that also had an "Archive" space keeps that space's look.
  const src: unknown[] = list.length ? list : [s]
  // MIGRATION. `showPath` / `pinLinks` were app-wide before 2026-08-02 and now
  // belong to a space. Handed to every space as a fall-back, so a file written
  // by the older build carries the user's choice into each of them instead of
  // resetting to the default. Idempotent: once a space has its own value that
  // value wins, and the top-level keys are not written back out.
  const legacy: LegacyChrome = { showLinks: s.showLinks, pinLinks: s.pinLinks, showPath: s.showPath }
  const all = dedupeFolders(src.map((raw) => normalizeSpace(raw, legacy)))
  // THE ARCHIVE is not a space in the list (see AppSettings.archive). Which
  // folder it is: the one this file already recorded, else a space that is
  // spelt "Archive" in any case — a vault that had an Archive folder before the
  // archive became one keeps that folder's look for it (MIGRATION, 2026-10-08).
  // Exactly ONE folder is taken out of the list: on a case-sensitive disk an
  // "archive" beside an "Archive" stays an ordinary space rather than vanishing.
  const rawArchive = isPlainObject(s.archive) ? s.archive : null
  const recorded = rawArchive ? normalizeFolder(rawArchive.folder) : ''
  const archiveFolder =
    recorded && isArchiveName(recorded)
      ? recorded
      : (all.find((x) => x.folder && isArchiveName(x.folder))?.folder ?? ARCHIVE_FOLDER)
  const was = all.find((x) => x.folder === archiveFolder)
  const rest = all.filter((x) => x.folder !== archiveFolder).slice(0, SPACE_CAP)
  const archive: Space = rawArchive
    ? { ...normalizeSpace(rawArchive), folder: archiveFolder, num: 0 }
    : was
      ? { ...was, num: 0 }
      : freshArchive(archiveFolder)
  // Never empty (guarantee 1). If the archive was the only space, the
  // whole-vault space that stands in carries the same look rather than the
  // defaults — taking a folder out of the list must not reset anyone's theme.
  const spaces = numberSpaces(rest.length ? rest : [{ ...(was ?? freshSpace('')), folder: '', num: 1 }])
  const wanted = normalizeFolder(s.activeSpaceFolder)
  return {
    spaces,
    archive,
    archiveSort: ARCHIVE_SORT_IDS.includes(s.archiveSort as ArchiveSortId)
      ? (s.archiveSort as ArchiveSortId)
      : DEFAULT_SETTINGS.archiveSort,
    archiveByMonth: s.archiveByMonth === true,
    archivedSpaces: normalizeArchivedSpaces(s.archivedSpaces),
    activeSpaceFolder:
      spaces.some((x) => x.folder === wanted) || (!!wanted && wanted === archive.folder)
        ? wanted
        : (spaces[0]?.folder ?? ''),
    startup: STARTUPS.includes(s.startup as StartupId) ? (s.startup as StartupId) : DEFAULT_SETTINGS.startup,
    // MIGRATION, same rule as the spaces one above: a pre-tabs file's single
    // `lastNotePath` IS a one-tab session, so it goes through the same
    // normaliser rather than a separate pass. Idempotent — once `session` is
    // written, `lastNotePath` is never read again.
    session: normalizeSession(s.session ?? lastNoteAsSession(s.lastNotePath)),
    dateFormat: DATE_FORMATS.includes(s.dateFormat as DateFormatId)
      ? (s.dateFormat as DateFormatId)
      : DEFAULT_SETTINGS.dateFormat,
    numberFormat: NUMBER_FORMATS.includes(s.numberFormat as NumberFormatId)
      ? (s.numberFormat as NumberFormatId)
      : DEFAULT_SETTINGS.numberFormat,
    // any IANA string is legal; the picker only ever offers real ones
    timezone: typeof s.timezone === 'string' && s.timezone ? s.timezone : DEFAULT_SETTINGS.timezone,
    versionEvery: isVersionEvery(s.versionEvery) ? s.versionEvery : DEFAULT_SETTINGS.versionEvery,
    playStartupAnimation:
      typeof s.playStartupAnimation === 'boolean' ? s.playStartupAnimation : DEFAULT_SETTINGS.playStartupAnimation,
    animationsEnabled:
      typeof s.animationsEnabled === 'boolean' ? s.animationsEnabled : DEFAULT_SETTINGS.animationsEnabled,
    confirmMediaDelete:
      typeof s.confirmMediaDelete === 'boolean' ? s.confirmMediaDelete : DEFAULT_SETTINGS.confirmMediaDelete,
    lookUpLinks: typeof s.lookUpLinks === 'boolean' ? s.lookUpLinks : DEFAULT_SETTINGS.lookUpLinks,
    voiceSkip: normalizeVoiceSkip(s.voiceSkip),
    ...normalizeMarkdownPro(s, src),
    emojiStyle: EMOJI_STYLES.includes(s.emojiStyle as EmojiStyle)
      ? (s.emojiStyle as EmojiStyle)
      : DEFAULT_SETTINGS.emojiStyle,
    pageLookLibrary: normalizePageLookLibrary(s.pageLookLibrary),
    tintLibrary: normalizeTintLibrary(s.tintLibrary),
    recentColors: normalizePalette(s.recentColors, RECENT_COLORS_MAX),
    savedColors: normalizePalette(s.savedColors, SAVED_COLORS_MAX),
    userPacks: normalizeUserPacks(s.userPacks)
  }
}

/** Keys this version reads — today's, and the old ones its migrations still read (a flat
 *  pre-Spaces file, app-wide `showLinks`/`pinLinks`/`showPath`, `lastNotePath`, a per-space
 *  Markdown pro). Anything else in the file was written by a NEWER copy of the app. */
const OLD_TOP_KEYS = ['showLinks', 'pinLinks', 'showPath', 'lastNotePath']
const OLD_SPACE_KEYS = ['markdownPro', 'rawMarkStyle', 'rawMarkTint']
let knownKeys: { top: Set<string>; space: Set<string> } | null = null
function known(): { top: Set<string>; space: Set<string> } {
  if (!knownKeys) {
    const space = new Set([...Object.keys(normalizeSpace({})), ...OLD_SPACE_KEYS])
    knownKeys = { top: new Set([...Object.keys(normalizeSettings({})), ...OLD_TOP_KEYS, ...space]), space }
  }
  return knownKeys
}
function unknownOf(raw: unknown, knownSet: Set<string>): Record<string, unknown> {
  if (!isPlainObject(raw)) return {}
  return Object.fromEntries(Object.entries(raw).filter(([k]) => !knownSet.has(k)))
}

/**
 * What settings.json is written as: `next`, plus whatever the file already held that this
 * version doesn't know — at the top, on each space (matched by its folder) and on the archive.
 *
 * With one notes folder on two computers, the one not yet updated rewrote the whole file on
 * any change (even a space switch) and dropped the settings the newer version had added —
 * "New notes and folders go at the top" turned off on one came back on (bug scan 2026-12-07,
 * item 6). Known keys always come from `next`; only unknown ones are carried.
 */
export function withUnknownKeys(next: AppSettings, raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) return next as unknown as Record<string, unknown>
  const k = known()
  const rawSpaces = Array.isArray(raw.spaces) ? raw.spaces.filter(isPlainObject) : []
  const spaceExtras = (folder: string): Record<string, unknown> =>
    unknownOf(rawSpaces.find((r) => normalizeFolder(r.folder) === folder), k.space)
  return {
    ...unknownOf(raw, k.top),
    ...next,
    spaces: next.spaces.map((sp) => ({ ...spaceExtras(sp.folder), ...sp })),
    archive: { ...unknownOf(raw.archive, k.space), ...next.archive }
  }
}

/** Shape only, like the session below: a string path and a whole space for
 *  each, first one wins on a repeated path. Whether the folder is still in the
 *  archive is Put back's question, asked when it happens. */
function normalizeArchivedSpaces(raw: unknown): ArchivedSpace[] {
  if (!Array.isArray(raw)) return []
  const out: ArchivedSpace[] = []
  for (const r of raw) {
    if (out.length >= ARCHIVED_SPACES_MAX) break
    if (!isPlainObject(r) || typeof r.path !== 'string' || !r.path || !isPlainObject(r.space)) continue
    if (out.some((x) => x.path === r.path)) continue
    out.push({ path: r.path, space: normalizeSpace(r.space) })
  }
  return out
}

/** A pre-tabs settings.json remembered one note. That is a session with one tab. */
function lastNoteAsSession(raw: unknown): SessionLayout | undefined {
  if (typeof raw !== 'string' || !raw) return undefined
  return { tabs: [raw], panes: [raw], focus: 0 }
}

/** Shape only: strings in, junk out. Whether those notes still exist, and
 *  whether the panes are a sane arrangement, is `restoreLayout`'s job — it can
 *  see the file tree and this can't. */
function normalizeSession(raw: unknown): SessionLayout {
  if (!isPlainObject(raw)) return EMPTY_SESSION
  const paths = (v: unknown): string[] =>
    (Array.isArray(v) ? v : []).filter((p): p is string => typeof p === 'string' && !!p)
  const focus = typeof raw.focus === 'number' && Number.isInteger(raw.focus) ? raw.focus : 0
  // Widths are dropped WHOLE if any entry is unusable, rather than repaired
  // entry by entry: a part-mended array is a layout nobody chose, and the
  // fallback (even columns) is always a defensible one. `restoreLayout` applies
  // the same all-or-nothing rule against the notes that still exist.
  const widths = (s: unknown): number[] | undefined =>
    Array.isArray(s) && s.length > 0 && s.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)
      ? (s as number[])
      : undefined
  const sizes = widths(raw.sizes)
  const parked = (Array.isArray(raw.parked) ? raw.parked : [])
    .filter(isPlainObject)
    .map((g) => ({
      panes: paths(g.panes),
      focus: typeof g.focus === 'number' && Number.isInteger(g.focus) ? Math.max(0, g.focus) : 0,
      sizes: widths(g.sizes)
    }))
    .filter((g) => g.panes.length >= 2)
  return {
    tabs: paths(raw.tabs),
    panes: paths(raw.panes),
    focus: Math.max(0, focus),
    sizes,
    ...(parked.length ? { parked } : {})
  }
}

/** Always exactly TOOLBAR_SLOTS strings — a short, long, or junk-filled array
 *  from a hand-edited settings.json must not change how many buttons render. */
function normalizeSlots(raw: unknown): string[] {
  const a = Array.isArray(raw) ? raw : []
  return Array.from({ length: TOOLBAR_SLOTS }, (_, i) => (typeof a[i] === 'string' ? (a[i] as string) : ''))
}

/** The space in effect. Never returns undefined — with no spaces (a vault whose
 *  top level is empty, or state seeded from DEFAULT_SETTINGS before the first
 *  IPC round-trip) this is the whole-vault space, so the app still paints and
 *  the sidebar still shows the vault. */
export function activeSpace(s: AppSettings): Space {
  if (inArchive(s)) return s.archive
  return s.spaces.find((x) => x.folder === s.activeSpaceFolder) ?? s.spaces[0] ?? DEFAULT_SPACE
}

/** Is the archive the space you're in? */
export function inArchive(s: AppSettings): boolean {
  return !!s.archive && !!s.activeSpaceFolder && s.activeSpaceFolder === s.archive.folder
}

/** The space you're in, or — while you're in the archive — the first space.
 *  What a page about SPACES shows (Settings → Spaces, Look → Every space): the
 *  archive is edited on its own page, so it must never turn up as one of them. */
export function activeOrFirstSpace(s: AppSettings): Space {
  return s.spaces.find((x) => x.folder === s.activeSpaceFolder) ?? s.spaces[0] ?? DEFAULT_SPACE
}

/**
 * Bring the saved spaces in line with the folders actually on disk. The folders
 * are the source of truth (rule 1): a folder made in Explorer becomes a space,
 * and a folder deleted outside the app stops being one.
 *
 * Three passes, in this order, and the order is the point:
 *  1. Spaces whose folder still exists keep their settings and their position.
 *  2. Spaces that are UNBOUND (folder '') are bound to the remaining folders in
 *     order. This is what carries settings across a rename done outside the app,
 *     and what lets a migrated pre-Spaces settings file keep its theme/density
 *     instead of resetting to defaults.
 *  3. Any folder still unclaimed becomes a new space with default looks.
 *
 * Returns null when nothing changed, so the caller can skip a pointless write.
 */
export function reconcileSpaces(s: AppSettings, all: readonly string[]): Partial<AppSettings> | null {
  // The archive's folder is never a space. Which one it is: the folder already
  // recorded, else any spelling of "Archive" — a vault made elsewhere may hold
  // an "archive", and on a case-insensitive disk that IS the same folder, so
  // the recorded name follows what is really there.
  const archiveFolder = all.includes(s.archive.folder)
    ? s.archive.folder
    : (all.find((f) => isArchiveName(f)) ?? s.archive.folder)
  const folders = all.filter((f) => f !== archiveFolder)
  const archive = archiveFolder === s.archive.folder ? s.archive : { ...s.archive, folder: archiveFolder }

  const present = new Set(folders)
  const claimed = new Set<string>()

  const bound = s.spaces.filter((sp) => sp.folder && present.has(sp.folder))
  bound.forEach((sp) => claimed.add(sp.folder))

  const free = folders.filter((f) => !claimed.has(f))
  const unbound = s.spaces.filter((sp) => !sp.folder || !present.has(sp.folder))

  const next: Space[] = [...bound]
  for (const sp of unbound) {
    const folder = free.shift()
    if (!folder) break // its folder is gone and there's nothing to adopt — drop it
    next.push({ ...sp, folder })
  }
  for (const folder of free) {
    if (next.length >= SPACE_CAP) break
    next.push(freshSpace(folder))
  }
  // Nothing to bind to — a vault whose top level holds only notes, or whose last
  // space folder was just deleted. Keep ONE space as the whole-vault space
  // rather than dropping it: dropping would silently reset the user's theme and
  // density to the defaults, which is a real regression, not a tidy-up.
  // The reference is reused when it is already unbound, or the `same` check
  // below never matches and every single tree load writes settings.json.
  if (next.length === 0 && s.spaces.length > 0) {
    const first = s.spaces[0]
    next.push(first.folder === '' ? first : { ...first, folder: '' })
  }
  const spaces = numberSpaces(next.slice(0, SPACE_CAP))

  // Being in the archive survives a reconcile even before its folder exists —
  // it is made on the way in, or by the first thing archived.
  const wasInArchive = !!s.activeSpaceFolder && s.activeSpaceFolder === s.archive.folder
  const activeSpaceFolder = wasInArchive
    ? archive.folder
    : spaces.some((x) => x.folder === s.activeSpaceFolder)
      ? s.activeSpaceFolder
      : (spaces[0]?.folder ?? '')

  const same =
    activeSpaceFolder === s.activeSpaceFolder &&
    archive === s.archive &&
    spaces.length === s.spaces.length &&
    spaces.every((sp, i) => sp === s.spaces[i])
  if (same) return null
  return archive === s.archive ? { spaces, activeSpaceFolder } : { spaces, archive, activeSpaceFolder }
}

// --- edits, as pure functions ---------------------------------------------
// Each returns a Partial<AppSettings> to hand straight to setSettings. They live
// here rather than in the component so the cap / rename / delete rules are
// unit-testable without React — those are the rules with the real edge cases.
// All of them copy; none mutate their input.

/** Patch one space. An unknown folder is a no-op — never appends a phantom
 *  space. `folder` is re-pinned last: it's the identity, and only
 *  `withSpaceRenamed` may change it (it has to move the folder on disk too). */
export function withSpacePatch(s: AppSettings, folder: string, patch: Partial<Space>): Partial<AppSettings> {
  // The archive takes the same patches as any space — its page renders the
  // same form — but it lives outside the list, so it is written on its own.
  if (folder && folder === s.archive.folder) {
    return { archive: { ...s.archive, ...patch, folder: s.archive.folder, num: s.archive.num } }
  }
  return {
    spaces: s.spaces.map((sp) => (sp.folder === folder ? { ...sp, ...patch, folder: sp.folder } : sp))
  }
}

/** Re-key a space after its folder has been renamed ON DISK. Call this with the
 *  path main actually used — it sanitises names and de-duplicates, so the name
 *  you asked for is not always the name you got. */
export function withSpaceRenamed(s: AppSettings, from: string, to: string): Partial<AppSettings> {
  // A space may not take the archive's name — it would stop being a space and
  // its notes would turn up in the archive. Settings → Spaces says so before
  // it gets here; this is the backstop.
  if (from === to || !s.spaces.some((x) => x.folder === from) || isArchiveName(to)) return {}
  return {
    spaces: s.spaces.map((sp) => (sp.folder === from ? { ...sp, folder: to } : sp)),
    activeSpaceFolder: s.activeSpaceFolder === from ? to : s.activeSpaceFolder
  }
}

/** Register a space for a folder main has just created, and switch to it — you
 *  made it, you want to be in it. */
export function withNewSpace(s: AppSettings, folder: string): Partial<AppSettings> {
  if (!folder || s.spaces.some((x) => x.folder === folder) || folder === s.archive.folder) return {}
  // A lone unbound space stands for "no folders yet" (see AppSettings) — once a
  // real folder exists it must be REBOUND, not appended beside. Appending left a
  // ghost entry in the switcher whose folder is '': indistinguishable from a
  // real space, and clicking it silently sent every new note/folder to the
  // vault root instead of into any space.
  if (s.spaces.length === 1 && s.spaces[0].folder === '') {
    return { spaces: [{ ...s.spaces[0], folder }], activeSpaceFolder: folder }
  }
  if (s.spaces.length >= SPACE_CAP) return {}
  const space: Space = freshSpace(folder)
  return { spaces: numberSpaces([...s.spaces, space]), activeSpaceFolder: folder }
}

/** Move a space to sit before `before` (or last, when `before` is null) — the
 *  drag-to-reorder in Settings → Spaces. Order is all it changes: the sidebar's
 *  switcher reads the same list, so it follows, and the open space stays open.
 *  An unknown folder, or a drop onto itself, is a no-op. */
export function withSpaceMoved(s: AppSettings, folder: string, before: string | null): Partial<AppSettings> {
  const moving = s.spaces.find((x) => x.folder === folder)
  if (!moving || !folder || folder === before) return {}
  const rest = s.spaces.filter((x) => x !== moving)
  const at = before === null ? rest.length : rest.findIndex((x) => x.folder === before)
  if (at === -1) return {}
  const spaces = [...rest.slice(0, at), moving, ...rest.slice(at)]
  return spaces.every((x, i) => x === s.spaces[i]) ? {} : { spaces }
}

/** Forget a space, after its folder has gone to the bin. Selects the LEFT
 *  neighbour: the switcher is positional, so selection should land next to
 *  where the finger was.
 *
 *  Both keys come back together deliberately. Two separate writes would leave a
 *  frame where activeSpaceFolder names a deleted space; normalizeSettings would
 *  repair it — but to spaces[0], not the neighbour, so the UI would jump. */
export function withoutSpace(s: AppSettings, folder: string): Partial<AppSettings> {
  const idx = s.spaces.findIndex((x) => x.folder === folder)
  if (idx === -1 || !folder) return {}
  const rest = s.spaces.filter((x) => x.folder !== folder)
  // Removing the last one leaves the vault with no folders, so the space it had
  // becomes the whole-vault space rather than vanishing — `spaces` is never
  // empty (see AppSettings), and this keeps the look you were using.
  const spaces = rest.length ? rest : [{ ...s.spaces[idx], folder: '' }]
  return {
    spaces,
    activeSpaceFolder:
      s.activeSpaceFolder === folder ? (spaces[Math.max(0, idx - 1)]?.folder ?? '') : s.activeSpaceFolder
  }
}

// --- a whole space in the archive (Reuben, 2026-10-26) ----------------------
// "Archive this space" moves the space's folder into the archive like any
// folder. These keep its LOOK while it is there, so Put back can make it a space
// again — the one exception to "a gone space is never recreated", because
// putting an archived space back is not undoing a delete.

/** Forget the space — its neighbour is selected, as deleting does — and keep its
 *  look under `path`, where its folder is about to sit in the archive. */
export function withSpaceArchived(s: AppSettings, folder: string, path: string): Partial<AppSettings> {
  const sp = s.spaces.find((x) => x.folder === folder)
  if (!sp || !folder || !path) return {}
  return {
    ...withoutSpace(s, folder),
    archivedSpaces: [...s.archivedSpaces.filter((r) => r.path !== path), { path, space: sp }].slice(
      -ARCHIVED_SPACES_MAX
    )
  }
}

/** The record follows the folder when the move landed somewhere other than
 *  asked — " (2)" on a name the archive already had — or when the folder is
 *  renamed or moved inside the archive. */
export function withArchivedSpaceMoved(s: AppSettings, from: string, to: string): Partial<AppSettings> {
  if (from === to || !s.archivedSpaces.some((r) => r.path === from)) return {}
  return {
    archivedSpaces: s.archivedSpaces.filter((r) => r.path !== to).map((r) => (r.path === from ? { ...r, path: to } : r))
  }
}

/** Put back as its own space: the folder that was at `from` in the archive is
 *  now the top-level `to`. It is a space again with the look it had (the
 *  default look when its record is gone), and the record is dropped. Not
 *  selected — putting it back is not going to it. At the cap it is left alone
 *  (Put back checks before moving anything). */
export function withSpaceBack(s: AppSettings, from: string, to: string): Partial<AppSettings> {
  const rec = s.archivedSpaces.find((r) => r.path === from)
  const archivedSpaces = s.archivedSpaces.filter((r) => r.path !== from)
  const dropped: Partial<AppSettings> = rec ? { archivedSpaces } : {}
  if (!to || to.includes('/') || isArchiveName(to)) return dropped
  const look: Space = rec ? { ...rec.space, folder: to } : freshSpace(to)
  const at = s.spaces.findIndex((x) => x.folder === to)
  // Already registered (a reconcile got there first): give it its look back.
  if (at !== -1) return { ...dropped, spaces: numberSpaces(s.spaces.map((x, i) => (i === at ? look : x))) }
  // A lone unbound space stands for "no folders yet": it is rebound, never
  // appended beside (withNewSpace's rule).
  if (s.spaces.length === 1 && s.spaces[0].folder === '') return { ...dropped, spaces: numberSpaces([look]) }
  // Full: nothing changes, and the record is kept for a later try.
  if (s.spaces.filter((x) => x.folder).length >= SPACE_CAP) return {}
  return { ...dropped, spaces: numberSpaces([...s.spaces, look]) }
}

// --- the pre-paint cache ---------------------------------------------------

/** The userData mirror read synchronously before the renderer exists. Flat, and
 *  deliberately NOT an AppSettings: its shape is a contract with
 *  `preload/index.ts` and `renderer/index.html`. Keeping it flat is why neither
 *  of those files changed when Spaces landed, and why an existing
 *  theme-cache.json keeps working with no migration. */
export interface ThemeCache {
  theme: ThemeId
  density: DensityId
  /** Cached alongside the theme because these are *paint* values like the other
   *  two: without them, Extra dark + white text launches grey and brightens a
   *  frame later. The rule for this file is simply "every data-* attribute
   *  index.html sets on <html>". A cache written by an older build lacks the
   *  keys and falls back to the defaults — no migration. */
  textTone: TextToneId
  buttonDefinition: boolean
  /** a paint value too: without it a Sharp space launches rounded and squares
   *  off a frame later */
  corners: CornerStyleId
}

export function normalizeThemeCache(raw: unknown): ThemeCache {
  const c = isPlainObject(raw) ? raw : {}
  return {
    theme: THEMES.includes(c.theme as ThemeId) ? (c.theme as ThemeId) : DEFAULT_SPACE.theme,
    density: DENSITIES.includes(c.density as DensityId) ? (c.density as DensityId) : DEFAULT_SPACE.density,
    textTone: TEXT_TONES.includes(c.textTone as TextToneId)
      ? (c.textTone as TextToneId)
      : DEFAULT_SPACE.textTone,
    buttonDefinition:
      typeof c.buttonDefinition === 'boolean' ? c.buttonDefinition : DEFAULT_SPACE.buttonDefinition,
    corners: CORNER_STYLES.includes(c.corners as CornerStyleId)
      ? (c.corners as CornerStyleId)
      : DEFAULT_SPACE.corners
  }
}

/** What to show when no vault is open (the folder picker). Only the cached
 *  theme/density are known then, so they're folded into a default space.
 *  Explicit rather than `{...DEFAULT_SETTINGS, ...cache}` — that spread would
 *  add stale top-level theme/density keys and **compile silently**, because
 *  TypeScript's excess-property check fires on object literals, not on the
 *  spread of a typed variable. */
export function settingsFromThemeCache(c: ThemeCache): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    // Copied, not shared — guarantee 5 again: these are empty on DEFAULT_SETTINGS,
    // and handing the defaults' own arrays out is how a later push into "the
    // collection" ends up mutating the defaults for the rest of the session.
    pageLookLibrary: [...DEFAULT_SETTINGS.pageLookLibrary],
    tintLibrary: [...DEFAULT_SETTINGS.tintLibrary],
    archivedSpaces: [],
    archive: freshArchive(ARCHIVE_FOLDER),
    spaces: [
      {
        ...freshSpace(DEFAULT_SPACE.folder),
        theme: c.theme,
        density: c.density,
        textTone: c.textTone,
        buttonDefinition: c.buttonDefinition,
        corners: c.corners
      }
    ]
  }
}
