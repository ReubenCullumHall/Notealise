"""Setting packs — the mock-up screenshots (2026-12-15). Seeds one space per proposed pack with
the pack's look written straight into settings.json, opens the same sample note in each, and
takes light + dark shots of the REAL app. Also shoots Settings → Look and Settings → Spaces as
they are today. Usage (Mac): WORK=<build dir from tools/app-check/build.sh> python3 shoot_packs.py <port> <out dir>
"""
import json, os, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'app-check'))
import lab
from playwright.sync_api import sync_playwright
from packs import PACKS, SAMPLE, REVISION_DARK_BOLD
import copy

WORK = Path(os.environ['WORK']); port = int(sys.argv[1]); OUT = Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
vault = WORK / 'vault'; ud = WORK / 'ud'

names = ['No pack'] + [p['name'] for p in PACKS] + ['Revision dark']
import shutil
if vault.exists():
    shutil.rmtree(vault)
(vault / '.mdnotes').mkdir(parents=True)
for n in names:
    (vault / n).mkdir()
    (vault / n / 'Sample.md').write_text(SAMPLE)
    (vault / n / 'Photosynthesis.md').write_text('# Photosynthesis\n\nLight in, sugar out.\n')
spaces = [{'folder': 'No pack', 'emoji': ''}] + [dict({'folder': p['name']}, **p['look']) for p in PACKS]
rdark = copy.deepcopy(next(p for p in PACKS if p['name'] == 'Revision')['look'])
rdark['formatColors']['bold'] = {'tc': '', 'hl': REVISION_DARK_BOLD}
spaces.append(dict({'folder': 'Revision dark'}, **rdark))
(vault / '.mdnotes' / 'settings.json').write_text(json.dumps(
    {'spaces': spaces, 'activeSpaceFolder': 'No pack', 'playStartupAnimation': False}))
lab.profile(ud, vault)
os.environ.setdefault('LAB_SIZE', '1280x820')
proc, _ = lab.launch(ud, port, WORK / 'app.log')
try:
    with sync_playwright() as p:
        b, page = lab.connect(p, port)
        page.wait_for_selector('button[aria-label="Settings"]'); time.sleep(2)
        for fid in ('ibm-plex-sans', 'lora', 'lexend'):
            try:
                r = page.evaluate('(id) => window.api.downloadFont(id)', fid)
                print('font', fid, str(r)[:80], flush=True)
            except Exception as e:
                print('font FAIL', fid, e, flush=True)
        time.sleep(1)
        for scheme in ('light', 'dark'):
            page.emulate_media(color_scheme=scheme); time.sleep(0.6)
            for n in names:
                if n == 'Revision dark': continue
                src = 'Revision dark' if (n == 'Revision' and scheme == 'dark') else n
                page.locator(f'button[aria-pressed][data-tip="{src}"]').first.click(); time.sleep(0.9)
                page.locator('.tree-title', has_text='Sample').first.click()
                page.wait_for_selector('.cm-content'); time.sleep(1.4)
                slug = n.lower().replace(' ', '-')
                page.screenshot(path=str(OUT / f'note-{slug}-{scheme}.png'))
                print('shot', slug, scheme, flush=True)
        page.emulate_media(color_scheme='light'); time.sleep(0.4)
        page.locator('button[aria-pressed][data-tip="No pack"]').first.click(); time.sleep(0.8)
        dlg = 'div[role="dialog"][aria-label="Settings"]'
        page.locator('button[aria-label="Settings"]').first.click(); time.sleep(1)
        page.screenshot(path=str(OUT / 'settings-open.png'))
        for tab in ('Look', 'Spaces'):
            loc = page.locator(dlg).get_by_text(tab, exact=True)
            if loc.count():
                loc.first.click(); time.sleep(0.8)
                page.screenshot(path=str(OUT / f'settings-{tab.lower()}.png'))
                print('shot settings', tab, flush=True)
        # what the left list of Settings pages is called, for the placement options
        nav = page.evaluate("""() => [...document.querySelectorAll('div[role=dialog][aria-label=Settings] nav button, div[role=dialog][aria-label=Settings] [role=tab]')].map(b => b.textContent.trim()).filter(Boolean)""")
        print('NAV', nav, flush=True)
finally:
    lab.stop(proc)
