"""Bug scan 2026-12-07, Windows pass part A: CSV cells with line breaks (1), `;` CSVs (2),
a settings.json held at launch (3), settings a newer version added (6)."""
import sys, os, json, time, hashlib, shutil, ctypes, threading
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from h import *
from playwright.sync_api import sync_playwright

J = os.path.join
R = Results()
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
rb = lambda p: open(p, 'rb').read()

def vault(name, files, settings=None):
    root = J(SP, name); shutil.rmtree(root, ignore_errors=True)
    for rel, data in files.items():
        p = J(root, *rel.split("/")); os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, 'wb').write(data if isinstance(data, bytes) else data.encode('utf-8'))
    os.makedirs(J(root, ".mdnotes"), exist_ok=True)
    json.dump(settings or {"spaces": [{"folder": "Work"}], "activeSpaceFolder": "Work"},
              open(J(root, ".mdnotes", "settings.json"), "w"))
    return root

def open_row(pg, name):
    pg.locator('aside .tree-row', has=pg.locator('.tree-title', has_text=name)).first.click(); time.sleep(1.5)

def cols(pg):
    return pg.evaluate("document.querySelectorAll('table.doc-sheet thead th').length - 1")

def cell(pg, text):
    return pg.locator('table.doc-sheet tbody td', has_text=text).first

# ------------------------------------------------------------------ item 1: a cell with a line break
CRLF_FILE = b'Name,Address\r\nAnn,"1 High Street\r\nLeeds"\r\nBob,Flat 2\r\n'
LF_IN_CELL = b'Name,Address\r\nAnn,"1 High Street\nLeeds"\r\nBob,Flat 2\r\n'
for label, data in [("CRLF inside the cell", CRLF_FILE), ("bare LF inside the cell (as Excel)", LF_IN_CELL)]:
    root = vault("v1207-a1", {"Work/addr.csv": data, "Work/N.md": "# N\n"})
    f = J(root, "Work", "addr.csv")
    app = App("a1", root, port=9491, extra=["--mute-audio"]); app.start()
    with sync_playwright() as p:
        pg = app.connect(p); time.sleep(1.5)
        try:
            open_row(pg, "addr")
            h0 = sha(f)
            cell(pg, "High Street").click(); time.sleep(0.6)
            box = pg.evaluate("(()=>{const e=document.querySelector('table.doc-sheet textarea, table.doc-sheet input');return e?[e.tagName,e.rows||0,e.value]:null})()")
            R.add(f"1 [{label}] the cell opens in a text box as tall as its lines", bool(box) and box[0] == 'TEXTAREA' and box[1] == 2 and '\n' in box[2], str(box))
            cell(pg, "Bob").click(); time.sleep(2.0)
            R.add(f"1 [{label}] click the cell, click away: file untouched", sha(f) == h0, repr(rb(f)))
            cell(pg, "High Street").click(); time.sleep(0.5)
            pg.keyboard.press('Escape'); time.sleep(1.5)
            R.add(f"1 [{label}] Escape: file untouched", sha(f) == h0, "")
            cell(pg, "High Street").click(); time.sleep(0.5)
            pg.keyboard.press('Control+End'); pg.keyboard.type(" UK"); pg.keyboard.press('Enter'); time.sleep(2.0)
            b = rb(f)
            ok = (b'1 High Street\r\nLeeds UK"' in b or b'1 High Street\nLeeds UK"' in b) and b.startswith(b'Name,Address\r\n') and b'Bob,Flat 2\r\n' in b
            R.add(f"1 [{label}] edit + Enter keeps the break, ends 'UK', rows keep CRLF", ok, repr(b))
            pg.keyboard.press('Escape'); time.sleep(0.3)
            if label.startswith("CRLF"):
                os.makedirs(J(SP, "shots1207"), exist_ok=True)
                cell(pg, "High Street").click(); time.sleep(0.5)
                pg.screenshot(path=J(SP, "shots1207", "a1-textbox-100.png"))
                pg.keyboard.press('Escape')
            R.add(f"1 [{label}] no errors", not app.errors, str(app.errors[:2]))
        finally:
            app.stop()

