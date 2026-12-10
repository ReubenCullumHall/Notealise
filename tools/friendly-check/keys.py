"""The new menu keys pressed for REAL (Windows): Ctrl+Shift+T, Alt+Left/Right, Ctrl+Shift+O, Ctrl+Shift+/.
check.py clicks the menu items these keys sit on; this is the part it can't do — the key going through
the menu bar, including Alt+Left pressed while typing in a note (the menu must take it before the
note's editor does). Brings the test window to the front for ~20 s; every key is guarded so it is
only sent while the test window is in front (windows-check/swlib.py Keys).
Usage: python -X utf8 -I keys.py   (after the build in check.py's Setup)"""
import sys, os, time, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "windows-check"))
sys.path.insert(0, HERE)
import check  # the vault, the scratch folder and the little readers
import h, swlib
from h import App
from playwright.sync_api import sync_playwright

swlib.VK.update({'t': 0x54, 'o': 0x4F})
R = check.R

def main():
    h.BUILD = os.path.join(check.SP, "build")
    os.environ.pop("NODE_OPTIONS", None)  # a normal, visible window: real keys need it in front
    root = check.vault("vault-keys")
    app = App("fc-keys", root, port=9563, extra=["--mute-audio"]); app.start()
    keys = None
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(2.0)
            keys = swlib.Keys(9563)
            row = lambda n: check.row(pg, n)
            row("Lisbon").click(); time.sleep(0.7)
            row("Porto").click(); time.sleep(0.7)
            row("Packing list").click(); time.sleep(0.7)
            # Alt+Left with the cursor inside the note: the editor has its own use for the key,
            # and it must still go Back — exactly ONE step (the app and the menu both answering
            # it would skip a note).
            pg.locator(".cm-content").first.click(); time.sleep(0.3)
            keys.focus()
            keys.chord(['alt'], 'left'); time.sleep(1.0)
            R.add("real key: Alt+← while typing in a note goes Back one note", check.tabs(pg) == ["Trips/Porto.md"], str(check.tabs(pg)))
            # from the sidebar (no editor in the way)
            row("Porto").focus(); time.sleep(0.2)
            keys.chord(['alt'], 'left'); time.sleep(1.0)
            R.add("real key: Alt+← from the sidebar goes Back one more", check.tabs(pg) == ["Trips/Lisbon.md"], str(check.tabs(pg)))
            pg.locator(".cm-content").first.click(); time.sleep(0.3)
            keys.chord(['alt'], 'right'); time.sleep(1.0)
            R.add("real key: Alt+→ goes Forward one note", check.tabs(pg) == ["Trips/Porto.md"], str(check.tabs(pg)))
            keys.chord(['alt'], 'right'); time.sleep(1.0)
            R.add("real key: Alt+→ again → the last note", check.tabs(pg) == ["Trips/Packing list.md"], str(check.tabs(pg)))
            # the mouse's own side button (XBUTTON1 = Back), pressed for real over the window; the
            # pointer goes back where it was straight after
            import ctypes, ctypes.wintypes as wt
            from ui import client_origin
            U = ctypes.windll.user32
            was = wt.POINT(); U.GetCursorPos(ctypes.byref(was))
            x, y, cw, ch = client_origin(keys.h)
            try:
                keys.focus()
                U.SetCursorPos(x + cw // 2, y + ch // 2); time.sleep(0.2)
                U.mouse_event(0x0080, 0, 0, 1, 0); time.sleep(0.05); U.mouse_event(0x0100, 0, 0, 1, 0)
            finally:
                time.sleep(0.9); U.SetCursorPos(was.x, was.y)
            R.add("real mouse: the side Back button goes Back one note", check.tabs(pg) == ["Trips/Porto.md"], str(check.tabs(pg)))
            keys.chord(['alt'], 'right'); time.sleep(1.0)
            # typing is untouched: the text in the note is unchanged by those presses
            txt = open(os.path.join(root, "Trips", "Packing list.md"), encoding="utf-8").read()
            R.add("real key: the presses typed nothing into the note", txt == "- [ ] Passport\n- [ ] Charger\n\nSee [[Lisbon]].\n", repr(txt))
            # Ctrl+W then Ctrl+Shift+T
            row("Lisbon").click(modifiers=["Control"]); time.sleep(0.7)
            keys.chord(['ctrl'], 'w'); time.sleep(0.8)
            gone = "Trips/Lisbon.md" not in check.tabs(pg)
            keys.chord(['ctrl', 'shift'], 't'); time.sleep(1.0)
            R.add("real key: Ctrl+W then Ctrl+Shift+T brings the tab back", gone and check.active(pg) == "Trips/Lisbon.md", str(check.tabs(pg)))
            # Ctrl+Shift+O, Escape
            keys.chord(['ctrl', 'shift'], 'o'); time.sleep(0.8)
            opened = pg.locator('[role=dialog][aria-label="Go to a heading"]').count() == 1
            keys.chord(['ctrl', 'shift'], 'o'); time.sleep(0.8)
            R.add("real key: Ctrl+Shift+O opens Go to a heading, and again puts it away",
                  opened and pg.locator('[role=dialog][aria-label="Go to a heading"]').count() == 0)
            # Ctrl+Shift+/ , Escape
            keys.chord(['ctrl', 'shift'], '/'); time.sleep(0.8)
            opened = pg.locator('[role=dialog][aria-label="Keyboard shortcuts"]').count() == 1
            keys.chord([], 'escape'); time.sleep(0.8)
            R.add("real key: Ctrl+Shift+/ opens Keyboard shortcuts, Escape puts it away",
                  opened and pg.locator('[role=dialog][aria-label="Keyboard shortcuts"]').count() == 0)
            # Alt+Left inside the Keyboard shortcuts box does nothing behind it
            keys.chord(['ctrl', 'shift'], '/'); time.sleep(0.8)
            before = check.active(pg)
            keys.chord(['alt'], 'left'); time.sleep(0.8)
            R.add("real key: Alt+← with a box open over the notes changes nothing behind it", check.active(pg) == before, str(check.active(pg)))
            keys.chord([], 'escape'); time.sleep(0.5)
            R.add("real keys: no page errors", not app.errors, str(app.errors[:5]))
    finally:
        if keys: keys.release_all()
        app.stop()

if __name__ == "__main__":
    main()
    fails = [r for r in R.rows if r[1] == "FAIL"]
    print(f"\n{len(R.rows) - len(fails)} passed, {len(fails)} failed")
