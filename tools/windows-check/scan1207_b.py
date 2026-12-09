"""Bug scan 2026-12-07, Windows pass part B: copy with formatting cut inside a block (7/8), Toggle list after a
triple-click (9), a loose note binned from another space (5), a chart's Split + Alt+click a set-aside split (14),
a pinned folder's note dropped on Pinned (15)."""
import sys, os, json, time, shutil, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from h import *
from playwright.sync_api import sync_playwright

J = os.path.join
R = Results()
SHOTS = J(SP, "shots1207"); os.makedirs(SHOTS, exist_ok=True)
only = sys.argv[1:] or ["copy", "bin", "chart", "pin"]

def vault(name, files, settings=None, workspace=None):
    root = J(SP, name); shutil.rmtree(root, ignore_errors=True)
    for rel, txt in files.items(): w(J(root, *rel.split("/")), txt)
    os.makedirs(J(root, ".mdnotes"), exist_ok=True)
    json.dump(settings or {"spaces": [{"folder": "Work"}], "activeSpaceFolder": "Work"}, open(J(root, ".mdnotes", "settings.json"), "w"))
    if workspace: json.dump(workspace, open(J(root, ".mdnotes", "workspace.json"), "w"))
    return root

def row(pg, name, scope='aside'):
    return pg.locator(f'{scope} .tree-row', has=pg.locator('.tree-title', has_text=re.compile('^' + re.escape(name) + '$'))).first
def open_row(pg, name, ctrl=False):
    row(pg, name).click(modifiers=['Control'] if ctrl else None); time.sleep(0.9)

JS_VIEW = "() => { const el = [...document.querySelectorAll('.cm-content')].pop(); window.__v = el && el.cmTile && el.cmTile.view; return !!window.__v }"
JS_LISTEN = """() => { if (window.__listening) return; window.__listening = true
  const grab = (e) => { const d = e.clipboardData; window.__clip = d ? { plain: d.getData('text/plain'), html: d.getData('text/html'), md: d.getData('application/x-notealise-markdown') } : null }
  window.addEventListener('copy', grab) }"""
JS_SELECT = """([a, b]) => { const v = window.__v; const t = v.state.doc.toString()
  const from = t.indexOf(a); const to = t.indexOf(b, from) + b.length
  if (from < 0 || to < from) return false
  v.focus(); v.dispatch({ selection: { anchor: from, head: to } }); return true }"""
DOC = "() => window.__v.state.doc.toString()"

def fresh(name, files, fn, **kw):
    root = vault("v1207-b-" + name, files, **kw)
    app = App("b" + name, root, port=9495, extra=["--mute-audio"]); app.start()
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.2)
            pg.wait_for_selector('.tree-title')
            fn(pg, root)
            R.add(f"{name}: no page errors", not app.errors, str(app.errors[:3]))
    finally:
        app.stop()

# ------------------------------------------------------------------ 7/8 copy cut inside a block; 9 toggle list
SRC = ("# Src\n\nIntro words\n\n```js\nconst a = 1\nconst b = 2\n```\n\nAfter code\n\n"
       "<details open><summary>Trip</summary>\n\nfirst line\nsecond line\n\n</details>\n\nAfter toggle\n\n"
       "Maths next\n\n$$\nx^2 + 1\n$$\n\nAfter maths\n")
