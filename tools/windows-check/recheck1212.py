"""Windows re-check 2026-12-12: C1 refusal words (off-screen) and E1–E4 Escape inside Settings (real keys).
Usage: python -X utf8 -I pass1212.py c1 | e light 1 | e dark 1 | e light 1.25 | e dark 1.25"""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scan1211 as P, h
from h import App
from playwright.sync_api import sync_playwright
J = os.path.join
h.BUILD = J(P.SP, os.environ.get("BUILD_DIR", "b1212"))
R = P.R
WORDS = "Your settings couldn't be read yet (another program has the file open), so nothing was changed."
SHOTS = J(P.SP, "shots1212"); os.makedirs(SHOTS, exist_ok=True)

def notice(pg):
    return pg.evaluate("""() => [...document.querySelectorAll('.notice')].map(n => { const r = n.getBoundingClientRect();
        return { text: n.innerText.trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), H: innerHeight, W: innerWidth } })""")
def wait_notice(pg, secs=4):
    end = time.time() + secs
    while time.time() < end:
        n = [x for x in notice(pg) if x["text"]]
        if n: return n
        time.sleep(0.1)
    return []
def wait_clear(pg, secs=15):
    end = time.time() + secs
    while time.time() < end:
        if not [x for x in notice(pg) if x["text"]]: return True
        time.sleep(0.2)
    return False
def pressed(pg): return pg.evaluate("[...document.querySelectorAll('aside button[aria-pressed=true]')].map(b=>b.getAttribute('data-tip')).join(',')")
def theme_card(pg, label):
    return pg.evaluate('''(label) => { const c = [...document.querySelectorAll('.theme-card')].find((c) => c.querySelector('.label-row').innerText.replace('✓', '').trim() === label); if (c) c.click(); return !!c }''', label)
def open_spaces(pg, folder):
    if pg.locator('div[role="dialog"][aria-label="Settings"]').count() == 0:
        pg.locator('button[aria-label="Settings"]').first.click(); time.sleep(0.8)
    pg.get_by_text('Spaces', exact=True).first.click(); time.sleep(0.4)
    pg.locator(f'.space-tab[data-tip="{folder}"]').first.click(); time.sleep(0.6)

