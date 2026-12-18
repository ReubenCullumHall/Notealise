import { useRef, useState } from 'react'
import { claimEscape } from './escapeClaims'
import { Icon } from '../icons'
import { HelpTip } from '../Tooltip'
import { LookTile } from './LookTile'
import { Disclosure } from './Spaces'
import { findFont, fontCssValue } from './fonts'
import { findInstalledFont } from './fontLoader'
import {
  allPacks,
  newUserPack,
  packChanged,
  packFontsToFetch,
  tickPatch,
  untickPatch,
  type Pack
} from '../../../shared/packs'
import { formatColorCss, USER_PACK_MAX, type Space, type UserPack } from '../../../shared/settings'
import type { FontLibrary } from './useInstalledFonts'

// Settings → Spaces (one space) and Look → Every space: the Packs cards. Rules and the five packs
// themselves live in shared/packs.ts; the plan and Reuben's calls in docs/plans/setting-packs.md.
//
// A FOLD, closed by default (Reuben, 2026-12-15: "so it doesn't take up too much room / be a
// bombardment for other features"); its one-line hint says which pack is on. It opens itself on a
// space just made with +, where the "start it with a pack" line is the point. Callers put it in a
// DisclosureGroup — on Spaces, the same group as Saved presets.
//
// One component for both places, like SpaceForm: only WHICH spaces a tick writes to differs. On
// Every space a card is ticked when every space has that pack, and says how many do when only
// some have it — the same "showing one space's answer as everyone's would be a lie" rule as the
// "spaces differ" marker.

interface Props {
  /** the spaces a tick writes to: one, or every space */
  spaces: Space[]
  scope: 'one' | 'every'
  /** whose look "Save as a pack" saves — the space shown */
  source: Space
  /** write a patch to each of `spaces`, worked out per space */
  onWrite: (patchFor: (s: Space) => Partial<Space>) => void
  userPacks: UserPack[]
  onUserPacks: (next: UserPack[]) => void
  fontLibrary: FontLibrary
  /** a line shown above the cards — the "start it with a pack?" one on a new space */
  intro?: React.ReactNode
}

function fontFamily(id: string | undefined): string | undefined {
  if (!id) return undefined
  const f = findFont(id) ?? findInstalledFont(id)
  return f ? fontCssValue(f) : undefined
}

/** A small page in the pack's look: its pattern, then a heading, bold, italic and a link in its
 *  fonts and colours. Drawn, not a picture, so your own packs get one too. */
function PackSample({ pack, base }: { pack: Pack; base: Space }): React.JSX.Element {
  const l = { ...base, ...pack.look }
  const fc = l.formatColors
  const body = fontFamily(l.dyslexiaFont || l.font)
  const head = fontFamily(l.font)
  const c = (v: string, layer: 'tc' | 'hl'): string | undefined => formatColorCss(v, layer) ?? undefined
  return (
    <span className="relative mb-2 block h-[68px] overflow-hidden rounded-control ring-1 ring-ink-300/25">
      {/* wrapped: .look-tile sets its own position, which beat an `absolute` on the tile itself
          and pushed the sample words out of the box */}
      <span className="absolute inset-0">
        <LookTile look={l.pageLook} lines={0} className="h-full w-full" />
      </span>
      <span className="relative block px-2.5 pt-2 text-left leading-snug" style={{ fontFamily: body }}>
        <span
          className="block text-[13px] font-semibold"
          style={{ fontFamily: head, color: c(fc.h1.tc, 'tc'), background: c(fc.h1.hl, 'hl') }}
        >
          Heading
        </span>
        <span className="block text-[11.5px] text-ink-700">
          <b style={{ color: c(fc.bold.tc, 'tc'), background: c(fc.bold.hl, 'hl') }}>bold</b>{' '}
          <i style={{ color: c(fc.italic.tc, 'tc'), background: c(fc.italic.hl, 'hl') }}>italic</i>{' '}
          <span className="underline underline-offset-2" style={{ color: c(fc.webLink.tc, 'tc') }}>
            a link
          </span>
        </span>
      </span>
    </span>
  )
}

