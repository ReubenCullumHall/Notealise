import type { MarkdownConfig } from '@lezer/markdown'

// A lone `-` typed under a line of text starts a bullet — it does not turn the
// line above into a heading.
//
// Plain Markdown has an old rule (a "setext" heading): a line of text with a
// line of `-` under it is a level-2 heading, and ONE dash counts. So typing
// "These factors:", Enter, "-" made "These factors:" jump to heading size the
// moment the dash went in, and it stayed that way after the space too (an empty
// bullet may not break into a paragraph, so the dash kept its heading meaning).
// Backspacing an empty bullet back to its dash did it again. Reported by Reuben
// 2026-11-29 while taking real notes.
//
// This ends the paragraph at a line that is just one dash (spaces after it
// allowed), so the line is read as the bullet it is about to become. `---` and
// `===` under text keep their old meaning.
export const loneDashIsBullet: MarkdownConfig = {
  parseBlock: [
    {
      name: 'LoneDashBullet',
      endLeaf: (_cx, line) => line.next === 45 /* - */ && /^-[ \t]*$/.test(line.text.slice(line.pos))
    }
  ]
}
