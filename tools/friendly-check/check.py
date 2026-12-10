"""Robot check for the six friendlier-app features (2026-12-10): Back / Forward, Reopen closed note,
Go to a heading, Keyboard shortcuts, Make a copy, Copy link to note. Windows; reuses
tools/windows-check/h.py. The app window stays off-screen (hook.cjs) and the menu is driven by
clicking its real items through the hook, so nothing here presses a real key or touches the clipboard.

Setup (once per code change):
  npx electron-vite build --outDir %TEMP%\\notealise-friendly-check\\build\\out
  mklink /J %TEMP%\\notealise-friendly-check\\build\\node_modules <notes-app>\\node_modules
Optional "before" build of HEAD for the comparison shots: the same into ...\\build-head.
Usage: python -X utf8 -I check.py [shots]   (pictures go to %TEMP%\\notealise-friendly-check\\shots)"""
import sys, os, json, time, shutil, re
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "windows-check"))
import h
from h import App, Results, w
from playwright.sync_api import sync_playwright

J = os.path.join
SP = os.path.join(os.environ.get("TEMP", "."), "notealise-friendly-check")
CTL = J(SP, "ctl"); os.makedirs(CTL, exist_ok=True)
SHOTS = J(SP, "shots"); os.makedirs(SHOTS, exist_ok=True)
HOOK = J(SP, "hook.cjs"); shutil.copy(J(HERE, "hook.cjs"), HOOK)
TAKE_SHOTS = "shots" in sys.argv
R = Results()

LISBON = "\n".join(
    ["# Trip to Lisbon", "", "Four days, mostly walking.", ""]
    + ["## Day 1", "", "Alfama in the morning, the castle after lunch.", "", "### Food", "", "Pastéis de nata at the bakery by the tram stop.", ""]
    + [f"Line {i} of the walk." for i in range(40)]
    + ["", "## Day 2", "", "Belém and the tower.", "", "### Food", "", "Grilled sardines by the river.", ""]
    + [f"Afternoon line {i}." for i in range(40)]
    + ["", "## Café list", "", "- A Brasileira", "- Café Nicola", ""]
)

def vault(name):
    root = J(SP, name); shutil.rmtree(root, ignore_errors=True)
    files = {
        "Trips/Lisbon.md": LISBON,
        "Trips/Porto.md": "# Porto\n\nThe bridge, port cellars.\n",
        "Trips/Packing list.md": "- [ ] Passport\n- [ ] Charger\n\nSee [[Lisbon]].\n",
        "Trips/Notes.md": "Loose trip notes.\n",
        "Trips/Rock 'n' roll (live) — 2026.md": "# Rock 'n' roll\n\nSet list:\n\n1. Opener\n2. Encore\n",
        # sorts between the note and its copy by name, so "the copy sits straight under it" means something
        "Trips/Rock 'n' roll (live) — 2026 b-side.md": "B-side.\n",
        "Study/Waves.md": "# Waves\n\nNo headings below this one.\n",
        "Study/Notes.md": "Loose study notes.\n",
        "Study/Plain.md": "Just words, no headings at all.\n",
    }
    for rel, txt in files.items(): w(J(root, *rel.split("/")), txt)
    os.makedirs(J(root, ".mdnotes"), exist_ok=True)
    json.dump({"spaces": [{"folder": "Trips"}, {"folder": "Study"}], "activeSpaceFolder": "Trips", "playStartupAnimation": False},
              open(J(root, ".mdnotes", "settings.json"), "w"))
    return root

def menu(label):
    open(J(CTL, "clicked.txt"), "w").write("")
    open(J(CTL, "click.txt"), "w").write(label)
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

def space(pg):
    return pg.evaluate("() => (document.querySelector('aside [aria-current], aside .space-on') || {}).textContent || ''")

def notice(pg):
    return pg.evaluate("() => [...document.querySelectorAll('.notice')].map(n => n.innerText).join(' | ')")

def shot(pg, name, clip=None):
    if TAKE_SHOTS: pg.screenshot(path=J(SHOTS, name + ".png"), clip=clip)

def go_space(pg, name):
    pg.locator(f'aside button[data-tip="{name}"]').first.click(); time.sleep(1.4)

