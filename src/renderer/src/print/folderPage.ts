import { baseName, titleOf, type NoteRef } from '../../../shared/links'
import { jumpFor, sectionIds, type FolderPlan } from './folder'
import { startsWithTitle } from './noteHtml'
import { buildBody, type Jumps, type PreparedNote } from './page'

// A whole folder as one page for the Save as window (print/folder.ts says what goes in
// and why). Each note is drawn by the same code as a single note's page (`buildBody`),
// in its own section: its name on top (unless it already opens with it), a new sheet of
// paper for each one (`.folder-note` in printCss), and links between them as jumps.

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * `read` gives a note's text (the open copy if it has one); a note it can't read is
 * left out and named in `folder.unread`. `vault` is every note and folder, so a link
 * lands where the app would take it.
 */
export async function prepareFolder(
  folderPath: string,
  plan: FolderPlan,
  read: (path: string) => Promise<string>,
  vault: NoteRef[]
): Promise<PreparedNote> {
  const texts: { path: string; text: string }[] = []
  const unread: string[] = []
  for (const p of plan.notes) {
    try {
      texts.push({ path: p, text: await read(p) })
    } catch {
      unread.push(titleOf(p))
    }
  }
  if (!texts.length) throw new Error('nothing could be read')

  // Ids only for the notes really in the page, so a link to one left out stays words.
  const ids = sectionIds(texts.map((t) => t.path))
  const jump: Jumps = {
    wiki: (inner, from) => jumpFor(inner, from, vault, ids),
    file: (rel) => ids.get(rel.toLowerCase()) ?? null
  }
  // One note at a time: each puts its pictures into the page, and a folder of photo-heavy
  // notes all at once would hold every picture in memory together.
  let body = ''
  for (const { path, text } of texts) {
    const title = titleOf(path)
    const head = startsWithTitle(text, title) ? '' : `<h1 class="note-title">${esc(title)}</h1>`
    body += `<section class="folder-note" id="${ids.get(path.toLowerCase())}">${head}${await buildBody(text, path, jump)}</section>`
  }
  return {
    title: baseName(folderPath),
    body,
    hasStandIns: body.includes('class="media-note"'),
    folder: { notes: texts.length, unread, otherFiles: plan.otherFiles }
  }
}
