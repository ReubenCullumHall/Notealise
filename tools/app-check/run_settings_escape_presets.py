"""Settings → Spaces → Saved presets → Use on… → Escape: only the menu closes, Settings stays."""
import os, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import lab
from playwright.sync_api import sync_playwright

WORK = Path(os.environ['WORK']); port = int(sys.argv[1])
vault = WORK / 'vault'; ud = WORK / 'ud'
lab.seed_vault(vault, spaces=('Biology', 'Maths'), folders=1, notes=2, lines=10)
lab.profile(ud, vault)
proc, _ = lab.launch(ud, port, WORK / 'app.log')
res = []
def check(n, ok, d=''): res.append(ok); print(('PASS ' if ok else 'FAIL ') + n + (f' [{d}]' if d else ''), flush=True)
dlg = 'div[role="dialog"][aria-label="Settings"]'
try:
    with sync_playwright() as p:
        b, page = lab.connect(p, port)
        page.wait_for_selector('button[aria-label="Settings"]'); time.sleep(2.5)  # let the auto-save of looks run
        def open_menu():
            if page.locator(dlg).count() == 0:
                page.locator('button[aria-label="Settings"]').first.click(); time.sleep(0.9)
            page.locator(dlg).get_by_text('Spaces', exact=True).first.click(); time.sleep(0.5)
            if page.locator('button.use-on').count() == 0 or not page.locator('button.use-on').first.is_visible():
                page.get_by_text('Saved presets', exact=True).first.click(); time.sleep(0.6)
            btn = page.locator('button.use-on').first
            btn.scroll_into_view_if_needed(); btn.click(); time.sleep(0.4)
            return btn
        for i in range(5):
            btn = open_menu()
            check(f'run {i+1}: menu opened', btn.get_attribute('aria-expanded') == 'true')
            page.keyboard.press('Escape'); time.sleep(1.6)
            still = page.locator(dlg).count() > 0
            check(f'run {i+1}: Escape keeps Settings open', still)
            if still:
                check(f'run {i+1}: menu closed', page.locator('button.use-on').first.get_attribute('aria-expanded') == 'false')
        page.keyboard.press('Escape'); time.sleep(1.6)
        check('second Escape closes Settings', page.locator(dlg).count() == 0)
        # control: closing the menu by clicking away, then Escape closes Settings
        open_menu()
        page.locator(dlg).get_by_text('Spaces', exact=True).first.click(); time.sleep(0.4)
        page.keyboard.press('Escape'); time.sleep(1.6)
        check('menu closed by a click, then Escape closes Settings', page.locator(dlg).count() == 0)
        errs = [l for l in (WORK / 'app.log').read_text(errors='ignore').splitlines() if 'Uncaught' in l]
        check('no uncaught errors', not errs, '; '.join(errs[:2]))
finally:
    lab.stop(proc)
print('ALL PASS' if all(res) else f'{res.count(False)} FAIL')
