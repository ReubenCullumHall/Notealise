"""The Use on… menu (Settings → Spaces → Saved presets) at four window heights: inside the window, last choice reachable,
"All 2 spaces" applies. Usage: python -X utf8 -I usemenu_fit.py <build folder under %TEMP%\\notealise-check> (2026-12-12)."""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scan1211 as P, h
from playwright.sync_api import sync_playwright
J = os.path.join
build = sys.argv[1]
h.BUILD = J(P.SP, build)
dlg = 'div[role="dialog"][aria-label="Settings"]'
MENU = """() => { const m = [...document.querySelectorAll('body > div')].find(e => e.innerText && e.innerText.startsWith('WHAT TO COPY'));
  if (!m) return null; const r = m.getBoundingClientRect(); const last = [...m.querySelectorAll('button')].pop().getBoundingClientRect();
  const row = document.querySelector('.preset-row').getBoundingClientRect();
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), H: innerHeight, sh: m.scrollHeight, ch: m.clientHeight,
           lastBottom: Math.round(last.bottom), rowTop: Math.round(row.top), rowBottom: Math.round(row.bottom) } }"""
for H in (500, 655, 860, 1100):
    root = P.vault(f"mf-{build}-{H}", {"Maths/A.md": "# A\n", "Physics/W.md": "# W\n"}, themes={"Maths": "slate", "Physics": "light"})
    app = P.start("mf", root)
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(2.5)
            pg.set_viewport_size({"width": 1084, "height": H}); time.sleep(0.5)
            pg.locator('button[aria-label="Settings"]').first.click(); time.sleep(0.9)
            pg.locator(dlg).get_by_text('Spaces', exact=True).first.click(); time.sleep(0.5)
            pg.get_by_text('Saved presets', exact=True).first.click(); time.sleep(0.6)
            btn = pg.locator('button.use-on').first
            btn.scroll_into_view_if_needed(); time.sleep(0.3); btn.click(); time.sleep(0.6)
            m = pg.evaluate(MENU)
            inside = m["top"] >= 0 and m["bottom"] <= m["H"]
            covers_row = m["top"] < m["rowBottom"] and m["bottom"] > m["rowTop"]
            pg.screenshot(path=J(P.SP, "shots1212", f"fit-{build}-{H}.png"))
            # reach the last choice: wheel over the menu, then is it on screen?
            pg.mouse.move(800, (m["top"] + m["bottom"]) // 2); pg.mouse.wheel(0, 2000); time.sleep(0.6)
            m2 = pg.evaluate(MENU)
            reach = m2["lastBottom"] <= m2["H"] and m2["lastBottom"] <= m2["bottom"] + 1
            # use it: apply to All spaces (Maths' look onto Physics)
            all_btn = pg.locator('body > div button', has_text="All 2 spaces").first
            applied = False
            if reach and all_btn.is_visible():
                all_btn.click(); time.sleep(1.5)
                s = json.load(open(J(root, ".mdnotes", "settings.json"), encoding="utf-8"))
                applied = {x["folder"]: x.get("theme") for x in s["spaces"]}.get("Physics") == "slate"
            print(f"{build} H={H}: menu {m['top']}-{m['bottom']} (row {m['rowTop']}-{m['rowBottom']}), inside window={inside}, covers its row={covers_row}, "
                  f"scrolls inside={m['sh'] > m['ch']}; last choice reachable={reach}; 'All 2 spaces' applied={applied}; errors={app.errors[:2]}", flush=True)
    finally:
        app.stop()
