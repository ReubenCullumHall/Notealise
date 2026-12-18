import sys, time, json, os, shutil, subprocess, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pathlib import Path
from playwright.sync_api import sync_playwright
S = Path(os.environ.get('WORK', '/tmp/mix-check'))  # holds the scratch build (out/) and the test folders
shutil.copy(Path(__file__).resolve().parents[1] / 'app-check/quiet.cjs', S / 'quiet.cjs')  # no spaces in its path
ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
build = Path(sys.argv[1]); tag = sys.argv[2] + ('-pins' if os.environ.get('PINS') else '')
V = S / f'vault-mix-{tag}'
LEVEL = "Array.from(document.querySelectorAll('aside .tree-row')).filter(r => (r.dataset.rowPath||'').startsWith('Trips/') && r.dataset.rowPath.split('/').length === 2).map(r => r.dataset.rowPath.slice(6).replace(/\\.md$/, ''))"

def seed():
    if V.exists(): shutil.rmtree(V)
    for d in ('Trips/A', 'Trips/B', 'Study'): (V / d).mkdir(parents=True)
    for n in ('n1', 'n2', 'n3'): (V / f'Trips/{n}.md').write_text(f'# {n}\n')
    (V / '.mdnotes').mkdir()
    (V / '.mdnotes/workspace.json').write_text(json.dumps({'entries': {'Trips/n1.md': {'order': 0}, 'Trips/A': {'order': 1}, 'Trips/n2.md': {'order': 2}, 'Trips/B': {'order': 3}, 'Trips/n3.md': {'order': 4}}, 'trash': [], 'recovery': []}))
    mix(False)

def mix(on):
    p = V / '.mdnotes/settings.json'
    s = json.loads(p.read_text()) if p.exists() else {'spaces': [{'folder': 'Trips'}, {'folder': 'Study'}], 'activeSpaceFolder': 'Trips', 'playStartupAnimation': False}
    for sp in s['spaces']: sp['freeArrange'] = on
    p.write_text(json.dumps(s)); time.sleep(1.1)

def run(fn, port=9475):
    ud = S / f'ud-mix-{tag}'
    if not ud.exists():
        ud.mkdir(parents=True); (ud / 'config.json').write_text(json.dumps({'vaultPath': str(V), 'hasOnboarded': True}))
    env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    env['NODE_OPTIONS'] = f'--require {S / "quiet.cjs"}'; env['LAB_SIZE'] = '1280x900'
    p = subprocess.Popen([str(ELECTRON), str(build / 'out/main/index.js'), f'--user-data-dir={ud}', f'--remote-debugging-port={port}', '--mute-audio'], env=env, stdout=open(S / f'mix-{tag}.log', 'a'), stderr=subprocess.STDOUT)
    try:
        with sync_playwright() as pw:
            for _ in range(80):
                try: b = pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}'); break
                except Exception: time.sleep(0.5)
            pg = next(x for c in b.contexts for x in c.pages if not x.url.startswith('devtools'))
            for _ in range(60):
                if pg.evaluate("(() => { const e = document.elementFromPoint(100, 300); return !!(e && e.closest('aside')) })()"): break
                time.sleep(0.25)
            time.sleep(1.5)
            return fn(pg)
    finally:
        p.terminate(); p.wait(); time.sleep(1)

def drag(page, src, dst, frac):
    s, d = src.bounding_box(), dst.bounding_box()
    x, y0, y1 = s['x'] + 60, s['y'] + s['height'] / 2, d['y'] + d['height'] * frac
    page.mouse.move(x, y0); page.mouse.down()
    for k in range(1, 15):
        page.mouse.move(x, y0 + (y1 - y0) * k / 14); time.sleep(0.05)
    for dx in (1, 2, 1):
        page.mouse.move(x + dx, y1); time.sleep(0.15)
    page.mouse.up(); time.sleep(1.6)

if not os.environ.get('PINS'):
  seed()
def off1(pg):
    print('Mix off, at start:      ', pg.evaluate(LEVEL))
    pg.locator('[data-tip^="New note"]').first.click(); time.sleep(2)
    print('…after New note:        ', pg.evaluate(LEVEL))
    row = lambda n: pg.locator(f'aside .tree-row[data-row-path="Trips/{n}.md"]').first
    drag(pg, row('n3'), row('n1'), 0.2)
    print('…after dragging n3 up:  ', pg.evaluate(LEVEL))
if not os.environ.get('PINS'):
  run(off1)
  mix(True)
  run(lambda pg: print('Mix turned ON:          ', pg.evaluate(LEVEL)))
  mix(False)
  run(lambda pg: print('Mix turned OFF again:   ', pg.evaluate(LEVEL)))
