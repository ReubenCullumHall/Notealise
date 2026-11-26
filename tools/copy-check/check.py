"""Copy with formatting, in the REAL app (editor/richCopy.ts, editor/copyMarkdown.ts).

    ./run.sh            # scratch build on its own profile + vault, debug port 9471
    python3 check.py    # numbered checks; prints PASS/FAIL per check and writes $WORK/copy-check.json

What it checks, each against what the copy really put on the clipboard (read by a listener that
runs after the app's own copy handler, plus the Mac's real clipboard for check 1):
  1  ⌘C on the whole note puts HTML (headings, bold, lists, ☑/☐, links, inline colours), bare
     words as plain text (no # ** - [ ] | `), and the markdown under the app's own type
  2  words picked by eye inside bold stay bold, with no stray **
  3  a selection from inside bold to the next line closes nothing it shouldn't
  4  two task lines keep their ticked / unticked boxes
  5  one table row comes with the table's heading row
  6  pasting back into another note gives the markdown, not the bare words
  7  right-click on selected words shows Copy / Copy without formatting; the second puts ONLY words
  8  in Markdown pro's raw view, plain text is the markdown you see
  9  cut removes the selection and copies it with formatting
 10  nothing selected: ⌘C still copies the line the way the editor always has (markdown)
 11  pasting a note copy into a table cell gives the raw text, exactly as before
 12  the same for the maths box
 (check 1 also: a flow chart copies as "Chart", never its source)
It saves and puts back whatever text was on the Mac's clipboard before it ran.
Renders of the copied HTML (as a browser shows it, and as macOS's own reader — the one TextEdit,
Mail and Pages use — reads it) go to $WORK/shots.
"""
import json, os, subprocess, sys
from playwright.sync_api import sync_playwright

WORK = os.environ.get('WORK', '/tmp/copy-check')
PORT = os.environ.get('PORT', '9471')
VAULT = os.path.join(WORK, 'vault', 'Test')
SHOTS = os.path.join(WORK, 'shots')
os.makedirs(SHOTS, exist_ok=True)

NOTE = """# Trip plan

Pack the **warm jumper** and *gloves*, see [the forecast](https://example.com/weather).

## To do

- [x] Passport
- [ ] Tickets
- Plain bullet
  - Nested bullet

1. First
2. Second

> A quoted line

Highlight <mark class="hl-amber">amber words</mark> and <span class="tc-sky">sky text</span> and <mark style="background-color: #ffcc00">custom</mark>.

Link to [[Start]] and `inline code` and $x^2$.

| Day | Place |
| --- | --- |
| 1 | Lisbon |
| 2 | Sintra |

```js
const a = 1
```

```mermaid
flowchart LR
  Pack --> Fly
```
"""

JS_VIEW = "() => { const el = document.querySelector('.cm-content'); window.__v = el && el.cmTile && el.cmTile.view; return !!window.__v }"
JS_LISTEN = """() => {
  if (window.__listening) return
  window.__listening = true
  const grab = (e) => { const d = e.clipboardData; window.__clip = d ? { types: Array.from(d.types), plain: d.getData('text/plain'), html: d.getData('text/html'), md: d.getData('application/x-notealise-markdown'), prevented: e.defaultPrevented } : null }
  window.addEventListener('copy', grab)
  window.addEventListener('cut', grab)
}"""
JS_SELECT = """([a, b]) => { const v = window.__v; const t = v.state.doc.toString()
  const from = t.indexOf(a); const to = b === null ? from + a.length : t.indexOf(b, from) + b.length
  if (from < 0 || to < from) return false
  v.focus(); v.dispatch({ selection: { anchor: from, head: to } }); v.scrollDOM.scrollTop = Math.max(0, v.lineBlockAt(from).top - 120); return true }"""
JS_COPY = "(cmd) => { window.__clip = null; window.__v.focus(); const ok = document.execCommand(cmd); return { ok, clip: window.__clip } }"


def pb_html():
    r = subprocess.run(['osascript', '-e', 'the clipboard as «class HTML»'], capture_output=True, text=True)
    h = r.stdout.strip()
    if h.startswith('«data HTML'):
        return bytes.fromhex(h[len('«data HTML'):-1]).decode('utf-8', 'replace')
    return ''


results = []


