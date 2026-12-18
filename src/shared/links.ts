// Wiki links: `[[Note name]]` and its three richer forms. Pure text arithmetic —
// no fs, no DOM, no CodeMirror — because BOTH processes parse links and they must
// agree exactly: main scans the whole vault to build the backlink index, the
// renderer scans the buffer you are typing into. Two parsers would drift, and the
// symptom would be a backlink that appears only after you save.
//
// `[[…]]` is not an invented dialect (rule 4): it is what Obsidian, Logseq, Foam
// and every other Markdown linker already write, so a vault with links in it still
// opens sensibly everywhere else. In an editor that doesn't understand them they
// read as plain text, which is the graceful degradation the rule asks for.
//
// The four forms, all of which resolve to the same three fields:
//
//   [[Waves]]                    target "Waves"
//   [[Physics/Waves]]            target "Physics/Waves"      — an explicit path
//   [[Waves|the waves chapter]]  target "Waves", alias set   — reads in a sentence
//   [[Waves#Interference]]       target "Waves", heading set — lands mid-note
//   [[#Interference]]            target "",     heading set — a jump within this note

import { sanitizeFilename } from './filenames'
import type { BlockInfo } from './blocks'

/** One `[[…]]` occurrence in a document. */
export interface WikiLink {
  /** offsets of the whole `[[…]]`, including both pairs of brackets */
  from: number
  to: number
  /** the note being pointed at, before any `|` or `#`. "" means "this note". */
  target: string
  /** the part after `#`, or null. Never "" — a bare trailing `#` is not a heading. */
  heading: string | null
  /** the part after `|`, or null. Never "" — `[[Waves|]]` has no display text. */
  alias: string | null
  /** what a reader should see: the alias if there is one, else the target's last
   *  segment, with the heading appended. Never "". */
  text: string
}

/** Something a link may point at. `title` is the name without `.md`.
 *
 *  Folders are in here too: `[[Term 3]]` is a perfectly good thing to want to
 *  write, and a link that can only reach notes makes the folder you filed them
 *  under unreferenceable. A folder link doesn't OPEN anything — there is no
 *  document — it shows the folder in the sidebar. */
export interface NoteRef {
  path: string
  title: string
  kind: 'note' | 'dir'
}

/** What a link points at, once the vault is known. */
export type Resolution =
  | {
      kind: 'note'
      path: string
      /** true when the target is a folder, which is shown rather than opened */
      isDir: boolean
      heading: string | null
      /** more than one note answered to this target — the link works, but which
       *  note it landed on depends on the tie-break below. The UI marks it. */
      ambiguous: boolean
    }
  /** `[[#Heading]]` — a jump inside the note the link is written in. */
  | { kind: 'self'; heading: string }
  /** nothing in the vault answers to this target. `suggestedPath` is where
   *  clicking it should create the note. */
  | { kind: 'missing'; suggestedPath: string }

/** One note's outgoing links, as stored in the vault-wide index. Deliberately
 *  NOT the document itself: the index crosses the IPC bridge, and a vault of a
 *  thousand notes must not mean a thousand documents in a message. */
export interface LinkRow {
  path: string
  links: IndexedLink[]
  /** every photo/video this note embeds, as written (`shared/attachments.ts`'s
   *  `indexEmbeds`). Rides on the link scan rather than getting a pass of its
   *  own: both answer "what does this note refer to", and one read of the vault
   *  is enough to answer both. It is what lets the app know a picture is IN a
   *  note — before this, the only record of that was a breadcrumb written at
   *  delete time, and one stale process was enough to lose the connection.
   *
   *  Optional because it is additive to a shape that already existed and that
   *  plenty of link tests construct by hand: a row without it means "nothing
   *  known about this note's pictures", not "this note has none", and every
   *  reader treats an absent list as empty. Both real producers — main's
   *  `scanLinks` and `liveIndex` — always fill it. */
  embeds?: string[]
  /** every block in this note that carries a link tag (` ^k3x9`), with the first
   *  words a link to it shows — `shared/blocks.ts`. Optional for the same reason
   *  `embeds` is; absent means "none known". */
  blocks?: BlockInfo[]
  /** every heading's words (`shared/blocks.ts` `indexHeadings`). Optional, like
   *  the two above. */
  headings?: string[]
}

