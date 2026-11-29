"""A list item that wraps: does its second row start under its first word? (2026-11-29, editor/listHang.ts)
    WORK=<build dir> python3 run_list_hang.py <port> <folder for screenshots>
Bullets, numbers (1. and 10.), checkboxes, three nesting levels, a list in a toggle, and a plain paragraph
(must not move), on dark + Lined; then a bullet typed live. PASS = every wrapped line within 1px."""
import json, os, sys, time
from pathlib import Path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab
from playwright.sync_api import sync_playwright

PORT = int(sys.argv[1])
SHOTS = Path(sys.argv[2])
SHOTS.mkdir(parents=True, exist_ok=True)
W = lab.WORK
vault = W / 'vault'
lab.seed_vault(vault, spaces=('Notes',), folders=1, notes=1, lines=10,
               extra=None)
s = json.loads((vault / '.mdnotes/settings.json').read_text())
s['spaces'] = [{'folder': 'Notes', 'theme': 'dark', 'pageLook': 'lined'}]
(vault / '.mdnotes/settings.json').write_text(json.dumps(s))
NOTE = """# Bullets

- young and ambitious
- being professional and charasmatic at the same time in his content
- polished and well crafted unique fonts, editing styles and not too much on 'trends' just creating his own mini-series etc
- real and actually authentic (doesn't say he's doing things when he's not) and a few more words so it wraps here too

1. a numbered item that is long enough to run onto a second line in this window, and then some more words
10. a two-digit numbered item that is long enough to run onto a second line in this window, and more words

- [ ] a checkbox item that is long enough to run onto a second line in this window, and then some more
- [x] a ticked item that is long enough to run onto a second line in this window, and then some more words

- parent item
  - a nested item that is long enough to run onto a second line in this window, and then more words here
    - a third level item that is long enough to run onto a second line in this window, and more words

A plain paragraph that is long enough to run onto a second line in this window, to show nothing else moved at all.

<details open><summary>A toggle</summary>

- a list item inside a toggle that is long enough to run onto a second line in this window, more words

</details>
"""
(vault / 'Notes' / 'Bullets.md').write_text(NOTE)
ud = W / 'ud'
lab.profile(ud, vault)
os.environ.setdefault('LAB_SIZE', '1000x900')
proc, _ = lab.launch(ud, PORT, W / 'app.log')

MEASURE = r"""() => {
  const out = []
  for (const line of document.querySelectorAll('.cm-content > .cm-line')) {
    const txt = line.textContent
    if (!/long enough|young|real and|polished/.test(txt)) continue
    const rects = []
    const tw = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    let t
    while ((t = tw.nextNode())) {
      if (t.parentElement.closest('.cm-bullet,.cm-task')) continue
      const r = document.createRange(); r.selectNodeContents(t)
      rects.push(...[...r.getClientRects()].filter(x => x.width > 0))
    }
    const tops = [...new Set(rects.map(x => Math.round(x.top)))].sort((a,b)=>a-b)
    const rowLeft = (t) => Math.min(...rects.filter(x => Math.round(x.top) === t).map(x => x.left))
    // first visible word character, outside the bullet / checkbox drawings
    let body = null
    const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    let n
    while ((n = walk.nextNode())) {
      if (n.parentElement.closest('.cm-bullet,.cm-task')) continue
      const i = n.data.search(/[^\s\-\*\d\.\[\]]/)
      if (i < 0) continue
      const c = document.createRange(); c.setStart(n, i); c.setEnd(n, i + 1)
      body = c.getBoundingClientRect().left; break
    }
    const lr = line.getBoundingClientRect()
    out.push({ text: txt.slice(0, 28), hang: line.classList.contains('cm-hang'),
      rows: tops.length, firstRowStart: Math.round(rowLeft(tops[0]) - lr.left),
      words: body == null ? null : +(body - lr.left).toFixed(1),
      secondRow: tops.length > 1 ? +(rowLeft(tops[1]) - lr.left).toFixed(1) : null })
  }
  return out
}"""

try:
    with sync_playwright() as p:
        b, page = lab.connect(p, PORT)
        page.emulate_media(color_scheme='dark', reduced_motion='reduce')
        time.sleep(2)
        lab.open_note(page, None, 'Bullets', settle=1.5)
        rows = page.evaluate(MEASURE)
        bad = 0
        for r in rows:
            ok = (r['rows'] == 1 and r['text'].startswith('• young')) or r['secondRow'] is not None and r['words'] is not None and abs(r['secondRow'] - r['words']) <= 1.0
            plain = r['text'].startswith('A plain')
            if plain:
                ok = r['secondRow'] == r['firstRowStart']
            bad += not ok
            print(('PASS' if ok else 'FAIL'), r)
        print(f'checked {len(rows)} lines, {bad} failed')
        page.screenshot(path=str(SHOTS / 'after.png'))
        # typing a new bullet at the end of the first list: it hangs as soon as it wraps
        page.locator('.cm-line', has_text='real and actually').click()
        page.keyboard.press('End')
        page.keyboard.press('Enter')
        page.keyboard.type('a brand new bullet typed now that keeps going long enough to run onto a second line in this window')
        time.sleep(0.6)
        typed = [r for r in page.evaluate(MEASURE) if r['text'].startswith('•a brand') or 'brand new' in r['text']]
        print('typed:', typed)
        page.screenshot(path=str(SHOTS / 'typed.png'))
        crashed = 'CodeMirror plugin crashed' in (W / 'app.log').read_text()
        print('plugin crash in log:', crashed)
        b.close()
finally:
    lab.stop(proc)