# ------------------------------------------------------------------ item 2: `;` CSV with a quoted comma
SEMI = '"Müller, Hans";Berlin\r\nLee;Leeds\r\n'.encode('utf-8')
root = vault("v1207-a2", {"Work/eu.csv": SEMI, "Work/plain.csv": b"a,b,c\r\n1,2,3\r\n",
                          "Work/tabs.csv": b"a\tb\r\n1\t2\r\n", "Work/N.md": "# N\n"})
app = App("a2", root, port=9492, extra=["--mute-audio"]); app.start()
with sync_playwright() as p:
    pg = app.connect(p); time.sleep(1.5)
    try:
        open_row(pg, "eu")
        n = cols(pg)
        first = pg.evaluate("[...document.querySelectorAll('table.doc-sheet tbody tr:first-child td')].map(t=>t.innerText)")
        R.add("2 `;` CSV with a quoted comma opens as two columns", n == 2 and first[:2] == ['Müller, Hans', 'Berlin'], f"{n} cols, row1={first}")
        pg.locator('table.doc-sheet tr.doc-new-row td').first.click(); time.sleep(0.4)
        pg.keyboard.type("Ng"); pg.keyboard.press('Enter'); time.sleep(2.0)
        b = rb(J(root, "Work", "eu.csv"))
        R.add("2 add a row: the file keeps `;`, the quoted name and CRLF", b.startswith('"Müller, Hans";Berlin\r\nLee;Leeds\r\nNg'.encode('utf-8')) and b'\n' not in b.replace(b'\r\n', b''), repr(b))
        # reopen: close the tab, open again
        pg.keyboard.press('Escape')
        open_row(pg, "N"); open_row(pg, "eu")
        R.add("2 reopened: still two columns", cols(pg) == 2, f"{cols(pg)}")
        for name, sep, ncol in [("plain", b",", 3), ("tabs", b"\t", 2)]:
            open_row(pg, name)
            n = cols(pg)
            cell(pg, "1").click(); time.sleep(0.3)
            pg.keyboard.press('Control+a'); pg.keyboard.type("9"); pg.keyboard.press('Enter'); time.sleep(1.8)
            pg.keyboard.press('Escape')
            b = rb(J(root, "Work", name + ".csv"))
            R.add(f"2 control: a {name} CSV still reads as {ncol} columns and keeps its separator", n == ncol and b.split(b"\r\n")[1].startswith(b"9" + sep), f"{n} cols, {b!r}")
        R.add("2 no errors", not app.errors, str(app.errors[:2]))
    finally:
        app.stop()

# ------------------------------------------------------------------ item 3: settings.json held at launch
k32 = ctypes.windll.kernel32
k32.CreateFileW.restype = ctypes.c_void_p
def hold(path):
    h = k32.CreateFileW(path, 0x80000000, 0, None, 3, 0x80, None)   # GENERIC_READ, share NOTHING
    if h in (None, ctypes.c_void_p(-1).value): raise OSError("could not hold " + path)
    return h
def free(h): k32.CloseHandle(ctypes.c_void_p(h))

LOOKS = {"spaces": [{"folder": "Work", "emoji": "💼", "theme": "slate", "accent": "default"},
                    {"folder": "Home", "emoji": "🏠", "theme": "black"}],
         "activeSpaceFolder": "Work"}
def theme_on_screen(pg):
    return pg.evaluate("(()=>{const d=document.documentElement;return (d.getAttribute('data-theme')||'')+'|'+d.className})()")
def looks(path):
    s = json.load(open(path, encoding='utf-8'))
    return {sp.get('folder'): (sp.get('theme'), sp.get('emoji')) for sp in s.get('spaces', [])}

root = vault("v1207-a3", {"Work/W.md": "# W\n", "Home/H.md": "# H\n"}, LOOKS)
sj = J(root, ".mdnotes", "settings.json")
# one normal launch so the file is in the app's own shape
app = App("a3", root, port=9493, extra=["--mute-audio"]); app.start()
with sync_playwright() as p:
    pg = app.connect(p); time.sleep(2.0)
    normal_theme = theme_on_screen(pg)
    app.stop()
time.sleep(1.0)
before_looks = looks(sj)
R.add("3 setup: a normal launch keeps both spaces' looks", before_looks.get('Work', (None,))[0] == 'slate' and before_looks.get('Home', (None,))[0] == 'black', f"{before_looks} screen={normal_theme}")