/** A link as the index remembers it: enough to resolve it later, plus the line it
 *  sits on so a backlink can show you *why* that note points here. */
export interface IndexedLink {
  target: string
  heading: string | null
  alias: string | null
  /** 1-based, as an editor counts them */
  line: number
  /** the whole line, trimmed and clipped — the "context" in the links block */
  context: string
}

/** A note that links to the one you're reading. */
export interface Backlink {
  path: string
  title: string
  line: number
  context: string
}

/** How much of a line a backlink row carries. Long enough for a sentence, short
 *  enough that one wordy note can't push the rest of the block off screen. */
const CONTEXT_MAX = 160

export const stripMd = (name: string): string =>
  name.toLowerCase().endsWith('.md') ? name.slice(0, -3) : name

/** The last segment of a vault-relative path (or of a `Folder/Note` target). */
export const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1)

/** The folder a path sits in — "" for the vault root. */
export const dirName = (p: string): string => {
  const at = p.lastIndexOf('/')
  return at === -1 ? '' : p.slice(0, at)
}

/** A note's display title: its filename without the extension. */
export const titleOf = (path: string): string => stripMd(baseName(path))

/** Trim and clip a line for display beside a backlink. */
export function toContext(line: string): string {
  const t = line.trim()
  return t.length <= CONTEXT_MAX ? t : t.slice(0, CONTEXT_MAX - 1) + '…'
}

/**
 * Every `[[…]]` in `text`, in document order, with offsets shifted by `base`.
 *
 * Deliberately a hand scan rather than a regex: the closing `]]` must be found
 * without crossing a newline OR another `[`, and a regex that gets both right is
 * less readable than the loop. `@lezer/markdown` is no help here — `[[Waves]]`
 * has no `(destination)`, so the parser sees an ordinary bracketed span of text
 * and produces no node to walk (which is exactly why `mathPass` scans too).
 *
 * A link with an empty target AND no heading (`[[]]`, `[[|x]]`) is not a link —
 * there is nothing to point at, and while you are mid-way through typing one it
 * would otherwise flicker into a rendered widget under the cursor.
 */
export function scanLinks(text: string, base = 0): WikiLink[] {
  const out: WikiLink[] = []
  let i = 0
  while (i < text.length - 1) {
    // `[[Waves]]` inside `code` is a person writing ABOUT a link, not writing
    // one. The editor knows this from the syntax tree; here there is no tree —
    // main has no CodeMirror — so the backticks are matched directly. Without
    // this the index and the links block would both count a link the editor
    // pointedly refuses to render, which is the kind of disagreement that makes
    // a backlink appear from nowhere.
    if (text[i] === '\\') {
      i += 2
      continue
    }
    if (text[i] === '`') {
      let n = 0
      while (text[i + n] === '`') n++
      const fence = '`'.repeat(n)
      // An unmatched run is just a stray backtick; step over it and carry on
      // rather than swallowing the rest of the line.
      // A code span never runs past the end of its paragraph: two stray
      // backticks paragraphs apart ("don`t" … "the ` key") used to pair up and
      // hide every link between them (bug scan 2026-11-19, item 8).
      let close = text.indexOf(fence, i + n)
      if (close !== -1) {
        const gap = /\n[ \t]*\r?\n/g
        gap.lastIndex = i + n
        const end = gap.exec(text)
        if (end && end.index < close) close = -1
      }
      i = close === -1 ? i + n : close + n
      continue
    }
    if (text[i] !== '[' || text[i + 1] !== '[') {
      i++
      continue
    }
    // Find "]]" without crossing a line break or a fresh "[[" — an unclosed link
    // is the normal state while typing one, and must never swallow the rest of
    // the note looking for a close that isn't there yet.
    let j = i + 2
    let close = -1
    while (j < text.length - 1) {
      const c = text[j]
      if (c === '\n') break
      if (c === '[' && text[j + 1] === '[') break
      if (c === ']' && text[j + 1] === ']') {
        close = j
        break
      }
      j++
    }
    if (close === -1) {
      i += 2
      continue
    }
    const link = parseInner(text.slice(i + 2, close), base + i, base + close + 2)
    if (link) out.push(link)
    i = close + 2
  }
  return out
}

/** Split the inside of a `[[…]]` into target / heading / alias. Order matters:
 *  the alias comes off first, so `[[Waves#Top|see here]]` puts "see here" in the
 *  alias and "Top" in the heading rather than the other way round. */
