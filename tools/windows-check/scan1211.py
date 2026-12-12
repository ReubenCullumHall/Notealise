"""Windows pass for the 2026-12-11 bug-scan fixes (docs/open-items.md, 'Bug scan 2026-12-11 fixes').
Usage: python -X utf8 -I pass1211.py c1 c2 ...   Build: %TEMP%\\notealise-check\\b1211 (out + node_modules junction).
Off-screen window (friendly-check hook.cjs) unless a check needs real keys; then a normal window, every key guarded."""
import sys, os, json, time, shutil, re, ctypes, subprocess, hashlib
REPO_TOOLS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(REPO_TOOLS, "windows-check"))
import h, swlib
from h import App, Results
from playwright.sync_api import sync_playwright

J = os.path.join
SP = os.path.join(os.environ["TEMP"], "notealise-check")
h.BUILD = J(SP, os.environ.get("BUILD_DIR", "b1211"))   # build: npx electron-vite build --outDir %TEMP%\notealise-check\<BUILD_DIR>\out + node_modules junction
CTL = J(SP, "ctl1211"); os.makedirs(CTL, exist_ok=True)
HOOK = J(SP, "hook1211.cjs"); shutil.copy(J(REPO_TOOLS, "friendly-check", "hook.cjs"), HOOK)
VROOT = os.environ.get("VROOT") or SP   # where throwaway vaults go (set to an OneDrive folder for the inside run)
R = Results()
k32 = ctypes.windll.kernel32
k32.CreateFileW.restype = ctypes.c_void_p
swlib.VK.update({'o': 0x4F, 't': 0x54, 'p': 0x50, 'y': 0x59, 'g': 0x47})

def hold(path):
    hd = k32.CreateFileW(path, 0x80000000, 0, None, 3, 0x80, None)   # GENERIC_READ, share NOTHING
    if hd in (None, ctypes.c_void_p(-1).value): raise OSError("could not hold " + path)
    return hd
def free(hd): k32.CloseHandle(ctypes.c_void_p(hd))
rb = lambda p: open(p, 'rb').read()
rt = lambda p: open(p, encoding='utf-8', newline='').read()

def vault(name, files, spaces=("Maths", "Physics"), themes=None):
    root = J(VROOT, "v1211-" + name); shutil.rmtree(root, ignore_errors=True)
    for sp in spaces: os.makedirs(J(root, sp), exist_ok=True)
    for rel, data in files.items():
        p = J(root, *rel.split("/")); os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, 'wb').write(data if isinstance(data, bytes) else data.encode('utf-8'))
    os.makedirs(J(root, ".mdnotes"), exist_ok=True)
    sps = [dict(folder=s, **({"theme": themes[s]} if themes and s in themes else {})) for s in spaces]
    json.dump({"spaces": sps, "activeSpaceFolder": spaces[0], "playStartupAnimation": False},
              open(J(root, ".mdnotes", "settings.json"), "w"))
    return root

PORT = 9611
def start(name, root, keys=False, fresh=True):
    if keys: os.environ.pop("NODE_OPTIONS", None)
    else:
        os.environ["NODE_OPTIONS"] = "--require " + HOOK.replace("\\", "/")
        os.environ["FRIENDLY_DIR"] = CTL
    app = App("p1211-" + name, root, port=PORT, extra=["--mute-audio"])
    app.start(fresh=fresh)
    return app

def menu(label):
    open(J(CTL, "clicked.txt"), "w").write("")
    open(J(CTL, "click.txt"), "w").write(label)
    got = ""
    for _ in range(40):
        time.sleep(0.1)
        got = open(J(CTL, "clicked.txt")).read()
        if got: break
    if got != label: raise RuntimeError(f"menu click {label!r}: {got!r}")
    time.sleep(0.9)

def row(pg, n):
    return pg.locator("aside .tree-row", has=pg.locator(".tree-title", has_text=re.compile("^" + re.escape(n) + "$"))).first
def tabs(pg):
    return pg.evaluate("() => [...document.querySelectorAll('[data-tab-key]')].map(e => e.getAttribute('data-tab-key'))")
def active(pg):
    return pg.evaluate("() => { const t = document.querySelector('[role=tab][aria-selected=true]'); return t ? t.closest('[data-tab-key]').getAttribute('data-tab-key') : null }")
def body(pg): return pg.evaluate("document.body.innerText")
def theme(pg): return pg.evaluate("document.documentElement.dataset.theme || ''")
def go_space(pg, name): pg.locator(f'aside button[data-tip="{name}"]').first.click(); time.sleep(1.4)
def doc_text(pg): return pg.evaluate("() => [...document.querySelectorAll('.cm-content .cm-line')].map(l => l.innerText).join('\\n')")
def wait_text(pg, s, secs=6):
    end = time.time() + secs
    while time.time() < end:
        if s in body(pg): return True
        time.sleep(0.15)
    return False
def title_box(pg): return pg.locator(".note-title-row input").first
def rename_title(pg, new, key="Enter"):
    title_box(pg).click(); time.sleep(0.15)
    pg.keyboard.press("Control+a"); pg.keyboard.type(new); pg.keyboard.press(key); time.sleep(1.2)
def end_of_note(pg):
    pg.locator(".cm-content").first.click(); pg.keyboard.press("Control+End"); time.sleep(0.1)