def start(name, build="build", scheme="light"):
    h.BUILD = J(SP, build)
    os.environ["NODE_OPTIONS"] = "--require " + HOOK.replace("\\", "/")
    os.environ["FRIENDLY_DIR"] = CTL
    root = vault("vault-" + name)
    app = App("fc-" + name, root, port=9561, scheme=scheme, extra=["--mute-audio"])
    app.start()
    return app, root

def run_main():
    app, root = start("main")
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(2.0)
            # ---- menu: every new item is there, with its key
            m = json.load(open(J(CTL, "menu.json")))
            flat = {}
            def walk(items, pre=""):
                for i in items:
                    if i.get("label"): flat[pre + i["label"]] = i.get("accelerator")
                    if "submenu" in i: walk(i["submenu"], pre + (i.get("label") or "") + ">")
            walk(m)
            for k, acc in [("File>Reopen Closed Note", "CommandOrControl+Shift+T"), ("Go>Back", "Alt+Left"), ("Go>Forward", "Alt+Right"),
                           ("Go>Go to Heading…", "CommandOrControl+Shift+O"), ("Help>Keyboard Shortcuts", "CommandOrControl+Shift+/")]:
                R.add(f"menu {k}", flat.get(k) == acc, f"key {flat.get(k)}")
            R.add("menu: the old items are untouched", flat.get("File>Go to Note…") == "CommandOrControl+P" and flat.get("View>Split the Screen") == "CommandOrControl+\\")

            # ---- Back / Forward: three sidebar clicks, each replacing the last in its one tab
            row(pg, "Lisbon").click(); time.sleep(0.8)
            row(pg, "Porto").click(); time.sleep(0.8)
            row(pg, "Packing list").click(); time.sleep(0.8)
            R.add("back: setup — one tab, the last note clicked", tabs(pg) == ["Trips/Packing list.md"], str(tabs(pg)))
            shot(pg, "back-0-packing")
            menu("Go>Back")
            R.add("back: Back swaps the previous note back into the SAME tab (the strip is as it was)", tabs(pg) == ["Trips/Porto.md"], str(tabs(pg)))
            shot(pg, "back-1-porto")
            menu("Go>Back")
            R.add("back: Back again → the first note", tabs(pg) == ["Trips/Lisbon.md"], str(tabs(pg)))
            menu("Go>Back")
            R.add("back: nothing further back — stays put, no error", tabs(pg) == ["Trips/Lisbon.md"])
            menu("Go>Forward")
            R.add("back: Forward → Porto", tabs(pg) == ["Trips/Porto.md"], str(tabs(pg)))
            menu("Go>Forward")
            R.add("back: Forward → Packing list", tabs(pg) == ["Trips/Packing list.md"], str(tabs(pg)))
            # the mouse's own back button
            pg.mouse.move(700, 400)
            cdp = pg.context.new_cdp_session(pg)
            for t in ("mousePressed", "mouseReleased"):
                cdp.send("Input.dispatchMouseEvent", {"type": t, "x": 700, "y": 400, "button": "back", "buttons": 8 if t == "mousePressed" else 0, "clickCount": 1})
            time.sleep(0.9)
            R.add("back: the mouse's back button goes back too", tabs(pg) == ["Trips/Porto.md"], str(tabs(pg)))
            menu("Go>Forward")
            # a note opened in a NEW tab: Back shows the old tab, doesn't close the new one
            row(pg, "Lisbon").click(modifiers=["Control"]); time.sleep(0.9)
            before = tabs(pg)
            menu("Go>Back")
            R.add("back: from a note opened in a new tab, Back shows the tab you were on and closes nothing",
                  active(pg) == "Trips/Packing list.md" and tabs(pg) == before, f"{active(pg)} {tabs(pg)}")
            menu("Go>Forward")
            R.add("back: Forward → that new tab again", active(pg) == "Trips/Lisbon.md", str(active(pg)))
            # across spaces
            go_space(pg, "Study")
            row(pg, "Waves").click(); time.sleep(0.8)
            menu("Go>Back")
            R.add("back: Back from another space takes you back into the space you came from",
                  active(pg) == "Trips/Lisbon.md" and row(pg, "Porto").count() == 1, f"{active(pg)}")
            menu("Go>Forward")
            R.add("back: Forward → back into Study, on Waves", active(pg) == "Study/Waves.md" and row(pg, "Plain").count() == 1, str(active(pg)))
            # a note removed outside the app is skipped
            go_space(pg, "Trips")
            row(pg, "Porto").click(); time.sleep(0.8)   # replaces Lisbon in its tab
            row(pg, "Notes").click(); time.sleep(0.8)
            os.remove(J(root, "Trips", "Porto.md")); time.sleep(2.0)
            menu("Go>Back")
            R.add("back: a note deleted outside the app is skipped, not reopened", active(pg) != "Trips/Porto.md" and not os.path.exists(J(root, "Trips", "Porto.md")),
                  str(active(pg)))
            w(J(root, "Trips", "Porto.md"), "# Porto\n\nThe bridge, port cellars.\n"); time.sleep(1.5)

            # ---- Reopen closed note
            for t in list(tabs(pg)):
                pg.locator(f'[data-tab-key="{t}"] [role=tab]').first.click(); time.sleep(0.3)
                pg.keyboard.press("Control+w"); time.sleep(0.5)
            for n in ["Lisbon", "Porto", "Packing list"]:
                row(pg, n).click(modifiers=["Control"]); time.sleep(0.7)
            start_tabs = tabs(pg)
            R.add("reopen: setup — three tabs", start_tabs == ["Trips/Lisbon.md", "Trips/Porto.md", "Trips/Packing list.md"], str(start_tabs))
            shot(pg, "reopen-0-three")
            pg.locator('[data-tab-key="Trips/Porto.md"] [role=tab]').first.click(); time.sleep(0.4)
            pg.keyboard.press("Control+w"); time.sleep(0.8)
            shot(pg, "reopen-1-closed")
            R.add("reopen: Ctrl+W closed the middle tab", tabs(pg) == ["Trips/Lisbon.md", "Trips/Packing list.md"], str(tabs(pg)))
            menu("File>Reopen Closed Note")
            shot(pg, "reopen-2-back")
            R.add("reopen: it comes back in the middle, where it was, and is the note on screen",
                  tabs(pg) == start_tabs and active(pg) == "Trips/Porto.md", f"{tabs(pg)} {active(pg)}")
            # two closed: newest first
            pg.keyboard.press("Control+w"); time.sleep(0.6)   # Porto (active)
            pg.locator('[data-tab-key="Trips/Lisbon.md"] [role=tab]').first.click(); time.sleep(0.4)
            pg.keyboard.press("Control+w"); time.sleep(0.6)
            menu("File>Reopen Closed Note")
            first = active(pg)
            menu("File>Reopen Closed Note")
            R.add("reopen: two closed — the newest comes back first, then the other, each in its place",
                  first == "Trips/Lisbon.md" and tabs(pg) == start_tabs, f"{first} {tabs(pg)}")
            menu("File>Reopen Closed Note")
            R.add("reopen: nothing left — says so plainly", "No closed notes to reopen." in notice(pg), notice(pg))
            # closed in another space, reopened from here
            go_space(pg, "Study")
            row(pg, "Waves").click(); time.sleep(0.6)
            pg.keyboard.press("Control+w"); time.sleep(0.6)
            go_space(pg, "Trips")
            menu("File>Reopen Closed Note")
            R.add("reopen: a note closed in another space takes you back there", active(pg) == "Study/Waves.md" and row(pg, "Plain").count() == 1, str(active(pg)))
            go_space(pg, "Trips")

            # ---- Go to a heading
            pg.locator('[data-tab-key="Trips/Lisbon.md"] [role=tab]').first.click(); time.sleep(0.8)
            menu("Go>Go to Heading…")
            rows = pg.evaluate("() => [...document.querySelectorAll('[role=dialog][aria-label=\"Go to a heading\"] [role=option]')].map(r => r.innerText.replace(/\\s+/g,' ').trim())")
            R.add("heading: lists every heading, top to bottom", rows == ["H1 Trip to Lisbon", "H2 Day 1", "H3 Food in Day 1", "H2 Day 2", "H3 Food in Day 2", "H2 Café list"], str(rows))
            shot(pg, "heading-0-open")
            pg.keyboard.type("food"); time.sleep(0.5)
            n = pg.locator('[role=dialog][aria-label="Go to a heading"] [role=option]').count()
            R.add("heading: typing narrows it", n == 2, f"{n} rows")
            shot(pg, "heading-1-typed")
            pg.keyboard.press("ArrowDown"); pg.keyboard.press("Enter"); time.sleep(1.4)
            gone = pg.locator('[role=dialog][aria-label="Go to a heading"]').count() == 0
            at = pg.evaluate("""() => { const s = window.getSelection(); const line = s && s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('.cm-line');
                const scroller = document.querySelector('.cm-scroller'); const prev = line && line.previousElementSibling;
                return { line: line ? line.innerText : null, flashed: !!(line && line.classList.contains('cm-link-landed')),
                         top: line ? Math.round(line.getBoundingClientRect().top - scroller.getBoundingClientRect().top) : null,
                         before: [...document.querySelectorAll('.cm-line')].filter(l => /Belém|Afternoon line 39|Day 2/.test(l.innerText)).length } }""")
            R.add("heading: Enter on the SECOND 'Food' lands on Day 2's Food (not Day 1's), near the top, lit up",
                  gone and at["line"] and "Food" in at["line"] and at["top"] is not None and at["top"] < 200 and at["flashed"], json.dumps(at))
            # check it is the second Food: the line two above should read Belém
            second = pg.evaluate("""() => { const s = window.getSelection(); const line = (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('.cm-line');
                let p = line; let seen = []; for (let i = 0; i < 4 && p; i++) { p = p.previousElementSibling; if (p) seen.push(p.innerText) } return seen.join(' / ') }""")
            R.add("heading: …and it is Day 2's (the lines above it are Day 2's)", "Belém" in second or "Day 2" in second, second)
            shot(pg, "heading-2-landed")
            # a note with no headings
            go_space(pg, "Study")
            row(pg, "Plain").click(); time.sleep(0.6)
            menu("Go>Go to Heading…")
            txt = pg.locator('[role=dialog][aria-label="Go to a heading"]').inner_text()
            R.add("heading: a note with no headings says how to make one", "no headings yet" in txt, txt.replace("\n", " "))
            shot(pg, "heading-3-none")
            menu("Go>Go to Heading…")
            time.sleep(0.5)
            R.add("heading: its menu item again puts it away", pg.locator('[role=dialog][aria-label="Go to a heading"]').count() == 0)
            go_space(pg, "Trips")

            # ---- Keyboard shortcuts
            menu("Help>Keyboard Shortcuts")
            dlg = pg.locator('[role=dialog][aria-label="Keyboard shortcuts"]')
            groups = pg.evaluate("() => [...document.querySelectorAll('[role=dialog][aria-label=\"Keyboard shortcuts\"] h3')].map(h => h.innerText)")
            R.add("keys: opens, grouped", dlg.count() == 1 and len(groups) == 6, str(groups))
            shot(pg, "keys-0-open")
            pg.keyboard.type("tab"); time.sleep(0.4)
            found = pg.evaluate("() => [...document.querySelectorAll('[role=dialog][aria-label=\"Keyboard shortcuts\"] section div > span:first-child')].map(s => s.innerText)")
            R.add("keys: search narrows to the tab ones", "Close the tab" in found and "Bold" not in found, str(found))
            shot(pg, "keys-1-search")
            pg.keyboard.press("Escape"); time.sleep(0.6)
            R.add("keys: Escape puts it away", dlg.count() == 0)
            # Escape there must not ALSO close anything behind (the tab is still open)
            R.add("keys: …and nothing behind it closed", "Trips/Lisbon.md" in tabs(pg), str(tabs(pg)))

            # ---- Copy link to note (the copy itself is caught before it reaches the clipboard)
            pg.evaluate("""() => { window.__copied = []; const orig = document.execCommand.bind(document);
                document.execCommand = (c, ...a) => { if (c === 'copy') { const el = document.activeElement; window.__copied.push(el && 'value' in el ? el.value : String(getSelection())); return true } return orig(c, ...a) } }""")
            row(pg, "Lisbon").click(button="right"); time.sleep(0.5)
            items = pg.evaluate("() => [...document.querySelectorAll('ul.menu .menu-item')].map(b => b.innerText.trim())")
            R.add("menu: Make a copy and Copy link to note sit under Rename", items[:3] == ["Rename", "Make a copy", "Copy link to note"], str(items))
            shot(pg, "rightclick-after")
            pg.get_by_text("Copy link to note", exact=True).click(); time.sleep(0.6)
            row(pg, "Notes").click(button="right"); time.sleep(0.5)
            pg.get_by_text("Copy link to note", exact=True).click(); time.sleep(0.6)
            got = pg.evaluate("() => window.__copied")
            R.add("link: a unique name copies as [[Lisbon]]; a shared one (Notes is in both spaces) names its folder",
                  got == ["[[Lisbon]]", "[[Trips/Notes]]"], str(got))
            R.add("link: says it was copied", "Link copied" in notice(pg), notice(pg))

            # ---- Make a copy
            odd = "Rock 'n' roll (live) — 2026"
            row(pg, odd).click(); time.sleep(0.8)
            pg.locator(".cm-content").first.click(); pg.keyboard.press("Control+End"); pg.keyboard.type("3. Typed just now"); time.sleep(0.1)
            row(pg, odd).click(button="right"); time.sleep(0.4)
            pg.get_by_text("Make a copy", exact=True).click(); time.sleep(2.0)
            copy = J(root, "Trips", odd + " copy.md")
            ok = os.path.exists(copy)
            R.add("copy: makes 'Name copy' beside it, awkward name and all", ok, copy)
            if ok:
                R.add("copy: holds everything, including typing not yet saved", "3. Typed just now" in open(copy, encoding="utf-8").read())
            R.add("copy: opens in a new tab, the original stays open", active(pg) == f"Trips/{odd} copy.md" and f"Trips/{odd}.md" in tabs(pg), f"{active(pg)} {tabs(pg)}")
            names = pg.evaluate("() => [...document.querySelectorAll('aside .tree-row .tree-title')].map(t => t.innerText.trim().split(String.fromCharCode(10))[0])")
            i = names.index(odd) if odd in names else -1
            R.add("copy: sits straight under the note it came from", i != -1 and i + 1 < len(names) and names[i + 1] == odd + " copy", str(names))
            shot(pg, "copy-0-made")
            row(pg, odd).click(button="right"); time.sleep(0.4)
            pg.get_by_text("Make a copy", exact=True).click(); time.sleep(2.0)
            R.add("copy: a second copy doesn't overwrite the first", os.path.exists(J(root, "Trips", odd + " copy (2).md")),
                  str([f for f in os.listdir(J(root, "Trips")) if "copy" in f]))
            # not offered on a folder or in the archive
            R.add("no page errors", not app.errors, str(app.errors[:5]))
    finally:
        app.stop()

def run_before():
    """The right-click menu on the build before these changes, for the side-by-side picture."""
    if not os.path.isdir(J(SP, "build-head")): return
    app, root = start("head", build="build-head")
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(2.0)
            row(pg, "Lisbon").click(button="right"); time.sleep(0.5)
            shot(pg, "rightclick-before")
    finally:
        app.stop()

def run_dark():
    app, root = start("dark", scheme="dark")
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(2.0)
            pg.evaluate("() => window.api.setSettings({ theme: 'dark' })"); time.sleep(1.2)
            row(pg, "Lisbon").click(); time.sleep(0.8)
            menu("Help>Keyboard Shortcuts"); time.sleep(0.6)
            shot(pg, "keys-dark")
            pg.keyboard.press("Escape"); time.sleep(0.6)
            menu("Go>Go to Heading…"); time.sleep(0.6)
            shot(pg, "heading-dark")
            R.add("dark: no page errors", not app.errors, str(app.errors[:5]))
    finally:
        app.stop()

if __name__ == "__main__":
    run_main()
    if TAKE_SHOTS:
        run_before()
        run_dark()
    fails = [r for r in R.rows if r[1] == "FAIL"]
    print(f"\n{len(R.rows) - len(fails)} passed, {len(fails)} failed")