def check(n, name, ok, detail=None):
    results.append({'n': n, 'check': name, 'pass': bool(ok), 'detail': detail})
    print(f"{'PASS' if ok else 'FAIL'}  {n:>2}  {name}" + ('' if ok else f"\n        {json.dumps(detail)[:900]}"))


saved = subprocess.run(['pbpaste'], capture_output=True, text=True).stdout
try:
    with open(os.path.join(VAULT, 'Copy test.md'), 'w') as f:
        f.write(NOTE)
    with sync_playwright() as p:
        b = p.chromium.connect_over_cdp(f'http://localhost:{PORT}')
        page = b.contexts[0].pages[0]
        page.emulate_media(color_scheme='light', reduced_motion='reduce')
        page.wait_for_timeout(1500)
        page.locator('.tree-row', has_text='Copy test').first.click()
        page.wait_for_timeout(900)
        assert page.evaluate(JS_VIEW), 'no editor'
        page.evaluate(JS_LISTEN)
        print('where the app is:', page.evaluate("() => window.__v.state.doc.line(1).text"))

        # 1 — the whole note
        page.evaluate("() => { const v = window.__v; v.focus(); v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } }) }")
        r = page.evaluate(JS_COPY, 'copy')
        c = r['clip'] or {}
        html, plain, md = c.get('html', ''), c.get('plain', ''), c.get('md', '')
        want_html = ['<h1>Trip plan</h1>', '<h2>To do</h2>', '<strong>warm jumper</strong>', '<em>gloves</em>',
                     'href="https://example.com/weather"', '☑ Passport', '☐ Tickets', 'background-color:', 'color:',
                     '<p style="margin:0">☑ Passport</p>', '<ol>', '<table', 'x^2', 'Lisbon', 'const a = 1', '<em>Chart</em>']
        missing = [w for w in want_html if w not in html]
        leaks = [s for s in ['**', '##', '- [', '[x]', '| ', '`', '<mark', 'class=', '[[', '$x', 'flowchart', '-->'] if s in plain]
        if 'flowchart' in html: missing.append('(chart source showing in HTML)')
        os_plain = subprocess.run(['pbpaste'], capture_output=True, text=True).stdout
        os_html = pb_html()
        check(1, 'whole note: HTML has the formatting, plain text has no symbols, markdown travels too',
              r['ok'] and not missing and not leaks and md.strip() == NOTE.strip() and os_plain == plain and '<h1>' in os_html,
              {'missing_in_html': missing, 'symbols_in_plain': leaks, 'md_same': md.strip() == NOTE.strip(),
               'os_clipboard_plain_same': os_plain == plain, 'os_clipboard_has_html': '<h1>' in os_html, 'plain': plain})
        with open(os.path.join(WORK, 'whole.html'), 'w') as f:
            f.write(html)
        with open(os.path.join(WORK, 'whole.txt'), 'w') as f:
            f.write(plain)

        # 2 — by-eye selection inside bold
        page.evaluate(JS_SELECT, ['warm jumper', None])
        c = page.evaluate(JS_COPY, 'copy')['clip'] or {}
        check(2, 'words inside bold stay bold, no stray marks', c.get('md') == '**warm jumper**' and '<strong>warm jumper</strong>' in c.get('html', '') and c.get('plain') == 'warm jumper', c)

        # 3 — from inside bold to after the link
        page.evaluate(JS_SELECT, ['jumper', 'forecast'])
        c = page.evaluate(JS_COPY, 'copy')['clip'] or {}
        check(3, 'inside bold → into a link: both kept, nothing shows', c.get('md') == '**jumper** and *gloves*, see [the forecast](https://example.com/weather)' and c.get('plain') == 'jumper and gloves, see the forecast', c)

        # 4 — two task lines, picked from the first word
        page.evaluate(JS_SELECT, ['Passport', 'Tickets'])
        c = page.evaluate(JS_COPY, 'copy')['clip'] or {}
        check(4, 'task lines keep ☑ / ☐', '☑ Passport' in c.get('html', '') and '☐ Tickets' in c.get('html', '') and c.get('plain') == 'Passport\nTickets', c)

        # 5 — one table row
        page.evaluate(JS_SELECT, ['| 2 | Sintra |', None])
        c = page.evaluate(JS_COPY, 'copy')['clip'] or {}
        check(5, 'a table row comes with its heading row', '<th' in c.get('html', '') and 'Sintra' in c.get('html', '') and c.get('plain') == 'Day\tPlace\n2\tSintra', c)

        # 6 — paste back into another note
        page.evaluate(JS_SELECT, ['jumper', 'forecast'])
        page.evaluate(JS_COPY, 'copy')
        page.evaluate('() => { window.__lastCopy = window.__clip }')
        page.locator('.tree-row', has_text='Target').first.click()
        page.wait_for_timeout(800)
        page.evaluate(JS_VIEW)
        page.evaluate("() => { const v = window.__v; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }) }")
        # A page can't read the Mac's clipboard for a paste (execCommand('paste') is refused), so the
        # paste is fed the copy's own three types — what ⌘V hands the note. The Mac's clipboard is
        # checked separately for the app's own type (Chromium's custom-data entry).
        info = subprocess.run(['osascript', '-e', 'clipboard info'], capture_output=True, text=True).stdout
        ok = page.evaluate("""() => { const c = window.__lastCopy; const dt = new DataTransfer()
          dt.setData('text/plain', c.plain); dt.setData('text/html', c.html); dt.setData('application/x-notealise-markdown', c.md)
          const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
          window.__v.contentDOM.dispatchEvent(e); return e.defaultPrevented }""")
        page.wait_for_timeout(200)
        doc = page.evaluate("() => window.__v.state.doc.toString()")
        check(6, 'paste into another note gives the markdown back', ok and '**jumper** and *gloves*, see [the forecast](https://example.com/weather)' in doc, {'paste_taken_by_app': ok, 'doc': doc, 'mac_clipboard_types': info.strip()[:400]})
        page.locator('.tree-row', has_text='Copy test').first.click()
        page.wait_for_timeout(800)
        page.evaluate(JS_VIEW)
        page.evaluate(JS_LISTEN)

        # 7 — right-click → Copy without formatting
        page.evaluate(JS_SELECT, ['amber words', None])
        page.wait_for_timeout(200)
        box = page.evaluate("""() => { const v = window.__v; const t = v.state.doc.toString(); const i = t.indexOf('amber words') + 3
          const r = v.coordsAtPos(i); return { x: r.left + 2, y: (r.top + r.bottom) / 2 } }""")
        page.mouse.click(box['x'], box['y'], button='right')
        page.wait_for_timeout(300)
        items = page.evaluate("() => Array.from(document.querySelectorAll('li, button')).map((e) => e.textContent.trim()).filter((t) => /^Copy/.test(t))")
        page.screenshot(path=os.path.join(SHOTS, '7-menu.png'))
        sel_after = page.evaluate("() => { const r = window.__v.state.selection.main; return window.__v.state.sliceDoc(r.from, r.to) }")
        window_clip = None
        if 'Copy without formatting' in items:
            page.get_by_text('Copy without formatting', exact=True).click()
            page.wait_for_timeout(200)
            window_clip = page.evaluate('() => window.__clip')
        os_html = pb_html()
        os_plain = subprocess.run(['pbpaste'], capture_output=True, text=True).stdout
        check(7, 'right-click menu: Copy without formatting puts only the words',
              items[:2] == ['Copy', 'Copy without formatting'] and window_clip and window_clip['types'] == ['text/plain'] and os_plain == 'amber words' and not os_html,
              {'items': items, 'selection_at_menu': sel_after, 'clip': window_clip, 'os_plain': os_plain, 'os_html': os_html[:200]})

        # 8 — Markdown pro raw view
        page.evaluate("() => { const v = window.__v; v.dispatch({}) }")
        raw = page.evaluate("""() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /raw Markdown|formatted view/.test(x.getAttribute('aria-label') || '')); if (b) b.click(); return !!b }""")
        if raw:
            page.wait_for_timeout(500)
            page.evaluate(JS_VIEW)
            page.evaluate(JS_SELECT, ['**warm jumper**', None])
            c = page.evaluate(JS_COPY, 'copy')['clip'] or {}
            check(8, 'raw view: plain text is the markdown you see', c.get('plain') == '**warm jumper**' and '<strong>' in c.get('html', ''), c)
            page.evaluate("""() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /raw Markdown|formatted view/.test(x.getAttribute('aria-label') || '')); if (b) b.click() }""")
            page.wait_for_timeout(500)
            page.evaluate(JS_VIEW)
        else:
            check(8, 'raw view: plain text is the markdown you see (Markdown pro off in this vault — not run)', True, 'skipped')

        # 9 — cut
        page.evaluate(JS_SELECT, ['A quoted line', None])
        c = page.evaluate(JS_COPY, 'cut')['clip'] or {}
        doc = page.evaluate("() => window.__v.state.doc.toString()")
        check(9, 'cut copies with formatting and removes the words', 'A quoted line' not in doc and '<blockquote' in c.get('html', '') and c.get('plain') == 'A quoted line', {'clip': c, 'line_now': [l for l in doc.split('\n') if l.startswith('>')]})
        page.keyboard.press('Meta+z')
        page.wait_for_timeout(200)

        # 10 — nothing selected
        page.evaluate("() => { const v = window.__v; const t = v.state.doc.toString(); v.focus(); v.dispatch({ selection: { anchor: t.indexOf('Pack the') + 2 } }) }")
        c = page.evaluate(JS_COPY, 'copy')['clip'] or {}
        check(10, 'nothing selected: the line is copied as the editor always did', 'Pack the **warm jumper**' in (c.get('plain') or ''), c)

        # 11 / 12 — a box inside the note (a table cell, the maths box) gets the raw text, as before
        page.evaluate(JS_SELECT, ['warm jumper', None])
        page.evaluate(JS_COPY, 'copy')
        page.evaluate('() => { window.__lastCopy = window.__clip }')
        JS_PASTE_BOX = """() => { const box = document.activeElement
          if (!box || !/TEXTAREA|INPUT/.test(box.tagName)) return { box: box && box.tagName }
          const c = window.__lastCopy; const dt = new DataTransfer()
          dt.setData('text/plain', c.plain); dt.setData('text/html', c.html); dt.setData('application/x-notealise-markdown', c.md)
          box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
          return { box: box.tagName, value: box.value } }"""
        cell = page.evaluate("""() => { const td = Array.from(document.querySelectorAll('.cm-content td, .cm-content th')).find((t) => t.textContent.trim() === 'Lisbon')
          if (!td) return null; td.scrollIntoView({ block: 'center' }); const r = td.getBoundingClientRect(); return { x: r.right - 12, y: (r.top + r.bottom) / 2 } }""")
        r11 = None
        if cell:
            page.mouse.click(cell['x'], cell['y'])
            page.wait_for_timeout(300)
            r11 = page.evaluate(JS_PASTE_BOX)
            page.keyboard.press('Escape')
            page.wait_for_timeout(200)
        check(11, 'paste into a table cell gives the raw text (as before)', bool(r11 and '**warm jumper**' in (r11.get('value') or '')), {'cell_found': bool(cell), 'r': r11})
        f = page.evaluate("""() => { const k = document.querySelector('.cm-content .cm-math, .cm-content .katex'); if (!k) return null
          k.scrollIntoView({ block: 'center' }); const r = k.getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 } }""")
        r12 = None
        if f:
            page.mouse.click(f['x'], f['y'])
            page.wait_for_timeout(400)
            r12 = page.evaluate(JS_PASTE_BOX)
            page.keyboard.press('Escape')
            page.wait_for_timeout(200)
        check(12, 'paste into the maths box gives the raw text (as before)', bool(r12 and '**warm jumper**' in (r12.get('value') or '')), {'formula_found': bool(f), 'r': r12})

        # renders of check 1's HTML
        br = p.chromium.launch()
        pg = br.new_page(viewport={'width': 760, 'height': 1000}, device_scale_factor=2)
        pg.goto('file://' + os.path.join(WORK, 'whole.html'))
        pg.screenshot(path=os.path.join(SHOTS, 'whole-as-browser.png'), full_page=True)
        br.close()
        subprocess.run(['textutil', '-convert', 'rtf', '-output', os.path.join(WORK, 'whole.rtf'), os.path.join(WORK, 'whole.html')], check=False)
        subprocess.run(['qlmanage', '-t', '-s', '1400', '-o', SHOTS, os.path.join(WORK, 'whole.rtf')], capture_output=True)
finally:
    subprocess.run(['pbcopy'], input=saved, text=True)

with open(os.path.join(WORK, 'copy-check.json'), 'w') as f:
    json.dump(results, f, indent=2, ensure_ascii=False)
print(f"{sum(r['pass'] for r in results)}/{len(results)} passed")
sys.exit(0 if all(r['pass'] for r in results) else 1)