function parseInner(inner: string, from: number, to: number): WikiLink | null {
  const bar = inner.indexOf('|')
  const head = bar === -1 ? inner : inner.slice(0, bar)
  // Everything after the FIRST bar is the alias, bars and all: a display string
  // is prose, and prose is allowed to contain a "|".
  const aliasRaw = bar === -1 ? '' : inner.slice(bar + 1)

  const hash = head.indexOf('#')
  const target = (hash === -1 ? head : head.slice(0, hash)).trim()
  const headingRaw = hash === -1 ? '' : head.slice(hash + 1)

  const heading = headingRaw.trim() || null
  const alias = aliasRaw.trim() || null

  if (!target && !heading) return null

  const text = alias ?? (target ? baseName(target) + (heading ? ' › ' + heading : '') : '#' + heading)
  return { from, to, target, heading, alias, text }
}

/** Case-insensitive comparison of two vault paths. Both platforms this app ships
 *  on are case-insensitive filesystems, so `[[waves]]` must find `Waves.md`. */
const eq = (a: string, b: string): boolean => fold(a) === fold(b)

/** A name as links compare it: lower case, and accents written one way. A Mac's Finder (and many zips)
 *  name a file "Café" with the accent as a separate mark, while typing gives one letter: they look the
 *  same and differ byte for byte, so a typed `[[Café]]` never found the note and each click made
 *  "Café (2)" (bug scan 2026-12-11, item 14). */
// Plain-letter names (nearly all of them) skip the accent step: it is the same answer, and it made every
// look-up ~2.5× slower (Windows pass 2026-12-11).
const fold = (s: string): string => (/^[\x20-\x7e]*$/.test(s) ? s : s.normalize('NFC')).toLowerCase()

/** How many leading path segments `a` and `b` share. Used to prefer the nearest
 *  note when several answer to the same title. */
function sharedDepth(a: string, b: string): number {
  const x = a.split('/')
  const y = b.split('/')
  let n = 0
  while (n < x.length && n < y.length && eq(x[n], y[n])) n++
  return n
}

/** A list of notes, indexed by what a link can name.
 *
 *  `resolveLink` used to answer every question by walking the whole list — who
 *  has this title, who has this path, is any note NAMED with a `#` — and a note's
 *  backlinks ask it once for every link in the vault. That is links × notes: with
 *  2,004 notes of a dozen links each, 4.9 seconds, on the first key after opening
 *  a note and on every key typed in a heading (docs/app-check-2026-11-09.md
 *  item 8). Built once per list and kept with it, the same questions are a look-up.
 *
 *  Every bucket keeps the LIST's order, because `resolveLink`'s tie-break falls
 *  back on it (two files whose paths differ only in case, on a disk that allows
 *  that). The answers must be the ones the walk gave: `links.lookup.test.ts`
 *  holds the walk and compares the two.
 *
 *  Keyed on the array itself, so a caller that keeps its list (LinkEnv.notes —
 *  `keepNoteRefs`) builds this once. `size` is the guard for a list someone
 *  added to after it was first used. */
interface NoteLookup {
  size: number
  /** by title, as `fold` writes it */
  byTitle: Map<string, NoteRef[]>
  /** by path, as `fold` writes it */
  byPath: Map<string, NoteRef[]>
  /** the notes (never folders) with a `#` in their name */
  hashed: NoteRef[]
  /** the notes (never folders) with a `-` in their name, by `dashKey` of the two halves around each `-` */
  dashed: Map<string, NoteRef[]>
}

const dashKey = (before: string, after: string): string => fold(before.trim()) + '\u0000' + fold(after.trim())

const lookups = new WeakMap<NoteRef[], NoteLookup>()
const NONE: NoteRef[] = []