for case, secs in [("held until the notice shows, then let go (the bug's timing)", None), ("held ~5 s across the launch", 5.0)]:
    h0 = sha(sj)
    hd = hold(sj)
    t0 = time.time()
    app = App("a3", root, port=9493, extra=["--mute-audio"])
    try:
        app.start(fresh=False)
        with sync_playwright() as p:
            pg = app.connect(p)
            notice = False
            for _ in range(40):
                if "settings file is busy" in pg.evaluate("document.body.innerText"): notice = True; break
                time.sleep(0.25)
            if secs: time.sleep(max(0, secs - (time.time() - t0)))
            held_screen = theme_on_screen(pg)
            free(hd); hd = None
            held_for = time.time() - t0
            R.add(f"3 [{case}] the 'Your settings file is busy' notice shows", notice, f"held {held_for:.1f}s, screen while held: {held_screen}")
            R.add(f"3 [{case}] settings.json unchanged while it was held", sha(sj) == h0, "")
            back = None
            for i in range(20):
                time.sleep(0.25)
                th = theme_on_screen(pg)
                if 'slate' in th: back = (i + 1) * 0.25; break
            time.sleep(2.0)
            after = looks(sj)
            R.add(f"3 [{case}] the real look (slate) is back on screen after release", back is not None and back <= 3.0, f"after {back}s: {theme_on_screen(pg)}")
            R.add(f"3 [{case}] settings.json still has every space's look", after.get('Work', (None,))[0] == 'slate' and after.get('Home', (None,))[0] == 'black', str(after))
            # a space switch after the real read works (saves are allowed again)
            pg.locator('aside button[data-tip="Home"]').first.click(); time.sleep(1.5)
            act = json.load(open(sj, encoding='utf-8')).get('activeSpaceFolder')
            R.add(f"3 [{case}] after release a change saves again (space switch -> Home)", act == 'Home' and 'black' in theme_on_screen(pg), f"active={act}, {theme_on_screen(pg)}")
            pg.locator('aside button[data-tip="Work"]').first.click(); time.sleep(1.0)
            R.add(f"3 [{case}] no errors", not [e for e in app.errors if 'settings' not in e.lower()], str(app.errors[:3]))
    finally:
        if hd: free(hd)
        app.stop()
    time.sleep(1.0)

# short holds over and over during launch: the read's retries ride them out — no notice
stop = threading.Event()
def flicker():
    while not stop.is_set():
        try:
            hd = hold(sj); time.sleep(0.3); free(hd)
        except OSError: pass
        time.sleep(0.25)
th = threading.Thread(target=flicker); th.start()
app = App("a3", root, port=9493, extra=["--mute-audio"])
try:
    app.start(fresh=False)
    with sync_playwright() as p:
        pg = app.connect(p); time.sleep(3.0)
        stop.set(); th.join()
        txt = pg.evaluate("document.body.innerText")
        R.add("3 short holds (0.3 s on, 0.25 s off) across launch: normal launch, no notice", "settings file is busy" not in txt and 'slate' in theme_on_screen(pg), theme_on_screen(pg))
finally:
    stop.set(); th.join(); app.stop()

# ------------------------------------------------------------------ item 6: settings a newer version added
time.sleep(1.0)
s = json.load(open(sj, encoding='utf-8'))
s = {"futureThing": 1, **s}
for sp in s['spaces']:
    if sp['folder'] == 'Work': sp['futureSpaceThing'] = 1
json.dump(s, open(sj, 'w', encoding='utf-8'), indent=2)
app = App("a3", root, port=9493, extra=["--mute-audio"])
try:
    app.start(fresh=False)
    with sync_playwright() as p:
        pg = app.connect(p); time.sleep(2.0)
        pg.locator('aside button[data-tip="Home"]').first.click(); time.sleep(1.5)
        pg.locator('aside button[data-tip="Work"]').first.click(); time.sleep(1.5)
        s2 = json.load(open(sj, encoding='utf-8'))
        w_ = [sp for sp in s2['spaces'] if sp['folder'] == 'Work'][0]
        R.add("6 a newer version's settings survive a change (top + on a space)", s2.get('futureThing') == 1 and w_.get('futureSpaceThing') == 1 and s2.get('activeSpaceFolder') == 'Work', f"top={s2.get('futureThing')} space={w_.get('futureSpaceThing')}")
finally:
    app.stop()

print("\nSUMMARY")
for r in R.rows: print(r[1], r[0])
