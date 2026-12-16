"""Setting packs — the real-app check (2026-12-15). One hidden window, numbered checks:
tick / untick / switch on one space (Settings → Spaces), the note it paints, Revision's highlight
in light vs dark, Look → Every space, Save as a pack (and Escape in its name box), the new-space line.
Usage (Mac): WORK=<build dir from tools/app-check/build.sh> python3 check.py <port> <shots dir>
"""
import json, os, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'app-check'))
import lab
from playwright.sync_api import sync_playwright

WORK = Path(os.environ['WORK']); port = int(sys.argv[1]); SHOTS = Path(sys.argv[2]); SHOTS.mkdir(parents=True, exist_ok=True)
vault = WORK / 'vault'; ud = WORK / 'ud'
SAMPLE = """# Rates of reaction

**Bold words stand out**, *italic ones lean quietly*, and [a web link](https://example.com).

## What changes the rate

- Temperature
"""
import shutil
if vault.exists():
    shutil.rmtree(vault)
(vault / '.mdnotes').mkdir(parents=True)
for n in ('Biology', 'Journal'):
    (vault / n).mkdir()
    (vault / n / 'Sample.md').write_text(SAMPLE)
red = {k: {'tc': '', 'hl': ''} for k in ('h1', 'h2', 'h3', 'h4', 'bold', 'italic', 'underline', 'strike', 'noteLink', 'webLink')}
red['h1'] = {'tc': '#ff0000', 'hl': ''}
(vault / '.mdnotes' / 'settings.json').write_text(json.dumps({
    'spaces': [{'folder': 'Biology', 'font': 'fraunces', 'density': 'large', 'formatColors': red, 'pageLook': 'dots'},
               {'folder': 'Journal', 'density': 'compact'}],
    'activeSpaceFolder': 'Biology', 'playStartupAnimation': False}))
lab.profile(ud, vault)
os.environ.setdefault('LAB_SIZE', '1280x860')

res = []
def check(n, ok, d=''):
    res.append(ok); print(('PASS ' if ok else 'FAIL ') + n + (f' [{d}]' if d else ''), flush=True)
def disk():
    return json.loads((vault / '.mdnotes' / 'settings.json').read_text())
def sp(name):
    return next(s for s in disk()['spaces'] if s['folder'] == name)