function lookupFor(notes: NoteRef[]): NoteLookup {
  const known = lookups.get(notes)
  if (known && known.size === notes.length) return known
  const byTitle = new Map<string, NoteRef[]>()
  const byPath = new Map<string, NoteRef[]>()
  const hashed: NoteRef[] = []
  const dashed = new Map<string, NoteRef[]>()
  const add = (map: Map<string, NoteRef[]>, key: string, n: NoteRef): void => {
    const bucket = map.get(key)
    if (bucket) bucket.push(n)
    else map.set(key, [n])
  }
  for (const n of notes) {
    add(byTitle, fold(n.title), n)
    add(byPath, fold(n.path), n)
    if (n.kind !== 'dir' && n.title.includes('#')) hashed.push(n)
    if (n.kind !== 'dir') {
      for (let i = n.title.indexOf('-'); i !== -1; i = n.title.indexOf('-', i + 1)) {
        add(dashed, dashKey(n.title.slice(0, i), n.title.slice(i + 1)), n)
      }
    }
  }
  const made = { size: notes.length, byTitle, byPath, hashed, dashed }
  lookups.set(notes, made)
  return made
}

/**
 * Which note (if any) a link points at.
 *
 * A bare `[[Waves]]` can legitimately match several files. Rather than refusing
 * to resolve — which would make the common case (one note, one title) pay for the
 * rare one — it picks deterministically and says it was ambiguous, so the UI can
 * mark it and the fix (`[[Physics/Waves]]`) is one keystroke away.
 *
 * The order is: the note beside you, then the note nearest you, then alphabetical.
 * The last rung matters more than it looks: without it the answer would depend on
 * `listTree` ordering, so the same link could resolve differently in the index
 * (built from a directory walk) and in the editor (built from the sidebar tree).
 */
export function resolveLink(link: WikiLink, notes: NoteRef[], fromPath: string): Resolution {
  const r = resolveLinkAsWritten(link, notes, fromPath)
  // `[[C# basics]]` for a note made since 2026-12-11, when a `#` in a new name became `-` (filenames.ts:
  // "C- basics"): read as note "C", heading "basics", it found nothing. Only when that finds nothing,
  // so a real heading link (`[[Waves#Speed]]`) still goes to its heading.
  if (r.kind === 'missing' && link.target && link.heading !== null && !link.heading.startsWith('^')) {
    // The parser trims both halves ("C" + "basics"), so the name is matched half by half around a `-`,
    // as the `#` rule below matches around a `#`.
    const heading = sanitizeFilename(link.heading).name
    const want = sanitizeFilename(link.target.slice(link.target.lastIndexOf('/') + 1)).name
    const dir = link.target.includes('/') ? link.target.slice(0, link.target.lastIndexOf('/') + 1) : ''
    // From the look-up, not a walk of every note: this runs for every heading link to a missing note, and
    // the walk made a backlinks list ~100× slower in a 2,000-note vault (Windows pass 2026-12-11).
    for (const n of lookupFor(notes).dashed.get(dashKey(want, heading)) ?? NONE) {
      const whole = resolveLinkAsWritten({ ...link, target: dir + n.title, heading: null }, notes, fromPath)
      if (whole.kind === 'note') return whole
    }
  }
  return r
}

