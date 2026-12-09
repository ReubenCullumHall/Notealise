"""Bug scan 2026-12-07, Windows pass part E: the looks at 125% and 150% scaling, light and dark — the CSV cell's text box
(1), a chart's Split (14) and dragging a pinned folder's note over Pinned (15). Nothing may cover a control.
The window stays off-screen (savecopy hook) and is grabbed with PrintWindow, so ClearType still shows and nothing on
Reuben's screen is captured."""
import sys, os, json, time, shutil, re, ctypes, ctypes.wintypes as wt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from h import *
from playwright.sync_api import sync_playwright
from PIL import Image
import numpy as np

J = os.path.join
R = Results()
HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = J(SP, "shots1207"); os.makedirs(SHOTS, exist_ok=True)
CTL = J(SP, "ctl1207e"); os.makedirs(CTL, exist_ok=True); open(J(CTL, "next-target.txt"), "w").write("")
HOOK = J(SP, "hook1207.cjs"); shutil.copy(J(HERE, "..", "savecopy-check", "hook.cjs"), HOOK)
os.environ["NODE_OPTIONS"] = "--require " + HOOK.replace("\\", "/")
os.environ["SAVECOPY_DIR"] = CTL
try: ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception: pass
U, G = ctypes.windll.user32, ctypes.windll.gdi32

def find_hwnd(pid_root):
    res = []
    EnumProc = ctypes.WINFUNCTYPE(ctypes.c_bool, wt.HWND, wt.LPARAM)
    def cb(h, l):
        pid = wt.DWORD(); U.GetWindowThreadProcessId(h, ctypes.byref(pid))
        buf = ctypes.create_unicode_buffer(256); U.GetClassNameW(h, buf, 256)
        if pid.value == pid_root and buf.value.startswith('Chrome_WidgetWin') and U.IsWindowVisible(h): res.append(h)
        return True
    U.EnumWindows(EnumProc(cb), 0)
    return res[0] if res else None

def grab(hwnd):
    r = wt.RECT(); U.GetClientRect(hwnd, ctypes.byref(r)); w_, h_ = r.right, r.bottom
    hdc = U.GetDC(hwnd); mdc = G.CreateCompatibleDC(hdc); bmp = G.CreateCompatibleBitmap(hdc, w_, h_); G.SelectObject(mdc, bmp)
    U.PrintWindow(hwnd, mdc, 3)   # client only + full content
    class BIH(ctypes.Structure):
        _fields_ = [("biSize", wt.DWORD), ("biWidth", wt.LONG), ("biHeight", wt.LONG), ("biPlanes", wt.WORD), ("biBitCount", wt.WORD),
                    ("biCompression", wt.DWORD), ("biSizeImage", wt.DWORD), ("biXPelsPerMeter", wt.LONG), ("biYPelsPerMeter", wt.LONG),
                    ("biClrUsed", wt.DWORD), ("biClrImportant", wt.DWORD)]
    bi = BIH(); bi.biSize = ctypes.sizeof(BIH); bi.biWidth = w_; bi.biHeight = -h_; bi.biPlanes = 1; bi.biBitCount = 32
    buf = ctypes.create_string_buffer(w_ * h_ * 4)
    G.GetDIBits(mdc, bmp, 0, h_, buf, ctypes.byref(bi), 0)
    G.DeleteObject(bmp); G.DeleteDC(mdc); U.ReleaseDC(hwnd, hdc)
    return Image.frombuffer("RGBA", (w_, h_), buf, "raw", "BGRA", 0, 1).convert("RGB")

def fringe(img, thr=24):
    a = np.asarray(img).astype(int)
    d = np.maximum(np.maximum(abs(a[..., 0] - a[..., 1]), abs(a[..., 1] - a[..., 2])), abs(a[..., 0] - a[..., 2]))
    return int((d > thr).sum())

def crop(img, rect, dpr, top):
    x, y, w_, h_ = rect['x'], rect['y'], rect['width'], rect['height']
    return img.crop((int(x * dpr), int(top + y * dpr), int((x + w_) * dpr), int(top + (y + h_) * dpr)))