def files_in(d): return sorted(f for f in os.listdir(d) if not f.startswith('.'))

def set_look(pg, folder, label):
    pg.locator('button[aria-label="Settings"]').first.click(); time.sleep(0.7)
    pg.get_by_text('Spaces', exact=True).first.click(); time.sleep(0.4)
    pg.locator(f'.space-tab[data-tip="{folder}"]').first.click(); time.sleep(0.6)
    ok = pg.evaluate('''(label) => { const c = [...document.querySelectorAll('.theme-card')]
        .find((c) => c.querySelector('.label-row').innerText.replace('✓', '').trim() === label); if (c) c.click(); return !!c }''', label)
    time.sleep(0.6)
    pg.keyboard.press('Escape'); time.sleep(1.0)
    return ok

def keys_for(app):
    k = swlib.Keys.__new__(swlib.Keys); k.pid = app.proc.pid; k.h = swlib.find_hwnd(app.proc.pid); return k

def sync_file(app, root, kind="settings"):
    dev = open(J(app.ud, "device-id")).read().strip()
    return J(root, ".mdnotes", "sync", f"{dev}.{kind}.json"), dev

def leaf_theme(path, folder):
    d = json.load(open(path, encoding='utf-8'))
    for k, st in d["leaves"]:
        if k == json.dumps(["k:spaces", f"i:{folder}", "k:theme"], separators=(',', ':')): return st.get("v")

