import { useCallback, useEffect, useState } from 'react'
import { Icon } from '../icons'
import { formatSize } from '../docs/size'
import { userLocale } from '../intl'
import type { VaultZipCounts, VaultZipResult } from '../../../shared/vaultZip'

// Settings → Data → Save a copy. The whole notes folder as one .zip, saved where
// the person chooses — the easy way out (docs/plans/seamless-importing.md, E).
// Main does all of it (main/vaultZip.ts); this page asks, shows how far, and
// says what went in. Laid out like its neighbour, Transfer data.

const IS_MAC = typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent)
const IS_WINDOWS = typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent)
const REVEAL = IS_MAC ? 'Show in Finder' : IS_WINDOWS ? 'Show in File Explorer' : 'Show in its folder'

const num = (n: number): string => new Intl.NumberFormat(userLocale).format(n)
const plural = (n: number, one: string, many: string): string => `${num(n)} ${n === 1 ? one : many}`

/** "412 notes, 38 pictures and 6 voice notes, in 22 folders" — only what's there. */
function describeCounts(c: VaultZipCounts): string {
  const bits: string[] = []
  bits.push(plural(c.notes, 'note', 'notes'))
  if (c.pictures) bits.push(plural(c.pictures, 'picture', 'pictures'))
  if (c.voiceNotes) bits.push(plural(c.voiceNotes, 'voice note', 'voice notes'))
  if (c.videos) bits.push(plural(c.videos, 'video', 'videos'))
  if (c.otherFiles) bits.push(plural(c.otherFiles, 'other file', 'other files'))
  const list = bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}` : bits[0]
  return c.folders ? `${list}, in ${plural(c.folders, 'folder', 'folders')}` : list
}

export function SaveCopy(): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [percent, setPercent] = useState(0)
  const [result, setResult] = useState<VaultZipResult | null>(null)

  useEffect(() => window.api.onVaultZipProgress((p) => setPercent(p.percent)), [])

  const run = useCallback(async () => {
    setBusy(true)
    setPercent(0)
    setResult(null)
    try {
      const res = await window.api.saveVaultZip()
      setResult(res.ok === 'cancelled' ? null : res)
    } catch (e) {
      setResult({ ok: 'failed', reason: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }, [])

  return (
    <>
      <h3 className="accent-heading font-display text-[15px] font-semibold">Save a copy of everything</h3>
      <p className="mt-0.5 text-[12px] leading-relaxed text-ink-500">
        One <code className="font-mono text-ink-700">.zip</code> file of your whole notes folder,
        saved wherever you choose — every note, picture, voice note and file, in the folders they
        are in now. Keep it as a backup, or take it to another app: unzip it and the notes are the
        same ordinary files.
      </p>

      <div className="mt-3 rounded-xl px-3.5 py-3 ring-1 ring-ink-300/20">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-400">
          What goes in
        </p>
        <ul className="mt-1.5 flex flex-col gap-1 text-[12px] leading-relaxed text-ink-600">
          <li>· Every note, exactly as it is on disk</li>
          <li>· Pictures, videos, voice notes and any other files you keep with them</li>
          <li>· Your folders and spaces, laid out as they are</li>
          <li>· The app&rsquo;s own settings for this folder, and the words of your voice notes</li>
        </ul>
        <p className="mt-2 text-[11.5px] leading-relaxed text-ink-400">
          Left out: the bin, Recovery and earlier versions of notes. Open the unzipped folder in
          Notealise and your spaces come back with their looks.
        </p>
      </div>

      <div className="mt-3 flex flex-col items-center gap-3 rounded-xl border border-dashed border-ink-300/35 px-4 py-5 text-center">
        <button
          onClick={() => void run()}
          disabled={busy}
          className="btn-edge flex items-center gap-2 rounded-lg border border-ink-300/35 bg-surface/70 px-3 py-2 text-[13px] font-medium text-ink-700 outline-none transition duration-200 hover:border-ink-300/60 hover:text-ink-900 focus-visible:ring-2 focus-visible:ring-brand-300 disabled:opacity-50"
        >
          <Icon name="export" className="h-4 w-4" />
          {busy ? (percent > 0 ? `Saving… ${num(percent)}%` : 'Saving…') : 'Save a copy of everything'}
        </button>
        <p className="text-[11px] text-ink-400">You choose where it goes. Nothing in your notes folder changes.</p>
      </div>

      {result && (
        <div className="mt-3 rounded-xl px-3.5 py-3 text-[12px] leading-relaxed ring-1 ring-ink-300/20">
          {result.ok === 'saved' && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-ink-600">
                Saved{' '}
                <span className="font-medium text-ink-800">
                  {result.path.split(/[\\/]/).pop() ?? result.path}
                </span>{' '}
                — {describeCounts(result.counts)}. {formatSize(result.bytes)}.
              </p>
              <button className="mini shrink-0" onClick={() => void window.api.revealVaultZip()}>
                {REVEAL}
              </button>
            </div>
          )}
          {result.ok === 'inside' && (
            <p className="text-ink-600">
              That place is inside your notes folder, so the copy would end up inside itself. Choose
              somewhere outside it — Documents, Downloads or a USB stick.
            </p>
          )}
          {result.ok === 'too-big' && (
            <p className="text-ink-600">
              Your notes folder is {formatSize(result.bytes)} across {plural(result.files, 'file', 'files')}
              {' '}— more than one .zip can hold (4 GB, or 65,000 files). Copy the folder itself
              instead: it&rsquo;s shown in Source folder.
            </p>
          )}
          {result.ok === 'failed' && (
            <p className="text-[#e5484d]">Couldn&rsquo;t finish: {result.reason} Nothing was saved.</p>
          )}
        </div>
      )}
    </>
  )
}