def copy_case(pg, root=None):
    open_row(pg, "Src"); pg.evaluate(JS_VIEW); pg.evaluate(JS_LISTEN)
    def copy_then_paste(a, b, label, check):
        open_row(pg, "Src"); pg.evaluate(JS_VIEW)
        assert pg.evaluate(JS_SELECT, [a, b]), "select " + a
        pg.evaluate("() => { window.__clip = null }")
        pg.keyboard.press("Control+c"); time.sleep(0.4)          # real Ctrl+C through Chromium
        clip = pg.evaluate("() => window.__clip")
        # paste at the start of an empty line in Dst with real Ctrl+V (the system clipboard)
        open_row(pg, "Dst"); pg.evaluate(JS_VIEW)
        pg.evaluate("() => { const v = window.__v; const t = v.state.doc.toString(); const i = t.indexOf('PASTE HERE'); v.focus(); v.dispatch({ changes: { from: i, to: i + 10 }, selection: { anchor: i } }) }")
        pg.keyboard.press("Control+v"); time.sleep(0.6)
        doc = pg.evaluate(DOC)
        ok, why = check(doc, clip or {})
        R.add(f"{label}", ok, why if ok else (why + " | clip md=" + repr((clip or {}).get('md')) + " | doc=" + repr(doc)))
        # reset Dst
        pg.evaluate("() => { const v = window.__v; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '# Dst\\n\\nPASTE HERE\\n\\nTail text\\n' } }) }"); time.sleep(0.6)

    def fences_closed(doc, clip):
        head = doc.split("Tail text")[0]
        n = len(re.findall(r'^```', head, re.M))
        return n % 2 == 0 and "```js\nconst a = 1\nconst\n```" in doc, f"{n} fence lines before 'Tail text'"
    copy_then_paste("Intro", "const a = 1\nconst", "7 copy ending inside a code block, pasted at a line start: block closed, text under it normal", fences_closed)
    # the line under it really reads as text: no code-block class on it
    def toggle_closed(doc, clip):
        head = doc.split("Tail text")[0]
        o, c = len(re.findall(r'^<details', head, re.M)), len(re.findall(r'^</details>', head, re.M))
        return o == 1 and c == 1, f"<details> {o}, </details> {c}"
    copy_then_paste("After code", "first line\nsec", "8 copy ending inside an open toggle: one whole toggle pasted", toggle_closed)
    def maths_closed(doc, clip):
        head = doc.split("Tail text")[0]
        n = len(re.findall(r'^\$\$', head, re.M))
        return n == 2, f"{n} $$ lines"
    copy_then_paste("Maths", "x^2 +", "8 copy ending inside a $$ block: both $$ pasted", maths_closed)
    def toggle_from_inside(doc, clip):
        head = doc.split("Tail text")[0]
        o, c = len(re.findall(r'^<details', head, re.M)), len(re.findall(r'^</details>', head, re.M))
        return o == c == 1, f"<details> {o}, </details> {c}"
    copy_then_paste("second line", "After toggle", "8 copy starting inside a toggle: no lone </details>", toggle_from_inside)

    # does the pasted toggle draw as a toggle (no raw <details> text on screen)?
    open_row(pg, "Src"); pg.evaluate(JS_VIEW)
    pg.evaluate(JS_SELECT, ["After code", "first line\nsec"]); pg.keyboard.press("Control+c"); time.sleep(0.3)
    open_row(pg, "Dst"); pg.evaluate(JS_VIEW)
    pg.evaluate("() => { const v = window.__v; const t = v.state.doc.toString(); const i = t.indexOf('PASTE HERE'); v.focus(); v.dispatch({ changes: { from: i, to: i + 10 }, selection: { anchor: i } }) }")
    pg.keyboard.press("Control+v"); time.sleep(0.5)
    pg.evaluate("() => { const v = window.__v; v.dispatch({ selection: { anchor: v.state.doc.length } }) }"); time.sleep(0.5)
    shown = pg.evaluate("() => [...document.querySelectorAll('.cm-line')].map(l => l.innerText).join('|')")
    pg.screenshot(path=J(SHOTS, "b-toggle-pasted.png"))
    R.add("8 the pasted toggle shows as a toggle (no '<details' text on screen)", '<details' not in shown and '</details>' not in shown and 'Trip' in shown, shown[:300])
    pg.evaluate("() => { const v = window.__v; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '# Dst\\n\\nPASTE HERE\\n\\nTail text\\n' } }) }"); time.sleep(0.6)

    # 9 Toggle list after a triple-click
    open_row(pg, "Tog"); pg.evaluate(JS_VIEW)
    pg.locator('button[aria-label="Choose a command for this button"]').first.click(); time.sleep(0.5)
    pg.get_by_text("Toggle list", exact=True).first.click(); time.sleep(0.8)
    line = pg.locator('.cm-line', has_text='Packing').first
    line.click(click_count=3); time.sleep(0.4)
    sel = pg.evaluate("() => { const r = window.__v.state.selection.main; return [r.from, r.to, window.__v.state.sliceDoc(r.from, r.to)] }")
    btn = pg.locator('button[aria-label="Toggle list"]')
    via = "button"
    if btn.count():
        btn.first.click()
    else:
        via = "slash"
    time.sleep(0.8)
    doc = pg.evaluate(DOC)
    R.add("9 Toggle list after a triple-click wraps only that line", '<summary>Packing</summary>' in doc and re.search(r'</details>\s*\n\s*\nTickets', doc) is not None,
          f"via {via}, selection {sel}, doc={doc!r}")