# ---------------------------------------------------------------- 1 own sync file held at launch
def c1():
    root = vault("c1", {"Maths/A.md": "# A\n", "Physics/W.md": "# W\n"}, themes={"Maths": "black", "Physics": "black"})
    app = start("c1", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            ok = set_look(pg, "Physics", "Light"); time.sleep(1.5)
            sf, dev = sync_file(app, root)
            R.add("1 setup: Physics changed to Light and saved", ok and leaf_theme(sf, "Physics") == "light", str(leaf_theme(sf, "Physics")))
            go_space(pg, "Maths"); time.sleep(1.0)
    finally:
        app.stop()
    time.sleep(1.0)
    hd = hold(sf)
    app = start("c1", root, fresh=False)
    try:
        with sync_playwright() as p:
            pg = app.connect(p)
            notice = wait_text(pg, "settings file is busy", 10)
            R.add("1 held at launch: 'Your settings file is busy…' shows", notice, "")
            set_look(pg, "Maths", "Slate")
            refused = wait_text(pg, "couldn't be read yet", 3)
            R.add("1 held: a look change is refused ('Your settings couldn't be read yet…')", refused, "")
            go_space(pg, "Physics")
            pressed = pg.evaluate("[...document.querySelectorAll('aside button[aria-pressed=true]')].map(b=>b.getAttribute('data-tip')).join(',')")
            R.add("1 held: (note) clicking the Physics space does nothing while held", pressed, f"space shown after the click: {pressed}")
            free(hd); hd = None; t0 = time.time()
            back = None
            while time.time() - t0 < 8:
                if not pg.evaluate("window.api.settingsHeld()"): back = time.time() - t0; break
                time.sleep(0.1)
            time.sleep(0.3)
            R.add("1 released: the app reads it again within ~2 s (Maths Extra dark on screen)", back is not None and back <= 2.6 and theme(pg) == "black", f"{back if back is None else round(back, 2)} s, screen {theme(pg)}")
            go_space(pg, "Physics")
            pressed = pg.evaluate("[...document.querySelectorAll('aside button[aria-pressed=true]')].map(b=>b.getAttribute('data-tip')).join(',')")
            R.add("1 released: Physics still Light", pressed == "Physics" and theme(pg) == "light", f"on {pressed}, screen {theme(pg)}")
            ok = set_look(pg, "Physics", "Slate"); time.sleep(1.5)
            R.add("1 released: a change then saves (Physics → Slate on disk)", ok and leaf_theme(sf, "Physics") == "slate"
                  and {s['folder']: s.get('theme') for s in json.load(open(J(root, '.mdnotes', 'settings.json'), encoding='utf-8'))['spaces']}.get('Physics') == 'slate', str(leaf_theme(sf, "Physics")))
            R.add("1 no page errors", not [e for e in app.errors if 'couldn' not in e.lower() and 'busy' not in e.lower()], str(app.errors[:3]))
    finally:
        if hd: free(hd)
        app.stop()

# ---------------------------------------------------------------- 2 other computer's sync file held at launch
def c2():
    root = vault("c2", {"Maths/A.md": "# A\n", "Physics/W.md": "# W\n"}, themes={"Maths": "black", "Physics": "black"})
    app = start("c2", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            set_look(pg, "Physics", "Light"); time.sleep(1.5)
            go_space(pg, "Maths"); time.sleep(1.0)
            sf, dev = sync_file(app, root)
    finally:
        app.stop()
    time.sleep(1.0)
    other = J(root, ".mdnotes", "sync", "aaaaaaaaaaaa.settings.json")
    d = json.load(open(sf, encoding='utf-8')); d["device"] = "aaaaaaaaaaaa"
    key = json.dumps(["k:spaces", "i:Maths", "k:theme"], separators=(',', ':'))
    d["leaves"] = [[k, ({"t": int(time.time() * 1000), "d": "aaaaaaaaaaaa", "v": "slate"} if k == key else st)] for k, st in d["leaves"]]
    json.dump(d, open(other, "w", encoding='utf-8'))
    hd = hold(other)
    app = start("c2", root, fresh=False)
    try:
        with sync_playwright() as p:
            pg = app.connect(p)
            notice = wait_text(pg, "settings file is busy", 10)
            R.add("2 other computer's file held at launch: the same 'busy' hold", notice, f"screen {theme(pg)}")
            time.sleep(1.0)
            free(hd); hd = None
            time.sleep(3.0)
            m = theme(pg)
            go_space(pg, "Physics"); ph = theme(pg)
            go_space(pg, "Maths")
            disk = {s['folder']: s.get('theme') for s in json.load(open(J(root, '.mdnotes', 'settings.json'), encoding='utf-8'))['spaces']}
            R.add("2 released: every space keeps its look (Maths = other computer's Slate, Physics Light; nothing plain)",
                  m == "slate" and ph == "light" and disk == {"Maths": "slate", "Physics": "light"}, f"screen Maths {m}, Physics {ph}; settings.json {disk}")
    finally:
        if hd: free(hd)
        app.stop()

# ---------------------------------------------------------------- 3 failing save, close the tab
def c3():
    root = vault("c3", {"Maths/Note.md": "# Note\n\nBody.\n", "Maths/Other.md": "# Other\n"})
    f = J(root, "Maths", "Note.md")
    app = start("c3", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            row(pg, "Note").click(); time.sleep(0.8)
            subprocess.run(["attrib", "+r", f])
            end_of_note(pg); pg.keyboard.type(" TYPED")
            failed = wait_text(pg, "Save failed", 6)
            R.add("3 setup: read-only note, typing → 'Save failed'", failed, "")
            pg.locator('[data-tab-key="Maths/Note.md"] button[aria-label^="Close"]').first.click(force=True); time.sleep(1.0)
            closed = "Maths/Note.md" not in tabs(pg)
            row(pg, "Note").click(); time.sleep(1.0)
            shown = " TYPED" in doc_text(pg)
            R.add("3 close the tab with its ×, reopen: ' TYPED' is still there", closed and shown, f"closed={closed}, text={doc_text(pg)!r}")
            subprocess.run(["attrib", "-r", f])
            end_of_note(pg); pg.keyboard.type("Z"); time.sleep(2.5)
            t = rt(f)
            R.add("3 attrib -r, one key: the file holds ' TYPED' and the key", " TYPED" in t and t.rstrip().endswith("Z"), repr(t))
    finally:
        subprocess.run(["attrib", "-r", f]); app.stop()

# ---------------------------------------------------------------- 4 rename straight after typing, x10
def c4():
    root = vault("c4", {"Maths/R0.md": "# R\n\nStart.\n"})
    app = start("c4", root)
    words = []
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            row(pg, "R0").click(); time.sleep(0.8)
            for i in range(1, 11):
                end_of_note(pg)
                w = f" word{i}"; words.append(w.strip())
                pg.keyboard.type(w, delay=5)
                title_box(pg).click()               # straight away (well inside ~100 ms)
                pg.keyboard.press("Control+a"); pg.keyboard.type(f"R{i}"); pg.keyboard.press("Enter")
                time.sleep(1.2)
            time.sleep(1.5)
            fs = files_in(J(root, "Maths"))
            t = rt(J(root, "Maths", "R10.md")) if "R10.md" in fs else ""
            missing = [w for w in words if w not in t]
            R.add("4 type then rename at once ×10: one file, the new name, every word", fs == ["R10.md"] and not missing, f"files={fs}, missing={missing}")
            R.add("4 no page errors", not app.errors, str(app.errors[:3]))
    finally:
        app.stop()

# ---------------------------------------------------------------- 5 Escape (real keys)
def c5():
    root = vault("c5", {"Maths/Keep.md": "# Keep\n\nText.\n"})
    app = start("c5", root, keys=True)
    k = None
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            k = keys_for(app)
            row(pg, "Keep").click(); time.sleep(0.8)
            k.focus()
            title_box(pg).click(); time.sleep(0.2)
            k.chord(['ctrl'], 'a'); pg.keyboard.type("Typo"); time.sleep(0.2)
            k.chord([], 'escape'); time.sleep(1.5)
            R.add("5 note title: type 'Typo', real Escape → the file keeps its old name", files_in(J(root, "Maths")) == ["Keep.md"], str(files_in(J(root, "Maths"))))
            # Settings → Spaces → the space's name
            pg.locator('button[aria-label="Settings"]').first.click(); time.sleep(0.7)
            pg.get_by_text('Spaces', exact=True).first.click(); time.sleep(0.4)
            pg.locator('.space-tab[data-tip="Physics"]').first.click(); time.sleep(0.6)
            box = pg.locator('input[placeholder="Unnamed"]').first
            box.click(); time.sleep(0.2)
            k.chord(['ctrl'], 'a'); pg.keyboard.type("Typo"); time.sleep(0.2)
            k.chord([], 'escape'); time.sleep(1.5)
            still_open = pg.locator('.space-tab').count() > 0
            dirs = sorted(d for d in os.listdir(root) if not d.startswith('.'))
            R.add("5 Settings → Spaces name: 'Typo', real Escape → the folder keeps its name (and Settings stays open)", dirs == ["Maths", "Physics"], f"folders={dirs}, settings still open={still_open}")
            # control: Enter still renames
            box = pg.locator('input[placeholder="Unnamed"]').first
            box.click(); time.sleep(0.2)
            k.chord(['ctrl'], 'a'); pg.keyboard.type("Physics2"); k.chord([], 'enter'); time.sleep(2.0)
            dirs = sorted(d for d in os.listdir(root) if not d.startswith('.'))
            R.add("5 control: Enter in the space name renames the folder", dirs == ["Maths", "Physics2"], str(dirs))
            k.chord([], 'escape'); time.sleep(0.8)
            title_box(pg).click(); time.sleep(0.2)
            k.chord(['ctrl'], 'a'); pg.keyboard.type("Kept2"); k.chord([], 'enter'); time.sleep(1.5)
            R.add("5 control: Enter in the note title renames", files_in(J(root, "Maths")) == ["Kept2.md"], str(files_in(J(root, "Maths"))))
    finally:
        if k: k.release_all()
        app.stop()

# ---------------------------------------------------------------- 6 Go to a heading (real Ctrl+Shift+O)
HEAD_NOTE = "\n".join([
    "# Day", "## Food", "Food A text", "# Day", "## Food", "Food B text",
    "<details><summary>Shut</summary>", "", "## Inside", "", "Inside text", "", "</details>",
    "# Pros | Cons", "# Meeting with [[Sam]]", "# **Big** idea", "Title", "=====", "# 🎉 Party plans", "End.", ""])
def c6():
    big = "\n".join(f"# Heading {i}\n\n" + ("Lorem ipsum dolor sit amet, words words words. " * 20 + "\n") for i in range(3000))
    root = vault("c6", {"Maths/Heads.md": HEAD_NOTE, "Maths/Big.md": big, "Maths/Sam.md": "# Sam\n"})
    app = start("c6", root, keys=True)
    k = None
    DLG = '[role=dialog][aria-label="Go to a heading"]'
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            k = keys_for(app)
            row(pg, "Heads").click(); time.sleep(1.0)
            pg.locator(".cm-content").first.click(); time.sleep(0.2)
            k.focus()
            k.chord(['ctrl', 'shift'], 'o'); time.sleep(1.0)
            rows = pg.evaluate(f"() => [...document.querySelectorAll('{DLG} [role=option]')].map(r => r.innerText.replace(/\\s+/g,' ').trim())")
            R.add("6 real Ctrl+Shift+O opens Go to a heading", pg.locator(DLG).count() == 1, "")
            words = [re.sub(r"^H\d\s*", "", r) for r in rows]
            want = ["Day", "Food", "Day", "Food", "Inside", "Pros | Cons", "Meeting with Sam", "Big idea", "Title", "🎉 Party plans"]
            R.add("6 every heading listed as plain words (incl. the shut toggle's, the underlined one)", words == want, str(rows))
            # the 2nd Food
            opts = pg.locator(f"{DLG} [role=option]")
            opts.nth(3).click(); time.sleep(1.4)
            at = pg.evaluate("""() => { const s = getSelection(); const el = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
                const line = el && el.closest('.cm-line'); const nxt = line && line.nextElementSibling;
                const all = [...document.querySelectorAll('.cm-content .cm-line')];
                return { line: line ? line.innerText : null, next: nxt ? nxt.innerText : null, idx: all.indexOf(line) + 1 } }""")
            R.add("6 picking the 2nd Food lands on it (line 5, above 'Food B text')", at["line"] and "Food" in at["line"] and "Food B" in (at["next"] or "") and at["idx"] == 5, json.dumps(at, ensure_ascii=False))
            # Inside opens its toggle
            k.chord(['ctrl', 'shift'], 'o'); time.sleep(0.8)
            pg.locator(f"{DLG} [role=option]").nth(4).click(); time.sleep(1.4)
            t = open(J(root, "Maths", "Heads.md"), encoding='utf-8').read()
            vis = pg.evaluate("() => [...document.querySelectorAll('.cm-content .cm-line')].some(l => l.innerText.includes('Inside text') && l.offsetHeight > 0)")
            at = pg.evaluate("() => { const s = getSelection(); const el = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement); const l = el && el.closest('.cm-line'); return l ? l.innerText : null }")
            R.add("6 picking Inside opens its toggle and lands on it", vis and at and "Inside" in at, f"visible={vis}, landed={at!r}, file says open={'<details open>' in t}")
            # typing "party" lights Party, the emoji finds it
            k.chord(['ctrl', 'shift'], 'o'); time.sleep(0.8)
            pg.keyboard.type("party"); time.sleep(0.5)
            o = pg.evaluate(f"() => [...document.querySelectorAll('{DLG} [role=option]')].map(r => r.innerHTML)")
            lit = len(o) == 1 and re.search(r"<(mark|b|strong|span[^>]*class=\"[^\"]*(hit|match|lit)[^\"]*\")[^>]*>Party<", o[0]) is not None
            R.add("6 typing 'party' lists Party plans with 'Party' lit", lit, o[0][:300] if o else "no rows")
            pg.keyboard.press("Control+a"); pg.keyboard.insert_text("🎉"); time.sleep(0.5)
            o2 = pg.evaluate(f"() => [...document.querySelectorAll('{DLG} [role=option]')].map(r => r.innerText.replace(/\\s+/g,' ').trim())")
            R.add("6 typing '🎉' finds it", len(o2) == 1 and "Party" in o2[0], str(o2))
            k.chord([], 'escape'); time.sleep(0.6)
            # 3 MB note
            row(pg, "Big").click(); time.sleep(2.5)
            pg.locator(".cm-content").first.click(); time.sleep(0.3)
            t0 = time.time(); k.chord(['ctrl', 'shift'], 'o')
            n = 0
            while time.time() - t0 < 20:
                n = pg.locator(f"{DLG} [role=option]").count()
                if n >= 3000: break
                time.sleep(0.05)
            el = time.time() - t0
            R.add("6 a 3 MB note: lists all 3,000 (Mac ~1.9 s)", n == 3000, f"{n} rows in {el:.1f} s")
            k.chord([], 'escape'); time.sleep(0.5)
            R.add("6 no page errors", not app.errors, str(app.errors[:3]))
    finally:
        if k: k.release_all()
        app.stop()

# ---------------------------------------------------------------- 7 links
def link_click(pg, text):
    # put the cursor on the last line first, so the link line shows as a link
    pg.locator(".cm-content").first.click(); pg.keyboard.press("Control+End"); time.sleep(0.3)
    el = pg.locator(".cm-content .cm-wikilink", has_text=text).first
    el.click(); time.sleep(1.2)
def c7():
    root = vault("c7", {
        "Maths/Alpha.md": "# Alpha\n\nSee [[Beta]].\n", "Maths/Beta.md": "# Beta\n\nB.\n",
        "Maths/Plan.md": "# Plan\n\n## Intro\n\nHi.\n", "Maths/Other.md": "Go to [[Plan]] or [[Plan#Intro]].\n\nend\n",
        "Maths/Notes [draft].md": "# Draft\n", "Maths/Scratch.md": "scratch\n\n",
        "Maths/P2.md": "x\n", "Maths/Dot.md": "y\n"})
    M = J(root, "Maths")
    app = start("c7", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            row(pg, "Alpha").click(); time.sleep(0.7); rename_title(pg, "Alpha two")
            row(pg, "Beta").click(); time.sleep(0.7); rename_title(pg, "Beta two"); time.sleep(1.0)
            t = rt(J(M, "Alpha two.md"))
            R.add("7 rename Alpha (nothing links to it), then Beta → Alpha two says [[Beta two]]", "[[Beta two]]" in t, repr(t))
            row(pg, "Plan").click(); time.sleep(0.7); rename_title(pg, "Plan [v2]"); time.sleep(1.0)
            t = rt(J(M, "Other.md"))
            row(pg, "Other").click(); time.sleep(0.8)
            pg.locator(".cm-content").first.click(); pg.keyboard.press("Control+End"); time.sleep(0.3)
            links = pg.locator(".cm-content .cm-wikilink")
            got = []
            for i in range(links.count()):
                row(pg, "Other").click(); time.sleep(0.6)
                pg.locator(".cm-content").first.click(); pg.keyboard.press("Control+End"); time.sleep(0.3)
                pg.locator(".cm-content .cm-wikilink").nth(i).click(); time.sleep(1.2)
                got.append(active(pg))
            R.add("7 'Plan' → 'Plan [v2]': both [[Plan]] and [[Plan#Intro]] still open it",
                  os.path.exists(J(M, "Plan [v2].md")) and len(got) >= 2 and all(g == "Maths/Plan [v2].md" for g in got), f"Other.md={t!r}; clicks opened {got}")
            # Copy link to note on 'Notes [draft]' (caught on its way to the clipboard)
            pg.evaluate("""() => { window.__copied = []; const orig = document.execCommand.bind(document);
                document.execCommand = (c, ...a) => { if (c === 'copy') { const el = document.activeElement; window.__copied.push(el && 'value' in el ? el.value : String(getSelection())); return true } return orig(c, ...a) } }""")
            row(pg, "Notes [draft]").click(button="right"); time.sleep(0.5)
            pg.get_by_text("Copy link to note", exact=True).click(); time.sleep(0.6)
            copied = pg.evaluate("() => window.__copied")
            lk = copied[0] if copied else ""
            row(pg, "Scratch").click(); time.sleep(0.7)
            end_of_note(pg); pg.keyboard.insert_text(lk); pg.keyboard.press("Enter"); pg.keyboard.type("x"); time.sleep(1.0)
            pg.locator(".cm-content .cm-wikilink").first.click(); time.sleep(1.2)
            R.add("7 Copy link to note on 'Notes [draft]', paste, click → opens it", lk == "[[Maths/Notes [draft].md]]" and active(pg) == "Maths/Notes [draft].md", f"copied {copied}, opened {active(pg)}")
            # 'Plan #2'
            row(pg, "P2").click(); time.sleep(0.7)
            title_box(pg).click(); pg.keyboard.press("Control+a"); pg.keyboard.type("Plan #2"); pg.keyboard.press("Enter")
            msg = wait_text(pg, "A name can't contain #", 4)
            time.sleep(1.0)
            R.add("7 name a note 'Plan #2' → saved as 'Plan -2' with the message", os.path.exists(J(M, "Plan -2.md")) and msg, f"files={files_in(M)}, message={msg}")
            row(pg, "Scratch").click(); time.sleep(0.7)
            end_of_note(pg); pg.keyboard.press("Enter"); pg.keyboard.insert_text("[[Plan #2]]"); pg.keyboard.press("Escape"); pg.keyboard.press("Enter"); pg.keyboard.type("y"); time.sleep(1.0)
            cls = pg.evaluate("() => [...document.querySelectorAll('.cm-content .cm-wikilink')].filter(e => e.innerText.includes('Plan')).map(e => e.className + ' :: ' + e.innerText)")
            pg.locator(".cm-content .cm-wikilink", has_text="Plan").first.click(); time.sleep(1.2)
            R.add("7 [[Plan #2]] typed opens 'Plan -2'", active(pg) == "Maths/Plan -2.md", f"opened {active(pg)}; {cls}; files={files_in(M)}")
            # '.NET notes'
            row(pg, "Dot").click(); time.sleep(0.7); rename_title(pg, ".NET notes"); time.sleep(1.0)
            vis = row(pg, "_.NET notes").count() == 1 and row(pg, "_.NET notes").is_visible()
            R.add("7 name a note '.NET notes' → '_.NET notes', visible in the sidebar", os.path.exists(J(M, "_.NET notes.md")) and vis, f"files={files_in(M)}, row visible={vis}")
            R.add("7 no page errors", not app.errors, str(app.errors[:3]))
    finally:
        app.stop()

# ---------------------------------------------------------------- 8 accents
def c8():
    nfd = "Cafe\u0301"
    root = vault("c8", {f"Maths/{nfd}.md": "# Café words\n", "Maths/Menu.md": "Menu\n\n"})
    M = J(root, "Maths")
    app = start("c8", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            row(pg, "Menu").click(); time.sleep(0.7)
            end_of_note(pg); pg.keyboard.type("[[Café"); time.sleep(0.4); pg.keyboard.press("Escape")
            pg.keyboard.press("End")
            txt = doc_text(pg)
            if "[[Café]]" not in txt: pg.keyboard.type("]]")
            pg.keyboard.press("Enter"); pg.keyboard.type("z"); time.sleep(1.0)
            cls = pg.evaluate("() => [...document.querySelectorAll('.cm-content .cm-wikilink')].map(e => e.className)")
            solid = len(cls) == 1 and "cm-wikilink-note" in cls[0] and "cm-wikilink-new" not in cls[0]
            R.add("8 [[Café]] (typed, joined accent) is a solid link to the separate-accent file", solid, f"{cls}; file={rt(J(M,'Menu.md'))!r}")
            pg.locator(".cm-content .cm-wikilink").first.click(); time.sleep(1.2)
            fs = files_in(M)
            R.add("8 click opens it, no 'Café (2)' made", active(pg) and active(pg).startswith("Maths/Caf") and len(fs) == 2, f"opened {active(pg)!r}, files={[ascii(f) for f in fs]}")
    finally:
        app.stop()

# ---------------------------------------------------------------- 9 CSV
def cell(pg, text): return pg.locator('table.doc-sheet tbody td', has_text=text).first
def c9a():
    data = 'Kontoauszug Dezember\n"Müller, Hans";Berlin\nSchmidt;Bonn\n'.encode('utf-8')
    root = vault("c9a", {"Maths/konto.csv": data, "Maths/N.md": "# N\n"})
    f = J(root, "Maths", "konto.csv")
    app = start("c9a", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            pg.locator("aside .tree-row", has=pg.locator(".tree-title", has_text="konto")).first.click(); time.sleep(1.5)
            cols = pg.evaluate("document.querySelectorAll('table.doc-sheet thead th').length - 1")
            cell(pg, "Bonn").click(); time.sleep(0.5)
            pg.keyboard.press("Control+a"); pg.keyboard.type("Köln"); pg.keyboard.press("Enter"); time.sleep(2.0)
            b = rb(f)
            want = 'Kontoauszug Dezember\n"Müller, Hans";Berlin\nSchmidt;Köln\n'.encode('utf-8')
            R.add("9a `;` file with a title line: two columns; Bonn → Köln changes only that cell", cols == 2 and b == want, f"{cols} cols, file {b!r}")
    finally:
        app.stop()

def excel(ps):
    r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=180)
    return r.stdout.strip(), r.stderr.strip()
def c9b():
    root = vault("c9b", {"Maths/N.md": "# N\n"})
    f = J(root, "Maths", "addresses.csv")
    out, err = excel(f"""$x = New-Object -ComObject Excel.Application; $x.DisplayAlerts = $false
try {{ $wb = $x.Workbooks.Add(); $s = $wb.Worksheets.Item(1)
$s.Cells.Item(1,1).Value2 = 'Name'; $s.Cells.Item(1,2).Value2 = 'Address'
$s.Cells.Item(2,1).Value2 = 'Ann'; $s.Cells.Item(2,2).Value2 = "1 High Street" + [char]10 + "Leeds"
$s.Cells.Item(3,1).Value2 = 'Bob'; $s.Cells.Item(3,2).Value2 = "Flat 2" + [char]10 + "9 Low Road" + [char]10 + "York"
$s.Cells.Item(4,1).Value2 = 'Cat'; $s.Cells.Item(4,2).Value2 = 'Plain'
$wb.SaveAs('{f}', 62); $wb.Close($false) }} finally {{ $x.Quit() }}; 'ok'""")
    if not os.path.exists(f): R.add("9b setup: real Excel made the CSV", False, out + err); return
    before = rb(f)
    app = start("c9b", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            pg.locator("aside .tree-row", has=pg.locator(".tree-title", has_text="addresses")).first.click(); time.sleep(1.5)
            cell(pg, "Cat").click(); time.sleep(0.5)
            pg.keyboard.press("Control+a"); pg.keyboard.type("Cath"); pg.keyboard.press("Enter"); time.sleep(2.0)
    finally:
        app.stop()
    b = rb(f)
    # rows outside quotes end CRLF; breaks inside quotes stay bare LF
    inq, rows_ok, cell_ok = False, True, True
    for i, ch in enumerate(b):
        if ch == 0x22: inq = not inq
        elif ch == 0x0A:
            crlf = i > 0 and b[i - 1] == 0x0D
            if inq and crlf: cell_ok = False
            if not inq and not crlf: rows_ok = False
    R.add("9b real Excel CSV, one cell edited: rows still end CRLF, in-cell breaks stay LF, only that cell changed",
          rows_ok and cell_ok and b == before.replace(b"\r\nCat,", b"\r\nCath,"), f"before {before!r}\nafter  {b!r}")
    out, err = excel(f"""$x = New-Object -ComObject Excel.Application; $x.DisplayAlerts = $false
try {{ $wb = $x.Workbooks.Open('{f}'); $s = $wb.Worksheets.Item(1); $r = @()
foreach ($i in 1..4) {{ $r += ($s.Cells.Item($i,1).Text + '|' + (($s.Cells.Item($i,2).Text.ToCharArray() | % {{ [int]$_ }}) -join ',')) }}
$wb.Close($false); $r -join ';' }} finally {{ $x.Quit() }}""")
    want = "Name|65,100,100,114,101,115,115;Ann|" + ",".join(str(ord(c)) for c in "1 High Street\nLeeds") + ";Bob|" + \
           ",".join(str(ord(c)) for c in "Flat 2\n9 Low Road\nYork") + ";Cath|" + ",".join(str(ord(c)) for c in "Plain")
    R.add("9b Excel opens it the same (cells and line breaks, no stray CR)", out == want, (out or err)[:400])

# ---------------------------------------------------------------- 10 Notepad BOM
def c10():
    root = vault("c10", {"Maths/Pad.md": b"\xef\xbb\xbf# Title\r\nBody line.\r\n", "Maths/Plain.md": b"# Title\r\nBody line.\r\n", "Maths/N.md": "# N\n"})
    f = J(root, "Maths", "Pad.md")
    app = start("c10", root)
    LOOK = """() => { const l = document.querySelector('.cm-content .cm-line'); const r = document.createRange(); r.selectNodeContents(l);
        const t = [...l.querySelectorAll('*')].find(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.includes('Title'))) || l;
        return { text: l.innerText, h: Math.round(l.getBoundingClientRect().height), size: getComputedStyle(t).fontSize, weight: getComputedStyle(t).fontWeight } }"""
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            row(pg, "Plain").click(); time.sleep(1.0)
            pg.locator(".cm-content").first.click(); pg.keyboard.press("Control+End"); time.sleep(0.5)
            ctl = pg.evaluate(LOOK)
            row(pg, "Pad").click(); time.sleep(1.0)
            pg.locator(".cm-content").first.click(); pg.keyboard.press("Control+End"); time.sleep(0.5)
            first = pg.evaluate(LOOK)
            R.add("10 BOM note opens with 'Title' as a heading (same as the note without the mark)", first == ctl and first["size"] != "16px", f"BOM {first} / no BOM {ctl}")
            pg.keyboard.type(" word"); time.sleep(2.0)
            b = rb(f)
            R.add("10 type a word: the file still starts with the BOM and keeps CRLF", b.startswith(b"\xef\xbb\xbf# Title\r\n") and b"word" in b and b"\n" not in b.replace(b"\r\n", b""), repr(b))
    finally:
        app.stop()

# ---------------------------------------------------------------- 11 Alt+← in a text box  /  12 Forward after a rename
def c11_12():
    root = vault("c11", {"Maths/A.md": "# A\n\nAaa.\n", "Maths/B.md": "# B\n\nBbb.\n"})
    app = start("c11", root, keys=True)
    k = None
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            k = keys_for(app)
            row(pg, "A").click(); time.sleep(0.7); row(pg, "B").click(); time.sleep(0.7)
            k.focus()
            title_box(pg).click(); time.sleep(0.3)
            k.chord(['alt'], 'left'); time.sleep(1.0)
            R.add("11 real Alt+← in the note title box: stays put (no Back)", tabs(pg) == ["Maths/B.md"], str(tabs(pg)))
            k.chord([], 'escape'); time.sleep(0.3)
            pg.locator(".cm-content").first.click(); time.sleep(0.3)
            k.chord(['alt'], 'left'); time.sleep(1.0)
            R.add("11 control: real Alt+← in the note body goes Back to A", tabs(pg) == ["Maths/A.md"], str(tabs(pg)))
            R.add("11 the title box kept its name (no rename)", sorted(files_in(J(root, "Maths"))) == ["A.md", "B.md"], str(files_in(J(root, "Maths"))))
            # 12: on A (after Back), rename A from its title, then Forward
            title_box(pg).click(); time.sleep(0.2)
            k.chord(['ctrl'], 'a'); pg.keyboard.type("A renamed"); k.chord([], 'enter'); time.sleep(1.5)
            renamed = files_in(J(root, "Maths")) == ["A renamed.md", "B.md"]
            pg.locator(".cm-content").first.click(); time.sleep(0.2)
            k.chord(['alt'], 'right'); time.sleep(1.0)
            R.add("12 A→B, Back to A, rename A from its title → real Alt+→ still goes to B", renamed and tabs(pg) == ["Maths/B.md"], f"renamed={renamed}, tabs={tabs(pg)}")
            k.chord(['alt'], 'left'); time.sleep(1.0)
            R.add("12 …and Back again lands on the renamed A", tabs(pg) == ["Maths/A renamed.md"], str(tabs(pg)))
            R.add("11/12 no page errors", not app.errors, str(app.errors[:3]))
    finally:
        if k: k.release_all()
        app.stop()

# ---------------------------------------------------------------- 13 opened note emptied by another program
def c13():
    words = "Old words that must not be lost."
    root = vault("c13", {"Maths/Keep.md": f"# Keep\n\n{words}\n", "Maths/N.md": "# N\n"})
    f = J(root, "Maths", "Keep.md")
    app = start("c13", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            row(pg, "Keep").click(); time.sleep(1.5)
            subprocess.run(["powershell", "-NoProfile", "-Command", "Set-Content -LiteralPath $env:F -Value ''"], env={**os.environ, "F": f})
            time.sleep(36)
            found = []
            vd = J(root, ".mdnotes", "versions")
            for dp, _, fn in os.walk(vd):
                for n in fn:
                    try:
                        if words in open(J(dp, n), encoding='utf-8', errors='replace').read(): found.append(os.path.relpath(J(dp, n), vd))
                    except OSError: pass
            R.add("13 note emptied by PowerShell, 35 s later: an earlier version holds its old words", bool(found), f"{found}; file now {rb(f)!r}")
            row(pg, "Keep").click(button="right"); time.sleep(0.5)
            pg.get_by_text("Earlier versions…", exact=True).click(); time.sleep(1.5)
            ui = body(pg)
            R.add("13 …and Earlier versions shows them", words in ui, "")
    finally:
        app.stop()

# ---------------------------------------------------------------- 15 Reset to a blank test vault with an unsaved locked note
def c15():
    root = vault("c15", {"Maths/Lock.md": "# Lock\n\nText.\n", "Maths/N.md": "# N\n"})
    f = J(root, "Maths", "Lock.md")
    app = start("c15", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            row(pg, "Lock").click(); time.sleep(0.8)
            subprocess.run(["attrib", "+r", f])
            end_of_note(pg); pg.keyboard.type(" UNSAVED")
            wait_text(pg, "Save failed", 6)
            pg.locator('button[aria-label="Settings"]').first.click(); time.sleep(0.8)
            pg.get_by_text('General', exact=True).first.click(); time.sleep(0.5)
            pg.locator('button[aria-controls="settings-more"]').first.click(); time.sleep(0.6)
            btn = pg.locator("div.btn-edge", has=pg.get_by_text("Reset to a blank test vault", exact=True)).locator("button").first
            btn.scroll_into_view_if_needed(); btn.click(); time.sleep(0.4)
            # a confirm step, if there is one
            for lbl in ("Reset", "Reset and switch", "Switch", "Continue"):
                c = pg.locator('[role=dialog] button, [role=alertdialog] button', has_text=re.compile("^" + lbl + "$"))
                if c.count(): c.first.click(); break
            msg = wait_text(pg, "Couldn’t save a note — fix that before switching folder.", 6) or wait_text(pg, "Couldn't save a note", 1)
            time.sleep(1.0)
            cfg = json.load(open(J(app.ud, "config.json")))
            back = btn.is_enabled()
            R.add("15 Reset to a blank test vault with an unsaved locked note: refused with the message, button back, same vault",
                  msg and back and os.path.normcase(cfg.get("vaultPath", "")) == os.path.normcase(root), f"message={msg}, button enabled={back}, vault={cfg.get('vaultPath')}")
    finally:
        subprocess.run(["attrib", "-r", f]); app.stop()

CHECKS = {"c1": c1, "c2": c2, "c3": c3, "c4": c4, "c5": c5, "c6": c6, "c7": c7, "c8": c8, "c9a": c9a, "c9b": c9b,
          "c10": c10, "c11": c11_12, "c13": c13, "c15": c15}
if __name__ == "__main__":
    for name in sys.argv[1:]:
        print(f"===== {name}", flush=True)
        try: CHECKS[name]()
        except Exception as e:
            R.add(f"{name} ROBOT ERROR", "ERROR", repr(e)[:500])
    print("\nSUMMARY")
    for r in R.rows: print(f"{r[1]:5} {r[0]}")
