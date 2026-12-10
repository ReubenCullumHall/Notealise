import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Help → Keyboard Shortcuts (renderer/src/shortcutList.ts) must not promise a
 *  key the app doesn't answer. These read the places each key is really bound.
 *  It lives in `src/main/` because this is the half where reading files is legal
 *  (as noNulInSource.test.ts does). If one fails, a key moved: change the list
 *  and this test together. */

const src = (...rel: string[]): string => readFileSync(join('src', ...rel), 'utf8')

describe('Keyboard shortcuts list matches the keys the app answers', () => {
  const list = src('renderer', 'src', 'shortcutList.ts')

  it('the menu binds the keys the list names for it', () => {
    const menu = src('main', 'menu.ts')
    for (const acc of [
      "'CommandOrControl+N'",
      "'CommandOrControl+Shift+N'",
      "'CommandOrControl+P'",
      "'CommandOrControl+Shift+A'",
      "'CommandOrControl+Shift+T'",
      "'CommandOrControl+Shift+O'",
      "'CommandOrControl+Shift+/'",
      "'CommandOrControl+S'",
      "'CommandOrControl+\\\\'",
      "'Shift+CommandOrControl+W'",
      "'Alt+Left'",
      "'Alt+Right'",
      "'Ctrl+Command+Left'",
      "'Ctrl+Command+Right'"
    ])
      expect(menu, acc).toContain(acc)
    // ...and the list says so
    for (const keys of ["['Mod', 'Shift', 'T']", "['Mod', 'Shift', 'O']", "['Mod', 'Shift', '/']", "['Alt', '←']", "['Ctrl', 'Mod', '←']"])
      expect(list, keys).toContain(keys)
  })

  it('the editor binds the writing keys the list names', () => {
    const ext = src('renderer', 'src', 'editor', 'extensions.ts')
    for (const key of ["'Mod-b'", "'Mod-i'", "'Mod-u'", "'Mod-Shift-x'", "'Mod-Shift-l'", "'Mod-Shift-h'", 'defaultKeymap', 'historyKeymap', 'searchKeymap'])
      expect(ext, key).toContain(key)
    expect(src('renderer', 'src', 'editor', 'toggleList.ts')).toContain("key: 'Mod-Enter'")
  })

  it('the tab keys the list names are the ones App.tsx answers', () => {
    const app = src('renderer', 'src', 'App.tsx')
    expect(app).toContain("e.key === 'Tab' && e.ctrlKey")
    expect(app).toContain('/^[1-9]$/.test(e.key)')
    expect(app).toContain("e.key === 'w' || e.key === 'W'")
    expect(app).toContain('e.button !== 3 && e.button !== 4')
  })
})