dlg = 'div[role="dialog"][aria-label="Settings"]'
proc, _ = lab.launch(ud, port, WORK / 'app.log')
try:
    with sync_playwright() as p:
        b, page = lab.connect(p, port)
        page.wait_for_selector('button[aria-label="Settings"]'); time.sleep(2.5)
        page.emulate_media(color_scheme='light', reduced_motion='reduce'); time.sleep(0.6)

        def settings(tab):
            if page.locator(dlg).count() == 0:
                page.locator('button[aria-label="Settings"]').first.click(); time.sleep(1.1)
            page.locator(dlg).get_by_text(tab, exact=True).first.click(); time.sleep(0.8)
        fold = dlg + ' button[aria-controls="disclosure-packs"]'
        def open_packs():
            f = page.locator(fold).first
            if f.get_attribute('aria-expanded') != 'true':
                f.click(); time.sleep(0.5)
        def card(name):
            return page.locator(dlg + ' button[role="checkbox"]', has_text=name).first
        def close():
            page.keyboard.press('Escape'); time.sleep(1.6)

        # 1 — tick Maths on Biology
        settings('Spaces')
        page.locator(dlg).get_by_text('Biology', exact=True).first.click(); time.sleep(0.6)
        check('1 Packs is a closed fold on Spaces', page.locator(fold).count() == 1 and page.locator(fold).first.get_attribute('aria-expanded') == 'false' and card('Maths').count() == 0)
        page.locator(fold).first.scroll_into_view_if_needed(); page.screenshot(path=str(SHOTS / '0-closed-fold.png'))
        open_packs()
        check('1 opening it shows the cards', card('Maths').count() == 1)
        card('Maths').scroll_into_view_if_needed(); card('Maths').click(); time.sleep(1.5)
        s = sp('Biology')
        check('1 Maths ticked: graph paper, Plex, compact', (s.get('pageLook'), s.get('font'), s.get('density')) == ('graph', 'ibm-plex-sans', 'compact'), str((s.get('pageLook'), s.get('font'), s.get('density'))))
        check('1 remembers the look from before', (s.get('pack') or {}).get('before', {}).get('font') == 'fraunces')
        check('1 card shows ticked', card('Maths').get_attribute('aria-checked') == 'true')
        check('1 the closed fold says Maths is on', 'Maths is on' in page.locator(fold).first.inner_text())
        check('1 theme and corners untouched', s.get('theme', 'system') == 'system' and s.get('corners', 'rounded') == 'rounded')
        check('1 Journal space untouched', sp('Journal').get('pack') is None)
        page.screenshot(path=str(SHOTS / '1-maths-ticked-settings.png'))
        close()
        page.locator('.tree-title', has_text='Sample').first.click(); page.wait_for_selector('.cm-content'); time.sleep(1.5)
        look = page.evaluate("() => document.documentElement.dataset.pageLook || getComputedStyle(document.documentElement).getPropertyValue('--fmt-h1-tc')")
        h1 = page.evaluate("() => getComputedStyle(document.documentElement).getPropertyValue('--fmt-h1-tc').trim()")
        check('1 note paints Maths’ heading colour (palette sky)', h1 != '' and h1 != '#ff0000', h1)
        page.screenshot(path=str(SHOTS / '1-maths-note.png'))

        # 2 — untick: back to exactly how it was
        settings('Spaces')
        open_packs()
        card('Maths').scroll_into_view_if_needed(); card('Maths').click(); time.sleep(1.5)
        s = sp('Biology')
        check('2 untick: font, sidebar, page, heading colour back', (s.get('font'), s.get('density'), s.get('pageLook'), s['formatColors']['h1']['tc']) == ('fraunces', 'large', 'dots', '#ff0000'), str((s.get('font'), s.get('density'), s.get('pageLook'), s['formatColors']['h1']['tc'])))
        check('2 untick: no pack', s.get('pack') is None)

        # 3 — switch packs: Writing then Revision
        card('Writing').click(); time.sleep(1.2)
        card('Revision').click(); time.sleep(1.5)
        s = sp('Biology')
        check('3 switch: Revision on, Writing off', card('Revision').get_attribute('aria-checked') == 'true' and card('Writing').get_attribute('aria-checked') == 'false')
        check('3 switch: font back to yours (Revision sets none)', s.get('font') == 'fraunces', s.get('font'))
        check('3 switch: still remembers the first look', s['pack']['before'].get('pageLook') == 'dots')
        close()

        # 4 — Revision's bold highlight: a different shade in dark
        page.locator('.tree-title', has_text='Sample').first.click(); time.sleep(1.0)
        def bold_bg():
            return page.evaluate("""() => { const el = [...document.querySelectorAll('.cm-content *')].find(e => e.textContent === 'Bold words stand out' && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'); return el ? getComputedStyle(el).backgroundColor : 'none' }""")
        light_bg = bold_bg(); page.screenshot(path=str(SHOTS / '4-revision-light.png'))
        page.emulate_media(color_scheme='dark'); time.sleep(1.0)
        dark_bg = bold_bg(); page.screenshot(path=str(SHOTS / '4-revision-dark.png'))
        check('4 bold has a highlight', light_bg != 'none', light_bg)
        check('4 dark highlight is a different (darker) shade', dark_bg not in ('none', light_bg), f'{light_bg} -> {dark_bg}')
        page.emulate_media(color_scheme='light'); time.sleep(0.6)

        # 5 — Look → Every space: Journal on both, then off, each back to its own
        settings('Look')
        page.locator(dlg).get_by_text('Every space', exact=True).first.click(); time.sleep(0.6)
        check('5 Packs is a closed fold on Every space', page.locator(fold).first.get_attribute('aria-expanded') == 'false')
        open_packs()
        card('Journal').scroll_into_view_if_needed()
        check('5 Packs above Theme on Every space', card('Journal').count() == 1)
        page.screenshot(path=str(SHOTS / '5-every-space-before.png'))
        card('Journal').click(); time.sleep(1.5)
        check('5 Journal on every space', sp('Biology')['pack']['id'] == 'journal' and sp('Journal')['pack']['id'] == 'journal')
        check('5 the fold says so', 'Journal is on in every space' in page.locator(fold).first.inner_text())
        page.locator(fold).first.click(); time.sleep(0.5)
        page.screenshot(path=str(SHOTS / '5-every-space-closed.png'))
        open_packs()
        check('5 Biology still remembers its first look', sp('Biology')['pack']['before'].get('pageLook') == 'dots')
        page.screenshot(path=str(SHOTS / '5-every-space-journal.png'))
        card('Journal').click(); time.sleep(1.5)
        check('5 untick: each space back to its own', sp('Biology').get('font') == 'fraunces' and sp('Journal').get('density') == 'compact' and sp('Biology').get('density') == 'large')

        # 6 — Save as a pack; Escape cancels the name, not Settings
        settings('Spaces')
        page.locator(dlg).get_by_text('Biology', exact=True).first.click(); time.sleep(0.6)
        open_packs()
        page.locator(dlg + ' button', has_text='Save as a pack').first.click(); time.sleep(0.4)
        page.keyboard.type('Bio look'); page.keyboard.press('Escape'); time.sleep(1.6)
        check('6 Escape keeps Settings open', page.locator(dlg).count() == 1)
        check('6 Escape drops the name', (disk().get('userPacks') or []) == [])
        page.locator(dlg + ' button', has_text='Save as a pack').first.click(); time.sleep(0.4)
        page.keyboard.type('Bio look'); page.keyboard.press('Enter'); time.sleep(1.5)
        ups = disk().get('userPacks') or []
        check('6 saved as your own pack', len(ups) == 1 and ups[0]['name'] == 'Bio look' and ups[0]['look'].get('font') == 'fraunces', str(ups)[:120])
        check('6 its card shows', card('Bio look').count() == 1)
        page.screenshot(path=str(SHOTS / '6-own-pack.png'))

        # 7 — a new space gets the "start it with a pack" line; Skip hides it
        page.locator(dlg + ' .space-add').first.click(); time.sleep(2.0)
        line = page.locator(dlg).get_by_text('New space — start it with a pack', exact=False)
        check('7 new space opens the Packs fold by itself', page.locator(fold).first.get_attribute('aria-expanded') == 'true')
        check('7 new space shows the pack line', line.count() == 1)
        page.screenshot(path=str(SHOTS / '7-new-space.png'))
        page.locator(dlg + ' button', has_text='Skip').first.click(); time.sleep(0.5)
        check('7 Skip hides it', line.count() == 0)

        errs = [l for l in (WORK / 'app.log').read_text(errors='ignore').splitlines() if 'Uncaught' in l or 'crashed' in l]
        check('no uncaught errors', not errs, '; '.join(errs[:2]))
finally:
    lab.stop(proc)
print('ALL PASS' if all(res) else f'{res.count(False)} FAIL of {len(res)}')
