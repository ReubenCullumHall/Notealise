// Keyboard shortcuts (Help → Keyboard Shortcuts, Cmd/Ctrl+Shift+/): every key the
// app answers, in one list you can search. Pure, so it is tested on its own
// (shortcutList.test.ts) — including that each key named here really is bound
// where it says (the test reads main/menu.ts and the editor's keymap).
//
// A key is written once in a neutral form and drawn for the computer you are on:
// `Mod` is ⌘ on a Mac and Ctrl elsewhere, `Alt` is ⌥ / Alt, and so on. Where the
// two computers use different keys for the same thing (Back and Forward, full
// screen, redo), the entry says so with `mac`.
//
// ADDING A SHORTCUT ANYWHERE IN THE APP? Add it here too, or nobody finds it —
// "a keystroke nothing on screen ever mentions is a keystroke nobody finds"
// (main/menu.ts).

export type ShortcutGroup = 'Notes and tabs' | 'Moving around' | 'Writing' | 'Finding' | 'Window' | 'With the mouse'

export const GROUPS: ShortcutGroup[] = ['Notes and tabs', 'Moving around', 'Writing', 'Finding', 'Window', 'With the mouse']

export interface Shortcut {
  /** what it does, as a person would say it */
  does: string
  group: ShortcutGroup
  /** one or more ways to do it; each is a list of keys pressed together */
  keys: string[][]
  /** the Mac's keys, where they differ */
  mac?: string[][]
  /** extra words a search should find it by */
  also?: string
}

export const SHORTCUTS: Shortcut[] = [
  // --- Notes and tabs
  { does: 'New note', group: 'Notes and tabs', keys: [['Mod', 'N']], also: 'make create' },
  { does: 'New folder', group: 'Notes and tabs', keys: [['Mod', 'Shift', 'N']], also: 'make create' },
  { does: 'Go to a note', group: 'Notes and tabs', keys: [['Mod', 'P']], also: 'open find jump search quick' },
  { does: 'Close the tab', group: 'Notes and tabs', keys: [['Mod', 'W']] },
  { does: 'Reopen the tab you closed', group: 'Notes and tabs', keys: [['Mod', 'Shift', 'T']], also: 'undo close closed restore' },
  { does: 'Next tab', group: 'Notes and tabs', keys: [['Ctrl', 'Tab'], ['Mod', 'Alt', '→']], also: 'switch cycle' },
  { does: 'Previous tab', group: 'Notes and tabs', keys: [['Ctrl', 'Shift', 'Tab'], ['Mod', 'Alt', '←']], also: 'switch cycle' },
  { does: 'Go to tab 1 to 9', group: 'Notes and tabs', keys: [['Mod', '1…9']], also: 'number' },
  { does: 'Move the note to the archive', group: 'Notes and tabs', keys: [['Mod', 'Shift', 'A']], also: 'put away' },

  // --- Moving around
  {
    does: 'Back to the note you were on',
    group: 'Moving around',
    keys: [['Alt', '←']],
    mac: [['Ctrl', 'Mod', '←']],
    also: 'previous history return'
  },
  { does: 'Forward again', group: 'Moving around', keys: [['Alt', '→']], mac: [['Ctrl', 'Mod', '→']], also: 'next history' },
  { does: 'Go to a heading in this note', group: 'Moving around', keys: [['Mod', 'Shift', 'O']], also: 'outline contents section jump' },
  { does: 'Next space', group: 'Moving around', keys: [['Mod', 'Alt', 'Shift', '→']], also: 'switch swipe' },
  { does: 'Previous space', group: 'Moving around', keys: [['Mod', 'Alt', 'Shift', '←']], also: 'switch swipe' },

  // --- Writing
  { does: 'Bold', group: 'Writing', keys: [['Mod', 'B']], also: 'format' },
  { does: 'Italic', group: 'Writing', keys: [['Mod', 'I']], also: 'format slanted' },
  { does: 'Underline', group: 'Writing', keys: [['Mod', 'U']], also: 'format' },
  { does: 'Strikethrough', group: 'Writing', keys: [['Mod', 'Shift', 'X']], also: 'format cross out' },
  { does: 'Highlight', group: 'Writing', keys: [['Mod', 'Shift', 'H']], also: 'colour color format' },
  { does: 'Formula', group: 'Writing', keys: [['Mod', 'Shift', 'L']], also: 'maths math latex equation' },
  { does: 'Undo', group: 'Writing', keys: [['Mod', 'Z']] },
  { does: 'Redo', group: 'Writing', keys: [['Ctrl', 'Y'], ['Ctrl', 'Shift', 'Z']], mac: [['Mod', 'Shift', 'Z']] },
  { does: 'Move a line up or down', group: 'Writing', keys: [['Alt', '↑'], ['Alt', '↓']], also: 'reorder' },
  { does: 'Indent or outdent a list line', group: 'Writing', keys: [['Tab'], ['Shift', 'Tab']], also: 'nest bullet' },
  { does: 'Open or close a toggle', group: 'Writing', keys: [['Mod', 'Enter']], also: 'fold collapse expand' },
  { does: 'Add a block — list, table, voice note…', group: 'Writing', keys: [['/']], also: 'slash insert command menu' },
  { does: 'Link to another note', group: 'Writing', keys: [['[', '[']], also: 'wiki link' },

  // --- Finding
  { does: 'Find in this note', group: 'Finding', keys: [['Mod', 'F']], also: 'search replace' },
  { does: 'Next match', group: 'Finding', keys: [['Mod', 'G'], ['F3']], also: 'find' },
  { does: 'Previous match', group: 'Finding', keys: [['Mod', 'Shift', 'G'], ['Shift', 'F3']], also: 'find' },

  // --- Window
  { does: 'Show or hide the sidebar', group: 'Window', keys: [['Mod', 'S']], also: 'collapse panel' },
  { does: 'Split the screen', group: 'Window', keys: [['Mod', '\\']], also: 'side by side column' },
  { does: 'Bigger or smaller', group: 'Window', keys: [['Mod', '+'], ['Mod', '−']], also: 'zoom size text' },
  { does: 'Back to normal size', group: 'Window', keys: [['Mod', '0']], also: 'zoom reset' },
  { does: 'Full screen', group: 'Window', keys: [['F11']], mac: [['Ctrl', 'Mod', 'F']] },
  { does: 'Keyboard shortcuts — this list', group: 'Window', keys: [['Mod', 'Shift', '/']], also: 'help keys' },
  { does: 'Close the window', group: 'Window', keys: [['Mod', 'Shift', 'W']] },

  // --- With the mouse
  { does: 'Open in a new tab', group: 'With the mouse', keys: [['Mod', 'Click']], also: 'link note' },
  { does: 'Open beside the note you are in', group: 'With the mouse', keys: [['Alt', 'Click']], also: 'link split' },
  { does: 'Pick several blocks or notes', group: 'With the mouse', keys: [['Mod', 'Click'], ['Shift', 'Click']], also: 'select' },
  { does: 'Back and forward', group: 'With the mouse', keys: [["Mouse's back button"], ["Mouse's forward button"]], also: 'history' }
]