export function PacksSection({
  spaces,
  scope,
  source,
  onWrite,
  userPacks,
  onUserPacks,
  fontLibrary,
  intro
}: Props): React.JSX.Element {
  const packs = allPacks(userPacks)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [armed, setArmed] = useState<string | null>(null)
  // While the name box has focus, Escape is its own (cancels the name) — Settings closes on Escape
  // otherwise, and a React key handler runs too late to stop it (escapeClaims.ts, CLAUDE.md).
  const escClaim = useRef<(() => void) | null>(null)
  const release = (): void => {
    escClaim.current?.()
    escClaim.current = null
  }

  const toggle = (p: Pack, on: boolean): void => {
    if (on) {
      onWrite((s) => (s.pack?.id === p.id ? untickPatch(s) : {}))
      return
    }
    onWrite((s) => tickPatch(s, p))
    // The pack is on straight away; a font that isn't here yet follows once it has downloaded.
    for (const id of packFontsToFetch(p)) {
      if (!fontLibrary.installed.some((f) => f.id === id) && !fontLibrary.downloading.has(id)) {
        void fontLibrary.download(id, 5) // a few tries: a dropped connection shouldn't leave the pack without its font
      }
    }
  }

  const save = (): void => {
    const made = newUserPack(source, name, userPacks)
    if (made) onUserPacks([...userPacks, made])
    release()
    setNaming(false)
    setName('')
  }
  const cancel = (): void => {
    release()
    setNaming(false)
    setName('')
  }

  const status = (p: Pack): string => {
    for (const id of packFontsToFetch(p)) {
      const label = findFont(id)?.family ?? id
      if (fontLibrary.downloading.has(id)) return `Getting ${label}…`
      // Not "tick again": clicking a ticked card unticks it. The app tries again by itself when it
      // next opens (App.tsx, the pack-font fetch; Windows pass 2026-12-18).
      if (fontLibrary.errors[id]) return `Couldn’t get ${label} — the app will try again next time it opens`
    }
    return ''
  }

  // What the closed fold says: which pack is on, or what's inside.
  const onIds = [...new Set(spaces.map((s) => s.pack?.id).filter((id): id is string => !!id))]
  const onPack = onIds.length === 1 ? packs.find((p) => p.id === onIds[0]) : undefined
  const onCount = onPack ? spaces.filter((s) => s.pack?.id === onPack.id).length : 0
  const summary = onPack
    ? scope === 'one' || onCount === spaces.length
      ? `${onPack.name} is on${scope === 'every' && spaces.length > 1 ? ' in every space' : ''}`
      : `${onPack.name} is on in ${onCount} of ${spaces.length} spaces`
    : onIds.length > 1
      ? 'Your spaces use different packs'
      : 'A ready-made look in one tick — Maths, Writing, Revision, Easy reading, Journal or your own'

  return (
    <Disclosure label="Packs" hint={summary} openSignal={intro ? 1 : undefined}>
      <div>
      <p className="hint">
        A ready-made look in one tick: the page, the fonts, and the colours of headings, bold, italic
        and links.{' '}
        {scope === 'every' ? 'Ticking one here gives it to every space. ' : ''}
        Your theme, accent colour and corners stay as they are. Untick to go back to how{' '}
        {scope === 'every' ? 'each space was' : 'this space was'}.{' '}
        <HelpTip text="Change one of a pack's settings by hand and it stays ticked, marked “changed”. Unticking still puts back the look from before you ticked it." />
      </p>
      {intro}
      <div className="mt-3 grid grid-cols-3 gap-2">
        {packs.map((p) => {
          const count = spaces.filter((s) => s.pack?.id === p.id).length
          const on = count > 0 && count === spaces.length
          const some = count > 0 && !on
          const changed = on && spaces.some((s) => packChanged(s, p))
          const note = status(p)
          return (
            <div key={p.id} className="relative flex">
              <button
                type="button"
                role="checkbox"
                aria-checked={on ? true : some ? 'mixed' : false}
                className={'mode-btn flex flex-col justify-start' + (on ? ' on' : '')}
                onClick={() => toggle(p, on)}
              >
                <PackSample pack={p} base={source} />
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={
                      'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-control border ' +
                      (on ? 'border-accent-400 bg-accent-500/25 text-accent-600' : 'border-ink-300/50')
                    }
                  >
                    {on && <Icon name="check" className="h-3 w-3" />}
                  </span>
                  <span className="t">
                    {p.emoji && <span className="mr-1">{p.emoji}</span>}
                    {p.name}
                  </span>
                </span>
                {p.blurb && <span className="s">{p.blurb}</span>}
                {(changed || some || note) && (
                  <span className="s">
                    {note ||
                      (some
                        ? `On in ${count} of ${spaces.length} spaces`
                        : 'Changed since you ticked it')}
                  </span>
                )}
              </button>
              {!p.builtIn && (
                <button
                  type="button"
                  className={'mini absolute right-1.5 top-1.5' + (armed === p.id ? ' danger' : '')}
                  data-tip={armed === p.id ? undefined : 'Delete this pack'}
                  aria-label={`Delete the pack ${p.name}`}
                  onClick={() => {
                    if (armed !== p.id) {
                      setArmed(p.id)
                      setTimeout(() => setArmed((a) => (a === p.id ? null : a)), 3000)
                      return
                    }
                    onUserPacks(userPacks.filter((u) => u.id !== p.id))
                    setArmed(null)
                  }}
                >
                  {armed === p.id ? 'Delete?' : <Icon name="trash" className="h-3.5 w-3.5" />}
                </button>
              )}
            </div>
          )
        })}
        <div className="flex">
          {naming ? (
            <div className="mode-btn flex flex-col justify-start gap-2">
              <span className="t">Save as a pack</span>
              <input
                autoFocus
                value={name}
                maxLength={40}
                placeholder="Name it"
                aria-label="The new pack's name"
                onChange={(e) => setName(e.target.value)}
                onFocus={() => {
                  if (!escClaim.current) escClaim.current = claimEscape()
                }}
                onBlur={release}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') save()
                  else if (e.key === 'Escape') cancel()
                }}
                className="rounded-control border border-ink-300/40 bg-transparent px-2 py-1 text-[12.5px] text-ink-900 outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
              />
              <span className="flex gap-1.5">
                <button type="button" className="mini" onClick={save}>
                  Save
                </button>
                <button type="button" className="mini" onClick={cancel}>
                  Cancel
                </button>
              </span>
            </div>
          ) : (
            <button
              type="button"
              className="mode-btn flex flex-col justify-start border-dashed"
              disabled={userPacks.length >= USER_PACK_MAX}
              onClick={() => setNaming(true)}
            >
              <span className="mb-2 flex h-[68px] items-center justify-center text-ink-400">
                <Icon name="plus" className="h-4 w-4" />
              </span>
              <span className="t">Save as a pack</span>
              <span className="s">
                {userPacks.length >= USER_PACK_MAX
                  ? `You can keep ${USER_PACK_MAX} of your own`
                  : scope === 'every'
                    ? 'Keep this look as your own pack, next to these five.'
                    : 'Keep this space’s look as your own pack, next to these five.'}
              </span>
            </button>
          )}
        </div>
      </div>
      </div>
    </Disclosure>
  )
}