function resolveLinkAsWritten(link: WikiLink, notes: NoteRef[], fromPath: string): Resolution {
  if (!link.target) {
    return { kind: 'self', heading: link.heading ?? '' }
  }
  const look = lookupFor(notes)
  // A note whose NAME has a `#` in it — "C# basics", "Episode #3". `#` is also
  // how a link names a heading, so `[[C# basics]]` read as heading "basics" in a
  // note called "C", found nothing, and a click made an empty "C" (bug scan
  // 2026-10-27). When the whole thing is a note's name, that note wins; heading
  // links (`[[Waves#Speed]]`) are untouched, since no note is called that.
  // (The parser trims both halves, so "C# basics" arrives as "C" + "basics" and
  // the name is matched half by half, not glued back together.)
  if (link.heading !== null && !link.heading.startsWith('^')) {
    const heading = link.heading
    const want = link.target.slice(link.target.lastIndexOf('/') + 1)
    const named = look.hashed.find((n) => {
      const i = n.title.indexOf('#')
      return eq(n.title.slice(0, i).trim(), want) && eq(n.title.slice(i + 1).trim(), heading)
    })
    if (named) {
      const dir = link.target.includes('/') ? link.target.slice(0, link.target.lastIndexOf('/') + 1) : ''
      const whole = resolveLink({ ...link, target: dir + named.title, heading: null }, notes, fromPath)
      if (whole.kind === 'note') return whole
    }
  }

  const target = link.target
  const withMd = target.toLowerCase().endsWith('.md') ? target : target + '.md'
  let candidates: NoteRef[]

  /** The same target as a FILENAME — what `createNote` would really have called
   *  it. `?` `:` `/` `*` and friends cannot go in a filename on Windows, so
   *  `[[Q3: Review]]` makes a note called "Q3- Review" — and until 2026-09-20
   *  the link then matched nothing, so clicking it again made "Q3- Review (2)",
   *  and again, and again (Reuben). Tried only after the exact match fails, so
   *  a note genuinely called something else is never hijacked, and the user's
   *  own words stay in their note. */
  const asFilename = (s: string): string =>
    s
      .split('/')
      .map((seg) => sanitizeFilename(seg).name)
      .join('/')

  /** The space `fromPath` lives in — the top-level folder, "" for a note loose
   *  at the vault root. A path target is tried inside it as well as from the
   *  vault root: `[[Ideas/Big idea]]` written in a Revision note means the Ideas
   *  folder in Revision, not a new top-level one beside the spaces — which is
   *  where it landed until 2026-09-20, so the note opened and then could not be
   *  found in the sidebar at all (Reuben). */
  const homeSpace = fromPath.includes('/') ? fromPath.slice(0, fromPath.indexOf('/')) : ''
  const inSpace = (p: string): string => (homeSpace ? `${homeSpace}/${p}` : p)

  if (target.includes('/')) {
    // An explicit path is a promise about where the thing is: honour it exactly
    // rather than falling back to a title match, or `[[Maths/Waves]]` would
    // quietly open `Physics/Waves.md` when the maths one hasn't been written yet.
    // Either spelling may be meant — `[[Physics/Term 3]]` is a folder and
    // `[[Physics/Waves]]` is a note — so both are tried.
    //
    // Four passes, in the order a person means them: exactly as written (which
    // is what the `[[` completion inserts for another space, so it must stay
    // first and win), then inside this note's own space, then each of those as
    // a real FILENAME (see `asFilename`).
    const byPath = (dirPath: string, notePath: string): NoteRef[] => [
      ...(look.byPath.get(fold(dirPath)) ?? NONE).filter((n) => n.kind === 'dir'),
      ...(look.byPath.get(fold(notePath)) ?? NONE).filter((n) => n.kind !== 'dir')
    ]
    candidates = byPath(target, withMd)
    if (candidates.length === 0 && homeSpace) candidates = byPath(inSpace(target), inSpace(withMd))
    if (candidates.length === 0) candidates = byPath(asFilename(target), asFilename(withMd))
    if (candidates.length === 0 && homeSpace) {
      candidates = byPath(asFilename(inSpace(target)), asFilename(inSpace(withMd)))
    }
  } else {
    candidates = look.byTitle.get(fold(target)) ?? NONE
    if (candidates.length === 0) {
      const safe = asFilename(target)
      candidates = look.byTitle.get(fold(safe)) ?? NONE
    }
  }

  if (candidates.length === 0) {
    // Where clicking this link should create the note. A path target says where
    // it wants to live; a bare title lands beside the note that mentioned it.
    // NOT sanitised here — `sanitizeFilename` belongs to main, and main's
    // create/rename is the only thing that gets to decide a real filename anyway
    // (it returns the name it actually used). This is a proposal, not a path.
    const dir = dirName(fromPath)
    return {
      kind: 'missing',
      // A path target is made INSIDE this note's space (see `homeSpace`); a bare
      // title lands beside the note that mentioned it.
      suggestedPath: target.includes('/') ? inSpace(withMd) : (dir ? dir + '/' : '') + target + '.md'
    }
  }

  const here = dirName(fromPath)
  const best = candidates.reduce((a, b) => (better(b, a, here) ? b : a))
  return {
    kind: 'note',
    path: best.path,
    isDir: best.kind === 'dir',
    heading: link.heading,
    ambiguous: candidates.length > 1
  }
}

/** Is `x` a better answer than `y` for a link written in folder `here`? */
function better(x: NoteRef, y: NoteRef, here: string): boolean {
  // A note beats a folder of the same name. Writing `[[Waves]]` when both exist
  // almost always means the note — the folder is where you keep things, the note
  // is the thing you wrote — and the folder is still reachable as `[[Waves/]]`
  // or by its path.
  if (x.kind !== y.kind) return x.kind === 'note'
  const sameX = eq(dirName(x.path), here)
  const sameY = eq(dirName(y.path), here)
  if (sameX !== sameY) return sameX
  const dx = sharedDepth(x.path, here)
  const dy = sharedDepth(y.path, here)
  if (dx !== dy) return dx > dy
  return x.path.toLowerCase() < y.path.toLowerCase()
}

