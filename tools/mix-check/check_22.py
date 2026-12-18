import sys, time, json, os, shutil, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
S = Path(os.environ.get('WORK', '/tmp/mix-check'))  # holds the scratch build (out/) and the test folders
shutil.copy(Path(__file__).resolve().parents[1] / 'app-check/quiet.cjs', S / 'quiet.cjs')  # no spaces in its path
ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
build = Path(sys.argv[1]); tag = sys.argv[2]
V = S / f'vault-22-{tag}'
LEVEL = "Array.from(document.querySelectorAll('aside .tree-row')).filter(r => (r.dataset.rowPath||'').startsWith('Trips/')).map(r => r.dataset.rowPath.slice(6).replace(/\\.md$/, ''))"
if V.exists(): shutil.rmtree(V)
(V / 'Trips').mkdir(parents=True); (V / 'Study').mkdir()
for n in ('Alpha', 'Bravo', 'Charlie'): (V / f'Trips/{n}.md').write_text(f'# {n}\n')
(V / '.mdnotes').mkdir()
(V / '.mdnotes/settings.json').write_text(json.dumps({'spaces': [{'folder': 'Trips'}, {'folder': 'Study'}], 'activeSpaceFolder': 'Trips', 'playStartupAnimation': False}))
procs = []
def launch(who, port):
    ud = S / f'ud-22-{tag}-{who}'
    if ud.exists(): shutil.rmtree(ud)
    ud.mkdir(parents=True); (ud / 'config.json').write_text(json.dumps({'vaultPath': str(V), 'hasOnboarded': True}))
    env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    env['NODE_OPTIONS'] = f'--require {S / "quiet.cjs"}'
    procs.append(subprocess.Popen([str(ELECTRON), str(build / 'out/main/index.js'), f'--user-data-dir={ud}', f'--remote-debugging-port={port}', '--mute-audio'], env=env, stdout=open(S / f'22-{tag}-{who}.log', 'w'), stderr=subprocess.STDOUT))
def page(pw, port):
    for _ in range(80):
        try: b = pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}'); break
        except Exception: time.sleep(0.5)
    pg = next(x for c in b.contexts for x in c.pages if not x.url.startswith('devtools'))
    for _ in range(60):
        if pg.evaluate("(() => { const e = document.elementFromPoint(100, 300); return !!(e && e.closest('aside')) })()"): break
        time.sleep(0.25)
    time.sleep(1.5)
    return pg
try:
    launch('here', 9476); launch('other', 9477)
    with sync_playwright() as pw:
        here, other = page(pw, 9476), page(pw, 9477)
        other.locator('[data-tip^="New note"]').first.click()
        time.sleep(1.5)
        print(tag, 'the other computer shows:', other.evaluate(LEVEL))
        time.sleep(5)
        print(tag, 'this one shows, untouched:', here.evaluate(LEVEL))
finally:
    for p in procs: p.terminate()
