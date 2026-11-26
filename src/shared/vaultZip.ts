// Settings → Data → Save a copy: one .zip of the whole notes folder, saved where
// the person chooses (the "easy way out" half of docs/plans/seamless-importing.md).
// The shapes main and the page share. See main/vaultZip.ts.

/** What went into the .zip, counted as the person thinks of it. */
export interface VaultZipCounts {
  notes: number
  pictures: number
  voiceNotes: number
  videos: number
  /** everything else they put in the folder: PDFs, Word files, … */
  otherFiles: number
  /** their own folders — the app's hidden folder is not counted */
  folders: number
}

export type VaultZipResult =
  | { ok: 'saved'; path: string; bytes: number; counts: VaultZipCounts }
  | { ok: 'cancelled' }
  /** the place chosen is inside the notes folder itself */
  | { ok: 'inside' }
  /** over what one .zip can hold (4 GB, or 65,000 files) */
  | { ok: 'too-big'; bytes: number; files: number }
  | { ok: 'failed'; reason: string }

/** Pushed while the .zip is written: how far through, 0–100. */
export interface VaultZipProgress {
  percent: number
}