const MAC_NAMES: Record<string, string> = { Mod: '⌘', Alt: '⌥', Shift: '⇧', Ctrl: '⌃', Enter: '↩', Tab: '⇥' }
const PC_NAMES: Record<string, string> = { Mod: 'Ctrl' }

/** A key as it is printed on the keyboard you have. */
export const keyName = (key: string, mac: boolean): string => (mac ? MAC_NAMES[key] : PC_NAMES[key]) ?? key

/** The keys for a shortcut on this computer. */
export const keysFor = (s: Shortcut, mac: boolean): string[][] =>
  (mac && s.mac ? s.mac : s.keys).map((combo) => combo.map((k) => keyName(k, mac)))

const fold = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

/** The names people say out loud for the Mac's symbols, so "cmd" finds ⌘. */
const SPOKEN: Record<string, string[]> = {
  '⌘': ['cmd', 'command'],
  '⌥': ['option', 'alt'],
  '⌃': ['ctrl', 'control'],
  '⇧': ['shift'],
  '↩': ['enter', 'return'],
  '⇥': ['tab']
}

/** The shortcuts matching what was typed. Every word has to be found: as a whole
 *  key ("ctrl shift t" finds Ctrl+Shift+T and nothing else — a single letter
 *  only ever means a key), or, from two letters on, anywhere in what it does or
 *  its extra words. Nothing typed: all of them. */
export function findShortcuts(query: string, mac: boolean, list: Shortcut[] = SHORTCUTS): Shortcut[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return list
  return list.filter((s) => {
    const keys = new Set<string>()
    for (const k of keysFor(s, mac).flat()) {
      keys.add(fold(k))
      for (const name of SPOKEN[k] ?? []) keys.add(name)
    }
    const text = fold(`${s.does} ${s.also ?? ''} ${s.group}`)
    return words.every((w) => keys.has(w) || (w.length > 1 && text.includes(w)))
  })
}
