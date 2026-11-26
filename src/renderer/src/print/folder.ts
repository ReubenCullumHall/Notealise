import type { TreeNode } from '../../../shared/types'
import type { Workspace } from '../../../shared/workspace'
import { resolveLink, scanLinks, type NoteRef } from '../../../shared/links'
import { isArchived, sortSiblings } from '../organise/model'

// Save as… / Print… for a whole folder (Reuben, 2026-11-26): every note in it, as ONE
// PDF or ONE web page — in the sidebar's order, each starting on a new page under its
// name, with [[links]] between them turned into jumps within the file. Pure, so it is
// unit-tested; print/folderPage.ts draws the page from it with the note's own code.

/** The notes a folder's page holds, in the order the sidebar lists them. */
export interface FolderPlan {
  /** vault paths of the notes, in order */
  notes: string[]
  /** PDFs, Word files and the like in the folder: listed in the sidebar, not notes */
  otherFiles: number
}

/**
 * Walk a folder as the sidebar draws it: each level in `sortSiblings` order (folders
 * above notes unless the space mixes them), and a folder inside it read where it sits,
 * its notes in place, when `inside` is on. A note pinned in the folder is in it here,
 * though the sidebar lifts it into Pinned. Something archived in place is left out, as
 * the sidebar leaves it out — unless the folder you picked is itself archived.
 */
export function folderPlan(folder: TreeNode, ws: Workspace, freeArrange: boolean, inside: boolean): FolderPlan {
  const notes: string[] = []
  let otherFiles = 0
  const keepArchived = isArchived(ws, folder.path)
  const walk = (node: TreeNode): void => {
    for (const n of sortSiblings(node.children ?? [], ws, freeArrange)) {
      if (!keepArchived && isArchived(ws, n.path)) continue
      if (n.type === 'dir') {
        if (inside) walk(n)
      } else if (n.type === 'file' && /\.md$/i.test(n.path)) notes.push(n.path)
      else otherFiles++
    }
  }
  walk(folder)
  return { notes, otherFiles }
}

/** The id of each note's place in the page, by its path. */
export function sectionIds(notes: string[]): Map<string, string> {
  return new Map(notes.map((p, i) => [p.toLowerCase(), `nl-note-${i + 1}`]))
}

/**
 * Where `[[inner]]`, written in `fromPath`, lands in the page: the id of the note the
 * app would open for it, when that note is in the page; null when it isn't (it stays
 * plain words, as in a single note's page). Resolved against the WHOLE vault, so a
 * link the app sends to a note outside the folder is never pulled onto a namesake in
 * it. A link to a heading or block jumps to the start of its note.
 */
export function jumpFor(inner: string, fromPath: string, vault: NoteRef[], ids: Map<string, string>): string | null {
  const link = scanLinks(`[[${inner}]]`)[0]
  if (!link) return null
  const r = resolveLink(link, vault, fromPath)
  if (r.kind === 'self') return ids.get(fromPath.toLowerCase()) ?? null
  if (r.kind !== 'note' || r.isDir) return null
  return ids.get(r.path.toLowerCase()) ?? null
}
