// Voice notes in a saved web page (Reuben, 2026-11-26: "in a saved Web page, a voice note
// becomes a real play button with the recording packed inside the one file").
//
// The paper page (print/page.ts buildBody) shows a voice note as its name in a box, and
// marks that box with the recording's vault path (`data-voice`). For a web page this file
// adds the browser's own player under each such box:
//
//   - In the window's preview the player plays from the app's private address
//     (`window.api.mediaUrl`, docs/security.md 2f), so opening the window reads nothing.
//     The address also carries the file's size (`v=<mtime>-<size>`), which is how the
//     window knows how big the saved page will be without reading a recording.
//   - Only on Save are the recordings read and packed into the page as `data:` sound,
//     which the saved page's policy allows (shared/printNote.ts PRINT_CSP `media-src data:`).
//     The page still runs nothing: the player is the browser's own, with no script.
//
// Videos are NOT packed (Reuben asked for the size cost first: a phone video is about
// 60–130 MB a minute, a third more once packed) and stay a label.
//
// Measured 2026-11-26, Chrome for Testing: an hour of 64 kbps sound packed into one page
// (40 MB) opened in about 2 s and played from its last seconds. Safari and Firefox not tried.

import { PRINT_MAX_BYTES } from '../../../shared/printNote'

/** Kinds of recording a browser plays. Anything else (.caf, .amr, .wma, .aif…) keeps
 *  just its label: a player that can't play is worse than none. */
const WEB_MIME: Record<string, string> = {
  m4a: 'audio/mp4',
  m4b: 'audio/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  weba: 'audio/webm'
}

export function webMime(rel: string): string | null {
  return WEB_MIME[rel.slice(rel.lastIndexOf('.') + 1).toLowerCase()] ?? null
}

/** The file size the app's private address carries (`v=<mtime>-<size>`), or null. */
export function sizeFromMediaUrl(url: string): number | null {
  const v = /[?&]v=([^&]*)/.exec(url)?.[1]
  const m = v ? /-(\d+)$/.exec(decodeURIComponent(v)) : null
  return m ? Number(m[1]) : null
}

/** How many bytes `n` bytes take once packed as base64. */
export const packedBytes = (n: number): number => Math.ceil(n / 3) * 4

/** Past this the window says the file may be too big to email (most email stops at
 *  20–25 MB). */
export const LARGE_FILE_BYTES = 20 * 1024 * 1024

/** "about 48 MB" */
export function sizeWords(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  return mb < 1 ? 'under 1 MB' : `about ${Math.round(mb)} MB`
}

export interface WebBody {
  /** the page body with a player under each voice note (playing from the app's address) */
  html: string
  /** roughly how big the saved web page will be, recordings packed */
  bytes: number
  /** a video, a web picture or a recording that can't play is still only a label */
  hasStandIns: boolean
  /** voice notes left as a label because packing them would pass the most one file can hold */
  tooBig: number
}

/** The most the page with its packed recordings may come to: the one-file limit main enforces
 *  (shared/printNote.ts PRINT_MAX_BYTES, on the page and its styles together — the styles are a few
 *  KB; fonts are added after that check), less 1 MB to spare. A
 *  15-minute WAV (~200 MB packed) was offered with "may be too big to email", then refused on
 *  Save with nothing saved (bug scan 2026-12-07, item 13). */
export const PACK_MAX_BYTES = PRINT_MAX_BYTES - 1024 * 1024

/** Which recordings, in the note's order, still fit when packed. One that doesn't fit is
 *  passed over and later, smaller ones still go in. */
export function recordingsThatFit(packedSizes: number[], pageBytes: number, limit = PACK_MAX_BYTES): boolean[] {
  let total = pageBytes
  return packedSizes.map((n) => {
    if (total + n > limit) return false
    total += n
    return true
  })
}

const PLAYER_ATTR = 'data-pack'

/** The paper body, with the browser's player added under every voice note that has one. */
export async function webBodyOf(paperBody: string): Promise<WebBody> {
  const tpl = document.createElement('template')
  tpl.innerHTML = paperBody
  const found = await Promise.all(
    Array.from(tpl.content.querySelectorAll<HTMLElement>('.media-note[data-voice]')).map(async (label) => {
      const rel = label.getAttribute('data-voice') ?? ''
      label.removeAttribute('data-voice')
      if (!webMime(rel)) return null
      try {
        return { label, rel, url: await window.api.mediaUrl(rel) }
      } catch {
        return null // not there any more: the label alone, as on paper
      }
    })
  )
  const playable = found.filter((f) => f !== null)
  const sizes = playable.map((f) => packedBytes(sizeFromMediaUrl(f.url) ?? 0))
  const fits = recordingsThatFit(sizes, tpl.innerHTML.length)
  const tooBigLabels = new Set<Element>()
  let recordings = 0
  playable.forEach(({ label, rel, url }, i) => {
    if (!fits[i]) {
      tooBigLabels.add(label)
      return
    }
    const wrap = document.createElement('span')
    wrap.className = 'voice-note'
    label.replaceWith(wrap)
    const player = document.createElement('audio')
    player.setAttribute('controls', '')
    player.setAttribute('preload', 'metadata')
    player.setAttribute('src', url)
    player.setAttribute(PLAYER_ATTR, rel)
    wrap.append(label, player)
    recordings += sizes[i]
  })
  const html = tpl.innerHTML
  const hasStandIns = Array.from(tpl.content.querySelectorAll('.media-note')).some(
    (l) => !l.closest('.voice-note') && !tooBigLabels.has(l)
  )
  return { html, bytes: html.length + recordings, hasStandIns, tooBig: tooBigLabels.size }
}

function dataUrlOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/** The web body as it is saved: every recording read and packed into its player. A
 *  recording that can't be read loses its player and keeps its label. */
export async function packRecordings(webHtml: string): Promise<string> {
  const tpl = document.createElement('template')
  tpl.innerHTML = webHtml
  // The sizes webBodyOf went by are the address's; the bytes read here are the truth (a file
  // can have grown since), so a recording that would still pass the limit keeps only its label.
  let total = tpl.innerHTML.length
  for (const player of Array.from(tpl.content.querySelectorAll<HTMLAudioElement>(`audio[${PLAYER_ATTR}]`))) {
    const rel = player.getAttribute(PLAYER_ATTR) ?? ''
    const mime = webMime(rel)
    try {
      if (!mime) throw new Error('not playable')
      const bytes = await window.api.readAsset(rel)
      if (!recordingsThatFit([packedBytes(bytes.byteLength)], total)[0]) throw new Error('too big')
      const url = await dataUrlOf(new Blob([new Uint8Array(bytes)], { type: mime }))
      total += url.length
      player.setAttribute('src', url)
      player.removeAttribute(PLAYER_ATTR)
    } catch {
      player.remove()
    }
  }
  return tpl.innerHTML
}
