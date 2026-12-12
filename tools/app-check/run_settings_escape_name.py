"""Settings → Spaces → name box → type → Escape: Settings stays open, name unchanged.
Also controls: Escape with the name box NOT focused still closes Settings; Enter still renames."""
import os, sys, time, json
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
        page.wait_for_selector('button[aria-label="Settings"]'); time.sleep(1.5)
        def open_spaces():
            if page.locator(dlg).count() == 0:
                page.locator('button[aria-label="Settings"]').first.click(); time.sleep(0.9)
            page.locator(dlg).get_by_text('Spaces', exact=True).first.click(); time.sleep(0.5)
        # 1. the bug: type then Escape — repeated 5 times
        for i in range(5):
            open_spaces()
            box = page.locator(dlg + ' input[placeholder="Unnamed"]').first
            box.click(); time.sleep(0.15)
            page.keyboard.type('Typo'); time.sleep(0.1)
            page.keyboard.press('Escape'); time.sleep(1.6)
            still = page.locator(dlg).count() > 0
            val = box.input_value() if still else '(settings gone)'
            check(f'run {i+1}: Escape in name box keeps Settings open', still, f'box now "{val}"')
            check(f'run {i+1}: name unchanged', (vault / 'Biology').is_dir() and not (vault / 'Typo').exists())
            if still:
                check(f'run {i+1}: box let go of the keys', page.evaluate('document.activeElement?.placeholder') != 'Unnamed')
        # 2. control: a second Escape (box no longer focused) closes Settings
        open_spaces()
        page.locator(dlg + ' input[placeholder="Unnamed"]').first.click(); time.sleep(0.1)
        page.keyboard.type('x'); page.keyboard.press('Escape'); time.sleep(0.5)
        page.keyboard.press('Escape'); time.sleep(1.6)
        check('second Escape closes Settings', page.locator(dlg).count() == 0)
        # 3. control: Enter still renames, and Escape after closes Settings
        open_spaces()
        box = page.locator(dlg + ' input[placeholder="Unnamed"]').first
        box.click(); time.sleep(0.1); page.keyboard.type('Botany'); page.keyboard.press('Enter'); time.sleep(1.5)
        check('Enter renames the folder', (vault / 'Botany').is_dir() and not (vault / 'Biology').exists())
        page.keyboard.press('Escape'); time.sleep(1.6)
        check('Escape after Enter closes Settings', page.locator(dlg).count() == 0)
        # 4. claim released: the box focused, clicked away (blur), then Escape closes Settings
        open_spaces()
        page.locator(dlg + ' input[placeholder="Unnamed"]').first.click(); time.sleep(0.1)
        page.locator(dlg).get_by_text('Spaces', exact=True).first.click(); time.sleep(0.3)
        page.keyboard.press('Escape'); time.sleep(1.6)
        check('after clicking away from the box, Escape closes Settings', page.locator(dlg).count() == 0)
        errs = [l for l in (WORK / 'app.log').read_text(errors='ignore').splitlines() if 'Uncaught' in l]
        check('no uncaught errors', not errs, '; '.join(errs[:2]))
finally:
    lab.stop(proc)
print('ALL PASS' if all(res) else f'{res.count(False)} FAIL')