/** Opens or closes a ``` / ~~~ block. The info string after the fence is not
 *  our business — only whether the line is a fence at all. Any indent: inside a list
 *  item a fence sits as deep as the item's text (bug scan 2026-12-07, 18); outside a
 *  list a fence indented 4+ is indented code, which `eachLinkLine` catches first. */
const FENCE = /^\s*(`{3,}|~{3,})/
/** A list item's own line (`- `, `* `, `+ `, `1.` / `1)`), or a lone marker. */
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/

/** How far a line is indented, a tab reaching the next stop of 4, as Markdown counts it. */
function indentOf(line: string): number {
  let w = 0
  for (const ch of line) {
    if (ch === ' ') w++
    else if (ch === '\t') w += 4 - (w % 4)
    else break
  }
  return w
}

/**
 * Walk a document line by line, skipping fenced code blocks, and hand each line's
 * links to `emit` with its 1-based line number and byte offset.
 *
 * The fence state is why this exists rather than every caller splitting lines
 * itself: a ``` block spans lines, so it cannot be judged one line at a time, and
 * two callers tracking it separately would eventually disagree.
 */
export function eachLinkLine(
  text: string,
  emit: (link: WikiLink, line: number, lineText: string) => void
): void {
  const lines = text.split('\n')
  let offset = 0
  let fence: string | null = null
  // Indented code (4+ spaces after a blank line, outside a list) is code too, as the
  // editor reads it: a rename rewrote `[[Waves]]` written there, and the backlinks
  // counted it (bug scan 2026-12-07, 18). Inside a list the same indent is the item's
  // own text — a nested bullet, a second paragraph — and its links are real links.
  let inList = false
  let afterBlank = true
  let indented = false
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]
    const m = FENCE.exec(line)
    if (fence) {
      // Only a fence of the same character (and at least as long) closes it.
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null
      offset += line.length + 1
      continue
    }
    if (!line.trim()) {
      afterBlank = true
      offset += line.length + 1
      continue
    }
    const indent = indentOf(line)
    if (indented && indent >= 4) {
      offset += line.length + 1
      continue
    }
    indented = false
    if (!inList && afterBlank && indent >= 4) {
      indented = true
      offset += line.length + 1
      continue
    }
    if (LIST_ITEM.test(line) && (indent < 4 || inList)) inList = true
    else if (indent === 0 && (afterBlank || /^(#{1,6}(\s|$)|>)/.test(line))) inList = false
    afterBlank = false
    if (m && (indent < 4 || inList)) {
      fence = m[1]
      offset += line.length + 1
      continue
    }
    for (const l of scanLinks(line, offset)) emit(l, n + 1, line)
    offset += line.length + 1
  }
}

/** Turn a document into the index's view of it. */
export function indexLinks(text: string): IndexedLink[] {
  const out: IndexedLink[] = []
  eachLinkLine(text, (l, line, lineText) => {
    out.push({
      target: l.target,
      heading: l.heading,
      alias: l.alias,
      line,
      context: toContext(lineText)
    })
  })
  return out
}

/**
 * Every note that links to `path`, with the line each link sits on.
 *
 * Resolution runs from the *linking* note's point of view — `resolveLink` prefers
 * a note in the same folder, so whether A's `[[Waves]]` reaches this Waves.md is
 * a question about where A is, not where we are. Doing it the other way round is
 * the obvious shortcut (match on title) and it is wrong: it would claim backlinks
 * from notes that actually point at a different, nearer Waves.
 */
export function backlinksFor(path: string, index: LinkRow[], notes: NoteRef[]): Backlink[] {
  const out: Backlink[] = []
  for (const row of index) {
    if (eq(row.path, path)) continue // a note linking to itself is not a backlink
    for (const l of row.links) {
      const link: WikiLink = { from: 0, to: 0, target: l.target, heading: l.heading, alias: l.alias, text: '' }
      const r = resolveLink(link, notes, row.path)
      if (r.kind !== 'note' || !eq(r.path, path)) continue
      out.push({ path: row.path, title: titleOf(row.path), line: l.line, context: l.context })
    }
  }
  // Alphabetical by note, then in document order within a note, so the block
  // doesn't reshuffle itself every time the index is rebuilt.
  return out.sort((a, b) => a.title.localeCompare(b.title) || a.line - b.line)
}

/** Replace every link that resolves to `from` so it points at `to` instead.
 *  Returns null when nothing changed, so a caller can skip the write entirely.
 *
 *  Only *resolved* links are touched — never a bare text replace. A note called
 *  "Notes" would otherwise have its own name rewritten inside every unrelated
 *  `[[Notes on X]]`, and inside ordinary prose that merely looks like a link. */
export function rewriteLinks(text: string, docPath: string, from: string, to: string, notes: NoteRef[]): string | null {
  // Read the note the way the index does (`eachLinkLine`, which skips fenced
  // code), so a rename rewrites exactly the links the backlinks list counts —
  // it used to rewrite `[[Waves]]` inside a ~~~ block too (bug scan 2026-11-19).
  const links: WikiLink[] = []
  eachLinkLine(text, (l) => links.push(l))
  if (!links.length) return null

  const nextTitle = titleOf(to)
  const edits: { from: number; to: number; insert: string }[] = []
  // `from` may be a FOLDER (a space or folder renamed, or moved): every link
  // into it goes with it. Path links (`[[Physics/Waves]]`, which the `[[` list
  // writes for another space) used to be left pointing at the old folder, went
  // dashed, and a click made an empty note there (bug scan 2026-10-27).
  const inside = (p: string): boolean => eq(p, from) || fold(p).startsWith(fold(from) + '/')

  // A bare title is written when it still finds the moved note from here. When
  // another note nearer this one already has the new name ("Notes", "Week 1"),
  // the bare title would open THAT note — so the link is written as a path
  // instead: inside this space if the note is in it, else from the vault's top
  // (bug scan 2026-11-19, item 10). Checked against the list as it will be.
  let after: NoteRef[] | null = null
  const titleOrPath = (moved: string): string => {
    after ??= notes.map((n) => {
      if (!inside(n.path)) return n
      const p = to + n.path.slice(from.length)
      return { ...n, path: p, title: n.kind === 'dir' ? baseName(p) : titleOf(p) }
    })
    const finds = (t: string): boolean => {
      const r = resolveLink({ from: 0, to: 0, target: t, heading: null, alias: null, text: '' }, after as NoteRef[], docPath)
      return r.kind === 'note' && eq(r.path, moved)
    }
    if (finds(nextTitle)) return nextTitle
    const space = docPath.includes('/') ? docPath.slice(0, docPath.indexOf('/') + 1) : ''
    const inSpace = space && moved.toLowerCase().startsWith(space.toLowerCase()) ? stripMd(moved.slice(space.length)) : ''
    if (inSpace && finds(inSpace)) return inSpace
    return stripMd(moved)
  }

  for (const l of links) {
    const r = resolveLink(l, notes, docPath)
    if (r.kind !== 'note' || !inside(r.path)) continue
    const moved = to + r.path.slice(from.length)
    // A title link to a note that only MOVED still finds it by its title.
    if (!l.target.includes('/') && !eq(r.path, from)) continue
    // Keep the shape the user wrote: a path link stays a path link, an alias
    // survives untouched (it's their words, not the note's name), and a heading
    // rides along.
    let target = l.target.includes('/') ? stripMd(moved) : titleOrPath(moved)
    // A new name ending in `]` ("Plan [v2]") would end the link inside the name — `[[Plan [v2]]]` reads
    // as "Plan [v2" — so it is written as the whole path with its `.md`, which keeps the two apart
    // (bug scan 2026-12-11, item 15 — the link Copy link writes for such a name).
    if (target.endsWith(']')) target = moved
    const inner = target + (l.heading ? '#' + l.heading : '') + (l.alias ? '|' + l.alias : '')
    const insert = '[[' + inner + ']]'
    if (insert !== text.slice(l.from, l.to)) edits.push({ from: l.from, to: l.to, insert })
  }
  if (!edits.length) return null

  let out = ''
  let at = 0
  for (const e of edits) {
    out += text.slice(at, e.from) + e.insert
    at = e.to
  }
  return out + text.slice(at)
}