if "copy" in only:
    fresh("copy", {"Work/Src.md": SRC, "Work/Dst.md": "# Dst\n\nPASTE HERE\n\nTail text\n",
                   "Work/Tog.md": "Packing\nTickets\nPassport\n"}, copy_case)

# ------------------------------------------------------------------ 5 a loose note binned from another space
def bin_case(pg, root):
    open_row(pg, "Loose")
    tabs = lambda: pg.evaluate("[...document.querySelectorAll('[role=tablist] [data-tab-key]')].map(e => e.getAttribute('data-tab-key'))")
    t0 = tabs()
    pg.locator('aside button[data-tip="Home"]').first.click(); time.sleep(1.2)
    r = row(pg, "Loose")
    found = r.count() > 0
    if found:
        r.click(button='right'); time.sleep(0.5)
        pg.get_by_text("Move to bin", exact=False).last.click(); time.sleep(1.5)
    pg.locator('aside button[data-tip="Work"]').first.click(); time.sleep(1.5)
    t1 = tabs()
    gone = not os.path.exists(J(root, "Loose.md"))
    R.add("5 loose note binned from space B: no tab for it in space A", found and gone and not any('Loose' in (k or '') for k in t1), f"row found in B: {found}, file gone: {gone}, A tabs before {t0} after {t1}")
    time.sleep(1.0)
    R.add("5 ...and the file was not made again", not os.path.exists(J(root, "Loose.md")), "")

if "bin" in only:
    fresh("bin", {"Work/W.md": "# W\n", "Home/H.md": "# H\n", "Loose.md": "# Loose\n\nloose body\n"}, bin_case,
          settings={"spaces": [{"folder": "Work"}, {"folder": "Home"}], "activeSpaceFolder": "Work"})

# ------------------------------------------------------------------ 14 chart Split; Alt+click a link into a set-aside split
STATE_JS = """() => {
  const title = k => k.split('/').pop().replace(/\\.md$/, '')
  return [...document.querySelectorAll('section.pane-col')].map(s => s.getAttribute('aria-label'))
}"""
def chart_case(pg, root):
    open_row(pg, "Cells")
    pg.locator('button[aria-label="Split the screen"]').last.click(); time.sleep(0.8)
    open_row(pg, "Notes")
    before = pg.evaluate(STATE_JS)
    pg.locator('section.pane-col').nth(0).locator('.cm-chart-open').first.click(); time.sleep(1.5)
    alone = pg.evaluate(STATE_JS)
    btn = pg.get_by_role('button', name='Split view beside its note')
    has = btn.count() > 0
    if has: btn.first.click(); time.sleep(1.5)
    after = pg.evaluate(STATE_JS)
    charts = pg.locator('.chart-view').count()
    pg.screenshot(path=J(SHOTS, "b-chart-split.png"))
    ok = len(before) == 2 and len(alone) == 1 and len(after) == 3 and charts == 1 and 'Cells' in (after[0] or '') and 'Notes' in (after[1] or '')
    R.add("14 chart opened from a split, then Split: both notes back side by side, chart on the right", ok, f"before {before} -> chart alone {alone} -> after {after}, chart views {charts}, button {has}")

    # Alt+click: A|B split set aside by showing C alone; Alt+click [[Cells]] in C
    open_row(pg, "Cee", ctrl=True)
    pg.locator('[role=tablist] [data-tab-key$="Cee.md"] [role=tab]').first.click(); time.sleep(1.0)
    st = pg.evaluate(STATE_JS)
    link = pg.locator('.cm-wikilink', has_text='Cells').first
    link.click(modifiers=['Alt']); time.sleep(1.5)
    st2 = pg.evaluate(STATE_JS)
    R.add("14 Alt+click a link to a note in a set-aside split brings that split back", len(st) == 1 and 'Cee' in (st[0] or '') and len(st2) >= 2 and any('Cells' in (x or '') for x in st2) and any('Notes' in (x or '') for x in st2), f"{st} -> {st2}")