def c1():
    root = P.vault("r1", {"Maths/A.md": "# A\n", "Physics/W.md": "# W\n"}, themes={"Maths": "black", "Physics": "light"})
    S = J(root, ".mdnotes", "settings.json")
    looks = lambda: {s['folder']: s.get('theme') for s in json.load(open(S, encoding='utf-8'))['spaces']}
    app = P.start("r1", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(2.0)
            P.go_space(pg, "Physics"); P.go_space(pg, "Maths"); time.sleep(1.0)
            sf, dev = P.sync_file(app, root)
    finally:
        app.stop()
    time.sleep(1.0)
    hd = P.hold(sf)
    app = P.start("r1", root, fresh=False)
    try:
        with sync_playwright() as p:
            pg = app.connect(p)
            P.wait_text(pg, "settings file is busy", 10)
            wait_clear(pg)
            # (a) look change in Settings → Spaces
            open_spaces(pg, "Maths")
            before = P.theme(pg)
            theme_card(pg, "Slate")
            n = wait_notice(pg)
            time.sleep(0.5)
            pg.screenshot(path=J(SHOTS, "c1a-refused.png"))
            txt = n[0]["text"] if n else ""
            at_foot = bool(n) and n[0]["bottom"] > n[0]["H"] * 0.75
            R.add("C1a held: a look change shows the exact refusal words at the foot of the window, look stays",
                  txt == WORDS and at_foot and P.theme(pg) == before == "black" and looks()["Maths"] == "black", f"{n}; screen {P.theme(pg)}")
            pg.keyboard.press("Escape"); time.sleep(0.8)
            wait_clear(pg)
            # (b) still held: sidebar click on another space
            P.go_space(pg, "Physics")
            n = wait_notice(pg, 3)
            txt = n[0]["text"] if n else ""
            R.add("C1b held: clicking Physics in the sidebar shows the same words, and stays in Maths",
                  txt == WORDS and pressed(pg) == "Maths" and P.theme(pg) == "black", f"{txt!r}; on {pressed(pg)}, screen {P.theme(pg)}")
            pg.screenshot(path=J(SHOTS, "c1b-refused-switch.png"))
            wait_clear(pg)
            # (c) release
            P.free(hd); hd = None
            t0 = time.time()
            while time.time() - t0 < 8 and pg.evaluate("window.api.settingsHeld()"): time.sleep(0.1)
            took = time.time() - t0
            time.sleep(0.5); wait_clear(pg)
            open_spaces(pg, "Maths"); theme_card(pg, "Slate"); time.sleep(0.4)
            n = [x for x in wait_notice(pg, 2) if "couldn" in x["text"]]
            pg.keyboard.press("Escape"); time.sleep(1.5)
            saved = looks()["Maths"] == "slate" and P.leaf_theme(sf, "Maths") == "slate"
            R.add("C1c released: a theme change saves, no message", saved and not n and P.theme(pg) == "slate", f"re-read after {took:.1f}s; disk {looks()}; message {n}; screen {P.theme(pg)}")
            P.go_space(pg, "Physics")
            n = [x for x in wait_notice(pg, 2) if "couldn" in x["text"]]
            R.add("C1c released: a sidebar click switches space, no message", pressed(pg) == "Physics" and P.theme(pg) == "light" and not n, f"on {pressed(pg)}, screen {P.theme(pg)}, message {n}")
    finally:
        if hd: P.free(hd)
        app.stop()

def e(scheme_theme, scale):
    tag = f"{scheme_theme}@{scale}"
    root = P.vault("e-" + scheme_theme + str(scale).replace('.', ''), {"Maths/A.md": "# A\n", "Physics/W.md": "# W\n"},
                   themes={"Maths": scheme_theme, "Physics": scheme_theme})
    os.environ.pop("NODE_OPTIONS", None)
    app = App("r1212e", root, port=P.PORT, extra=["--mute-audio"], scale=(None if scale == "1" else scale),
              scheme=("dark" if scheme_theme == "dark" else "light"))
    app.start()
    dlg = 'div[role="dialog"][aria-label="Settings"]'
    k = None
    dirs = lambda: sorted(d for d in os.listdir(root) if not d.startswith('.'))
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(2.5)
            k = P.keys_for(app); k.focus()
            # E1
            open_spaces(pg, "Physics")
            box = pg.locator(dlg + ' input[placeholder="Unnamed"]').first
            box.click(); time.sleep(0.2)
            pg.keyboard.type("Typo"); time.sleep(0.2)
            pg.screenshot(path=J(SHOTS, f"e1-typing-{tag}.png"))
            k.chord([], 'escape'); time.sleep(1.5)
            still = pg.locator(dlg).count() > 0
            val = box.input_value() if still else None
            R.add(f"E1 [{tag}] real Escape in the name box: Settings stays, old name shows, folder unchanged",
                  still and val == "Physics" and dirs() == ["Maths", "Physics"], f"open={still}, box={val!r}, folders={dirs()}")
            # is the box clipped? (its right edge inside the dialog and the window)
            geo = pg.evaluate(f"""() => {{ const b = document.querySelector('{dlg} input[placeholder="Unnamed"]'); const d = document.querySelector('{dlg}');
                if (!b || !d) return null; const r = b.getBoundingClientRect(), q = d.getBoundingClientRect();
                return {{ box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], dlg: [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)], W: innerWidth, H: innerHeight, sw: b.scrollWidth, cw: b.clientWidth }} }}""")
            ok = geo and geo["box"][0] >= geo["dlg"][0] and geo["box"][2] <= geo["dlg"][2] and geo["dlg"][2] <= geo["W"] and geo["box"][3] <= geo["H"]
            R.add(f"E1 [{tag}] the name box sits whole inside Settings and the window", ok, json.dumps(geo))
            pg.screenshot(path=J(SHOTS, f"e1-after-escape-{tag}.png"))
            k.chord([], 'escape'); time.sleep(1.5)
            R.add(f"E1 [{tag}] Escape again closes Settings", pg.locator(dlg).count() == 0, "")
            # E2
            open_spaces(pg, "Physics")
            box = pg.locator(dlg + ' input[placeholder="Unnamed"]').first
            box.click(); time.sleep(0.2)
            pg.keyboard.type("Physics2"); k.chord([], 'enter'); time.sleep(2.0)
            ren = dirs() == ["Maths", "Physics2"] and pg.locator('aside button[data-tip="Physics2"]').count() > 0
            k.chord([], 'escape'); time.sleep(1.5)
            R.add(f"E2 [{tag}] real Enter renames space and folder; Escape then closes Settings", ren and pg.locator(dlg).count() == 0, f"folders={dirs()}")
            # E3
            if pg.locator(dlg).count() == 0:
                pg.locator('button[aria-label="Settings"]').first.click(); time.sleep(0.8)
            pg.locator(dlg).get_by_text('Spaces', exact=True).first.click(); time.sleep(0.5)
            if pg.locator('button.use-on').count() == 0 or not pg.locator('button.use-on').first.is_visible():
                pg.get_by_text('Saved presets', exact=True).first.click(); time.sleep(0.6)
            btn = pg.locator('button.use-on').first
            btn.scroll_into_view_if_needed(); btn.click(); time.sleep(0.5)
            opened = btn.get_attribute('aria-expanded') == 'true'
            pg.screenshot(path=J(SHOTS, f"e3-menu-open-{tag}.png"))
            k.chord([], 'escape'); time.sleep(1.5)
            still = pg.locator(dlg).count() > 0
            closed = still and btn.get_attribute('aria-expanded') == 'false'
            R.add(f"E3 [{tag}] real Escape on Use on…: only the menu closes", opened and still and closed, f"opened={opened}, settings open={still}, menu closed={closed}")
            k.chord([], 'escape'); time.sleep(1.5)
            R.add(f"E3 [{tag}] Escape again closes Settings", pg.locator(dlg).count() == 0, "")
            # E4
            pg.locator('button[aria-label="Settings"]').first.click(); time.sleep(0.9)
            pg.evaluate("document.activeElement && document.activeElement.blur && document.activeElement.blur()")
            k.chord([], 'escape'); time.sleep(1.5)
            R.add(f"E4 [{tag}] control: Settings open, nothing focused, Escape closes it", pg.locator(dlg).count() == 0, "")
            R.add(f"E [{tag}] no page errors", not app.errors, str(app.errors[:3]))
    finally:
        if k: k.release_all()
        app.stop()

if __name__ == "__main__":
    try:
        if sys.argv[1] == "c1": c1()
        else: e(sys.argv[2], sys.argv[3])
    except Exception as ex:
        R.add(f"{sys.argv[1:]} ROBOT ERROR", "ERROR", repr(ex)[:500])