def covered(pg, sel):
    """controls matching sel whose centre is not hit by themselves (something covers them)"""
    return pg.evaluate("""(sel) => [...document.querySelectorAll(sel)].filter(e => { const r = e.getBoundingClientRect()
      if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return false
      const cs = getComputedStyle(e); if (cs.pointerEvents === 'none' || +cs.opacity === 0 || cs.visibility === 'hidden') { window.__hidden = (window.__hidden || 0) + 1; return false }
      const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return t && !e.contains(t) && !t.contains(e) })
      .map(e => (e.getAttribute('aria-label') || e.getAttribute('data-tip') || e.className || e.tagName).toString().slice(0, 50))""", sel)

def row(pg, n, scope='aside'):
    return pg.locator(f"{scope} .tree-row", has=pg.locator(".tree-title", has_text=re.compile("^" + re.escape(n) + "$"))).first

for scale in (1.25, 1.5):
    for scheme in ("light", "dark"):
        tag = f"{int(scale*100)}-{scheme}"
        root = J(SP, "v1207-e"); shutil.rmtree(root, ignore_errors=True)
        open_ = lambda rel, b: (os.makedirs(os.path.dirname(J(root, rel)), exist_ok=True), open(J(root, rel), 'wb').write(b))
        open_("Work/addr.csv", b'Name,Address,City\r\nAnn,"1 High Street\r\nFlat 2",Leeds\r\nBob,Flat 9,York\r\n')
        w(J(root, "Work", "Cells.md"), "# Cells\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\nend\n")
        w(J(root, "Work", "Notes.md"), "# Notes\n\nplain words in a note to measure the text\n")
        for n in ("p1", "p2", "p3"): w(J(root, "Work", "Proj", n + ".md"), f"# {n}\n")
        os.makedirs(J(root, ".mdnotes"), exist_ok=True)
        json.dump({"spaces": [{"folder": "Work", "theme": scheme}], "activeSpaceFolder": "Work"}, open(J(root, ".mdnotes", "settings.json"), "w"))
        json.dump({"entries": {"Work/Proj": {"pinned": True}}, "trash": [], "recovery": []}, open(J(root, ".mdnotes", "workspace.json"), "w"))
        app = App("e", root, port=9500, scale=scale, scheme=scheme, extra=["--mute-audio", "--disable-features=CalculateNativeWinOcclusion"]); app.start()
        try:
            with sync_playwright() as p:
                pg = app.connect(p); time.sleep(1.5)
                hwnd = find_hwnd(app.proc.pid)
                dpr = pg.evaluate("devicePixelRatio")
                inner_h = pg.evaluate("innerHeight")
                # ---- 1 the cell's text box
                pg.locator("aside .tree-row", has=pg.locator(".tree-title", has_text="addr")).first.click(); time.sleep(1.5)
                pg.locator("table.doc-sheet tbody td", has_text="High Street").first.click(); time.sleep(0.8)
                m = pg.evaluate("""() => { const t = document.querySelector('table.doc-sheet textarea'); const td = t.closest('td')
                  const a = t.getBoundingClientRect(), c = td.getBoundingClientRect()
                  return { box: {x: a.x, y: a.y, width: a.width, height: a.height}, cell: {x: c.x, y: c.y, width: c.width, height: c.height},
                           clipped: t.scrollHeight > t.clientHeight + 1, sw: t.scrollWidth > t.clientWidth + 1 } }""")
                inside = m['box']['x'] >= m['cell']['x'] - 1 and m['box']['y'] >= m['cell']['y'] - 1 and \
                         m['box']['x'] + m['box']['width'] <= m['cell']['x'] + m['cell']['width'] + 1 and m['box']['y'] + m['box']['height'] <= m['cell']['y'] + m['cell']['height'] + 1
                cov = covered(pg, "table.doc-sheet tbody td:not(:has(textarea)), table.doc-sheet th, button")
                img = grab(hwnd); top = img.height - inner_h * dpr
                img.save(J(SHOTS, f"e-{tag}-cell.png"))
                fbox = fringe(crop(img, m['box'], dpr, top))
                plain = pg.locator("table.doc-sheet tbody td", has_text="Leeds").first.bounding_box()
                fplain = fringe(crop(img, plain, dpr, top))
                R.add(f"1 [{tag}] the cell's text box sits inside its cell, shows both lines, covers no control",
                      inside and not m['clipped'] and not cov, f"box {m['box']} cell {m['cell']} clipped={m['clipped']} covered={cov}")
                R.add(f"1 [{tag}] ClearType pixels: text box {fbox} vs a plain cell {fplain}", "info", "")
                pg.keyboard.press("Escape"); time.sleep(0.4)
                # ---- 14 chart Split: three columns, nothing covers a control
                row(pg, "Cells").click(); time.sleep(1.0)
                pg.locator('button[aria-label="Split the screen"]').last.click(); time.sleep(0.8)
                row(pg, "Notes").click(); time.sleep(1.0)
                pg.locator("section.pane-col").nth(0).locator(".cm-chart-open").first.click(); time.sleep(1.5)
                pg.get_by_role("button", name="Split view beside its note").first.click(); time.sleep(1.8)
                panes = pg.evaluate("[...document.querySelectorAll('section.pane-col')].map(s => s.getAttribute('aria-label'))")
                cov = covered(pg, "section.pane-col button, [role=tablist] [role=tab], [role=tablist] button")
                img = grab(hwnd); img.save(J(SHOTS, f"e-{tag}-chart-split.png"))
                R.add(f"14 [{tag}] chart Split: three columns, nothing covers a control", len(panes) == 3 and not cov, f"{panes} covered={cov}")
                # ---- 15 drag a pinned folder's note over Pinned: Pinned does not light; drop line inside the folder shows
                pz = pg.locator(".pin-zone")
                pz.locator(".tree-row", has=pg.locator(".tree-title", has_text=re.compile("^Proj$"))).first.click(); time.sleep(0.8)
                src = pz.locator(".tree-row", has=pg.locator(".tree-title", has_text=re.compile("^p3$"))).first.bounding_box()
                head = pz.locator("p", has_text="Pinned").first.bounding_box()
                tgt = pz.locator(".tree-row", has=pg.locator(".tree-title", has_text=re.compile("^p1$"))).first.bounding_box()
                sx, sy = src['x'] + src['width'] / 2, src['y'] + src['height'] / 2
                pg.mouse.move(sx, sy); time.sleep(0.2); pg.mouse.down(); time.sleep(0.25)
                for i in range(1, 12): pg.mouse.move(sx, sy - 6 * i); time.sleep(0.03)
                hx, hy = head['x'] + head['width'] / 2, head['y'] + head['height'] / 2
                for i in range(1, 10): pg.mouse.move(sx + (hx - sx) * i / 9, sy + (hy - sy) * i / 9); time.sleep(0.03)
                time.sleep(0.6); pg.mouse.move(hx + 1, hy); time.sleep(0.4)
                lit_on_head = pg.locator(".pin-zone.pin-lit").count()
                ty = tgt['y'] + tgt['height'] * 0.25
                for i in range(1, 8): pg.mouse.move(tgt['x'] + 60, hy + (ty - hy) * i / 7); time.sleep(0.04)
                time.sleep(0.6); pg.mouse.move(tgt['x'] + 61, ty); time.sleep(0.4)
                img = grab(hwnd); img.save(J(SHOTS, f"e-{tag}-pinned-dragline.png"))
                cov = covered(pg, "aside button")
                pg.mouse.move(hx + 1, hy); time.sleep(0.3)
                pg.keyboard.press("Escape"); pg.mouse.up(); time.sleep(0.8)
                R.add(f"15 [{tag}] over the Pinned heading a pinned folder's note doesn't light Pinned; nothing covers a sidebar button", lit_on_head == 0 and not cov, f"lit={lit_on_head} covered={cov}")
                R.add(f"E [{tag}] no page errors", not app.errors, str(app.errors[:2]))
        finally:
            app.stop()

print("\nSUMMARY")
for r in R.rows: print(r[1], r[0], "" if r[1] == "PASS" else r[2][:300])