if "chart" in only:
    fresh("chart", {"Work/Cells.md": "# Cells\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\nend\n", "Work/Notes.md": "# Notes\n\nplain\n",
                    "Work/Cee.md": "# Cee\n\nGo to [[Cells]] now\n"}, chart_case)

# ------------------------------------------------------------------ 15 a pinned folder's note dropped on Pinned
def drag(pg, src, dst, hold=0.9):
    pg.mouse.move(*src); time.sleep(0.2); pg.mouse.down(); time.sleep(0.25)
    for i in range(1, 15):
        pg.mouse.move(src[0] + (dst[0] - src[0]) * i / 14, src[1] + (dst[1] - src[1]) * i / 14); time.sleep(0.03)
    time.sleep(hold); pg.mouse.move(dst[0] + 1, dst[1]); time.sleep(0.3); pg.mouse.up(); time.sleep(1.2)
def centre(loc):
    b = loc.bounding_box(); return (b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)

def pin_case(pg, root):
    ws = lambda: json.load(open(J(root, ".mdnotes", "workspace.json"), encoding='utf-8')) if os.path.exists(J(root, ".mdnotes", "workspace.json")) else {}
    pinned_paths = lambda: sorted(k for k, v in (ws().get('entries') or {}).items() if v.get('pinned'))
    p0 = pinned_paths()
    # open the folder in Pinned
    pz = pg.locator('.pin-zone')
    pz.locator('.tree-row', has=pg.locator('.tree-title', has_text=re.compile('^Proj$'))).first.click(); time.sleep(0.8)
    src = pz.locator('.tree-row', has=pg.locator('.tree-title', has_text=re.compile('^p3$'))).first
    head = pz.locator('p', has_text='Pinned').first
    drag(pg, centre(src), centre(head))
    p1 = pinned_paths()
    stars = pz.locator('.tree-row', has=pg.locator('.tree-title', has_text=re.compile('^p3$'))).count()
    R.add("15 a pinned folder's note dropped on the Pinned heading is not pinned on its own", p1 == p0 and os.path.exists(J(root, "Work", "Proj", "p3.md")), f"pinned before {p0} after {p1}")
    # a gap under the last row of Pinned
    b = pz.bounding_box()
    drag(pg, centre(pz.locator('.tree-row', has=pg.locator('.tree-title', has_text=re.compile('^p2$'))).first), (b['x'] + 30, b['y'] + b['height'] - 4))
    p2 = pinned_paths()
    R.add("15 ...nor dropped just under Pinned's last row", p2 == p0, f"after {p2}")
    # control: a note from the main list dropped on the heading IS pinned
    drag(pg, centre(row(pg, "Loose", 'aside')), centre(head))
    p3 = pinned_paths()
    R.add("15 control: a note from the list dropped on Pinned is pinned", any(x.endswith('Loose.md') for x in p3), f"after {p3}")
    pg.screenshot(path=J(SHOTS, "b-pinned.png"))

if "pin" in only:
    fresh("pin", {"Work/Proj/p1.md": "# p1\n", "Work/Proj/p2.md": "# p2\n", "Work/Proj/p3.md": "# p3\n", "Work/Loose.md": "# Loose\n"}, pin_case,
          workspace={"entries": {"Work/Proj": {"pinned": True}}, "trash": [], "recovery": []})

print("\nSUMMARY")
for r in R.rows: print(r[1], r[0], "" if r[1] == "PASS" else r[2][:400])
