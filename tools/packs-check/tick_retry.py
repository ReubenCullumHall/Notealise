"""Ticking a pack on a connection that drops now and then: the first two requests for its font fail, the third
gets through. PASS: the card never says "Couldn't get…", and the note is drawn in the font. Found on Windows
2026-12-18 (a tick tried once, and this PC dropped 3 in 5 connections to the font site).

    WORK=<scratch build: out/ + node_modules> python3 tick_retry.py <free port>"""
import json, os, shutil, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
WIN = sys.platform == 'win32'
WORK = Path(os.environ['WORK'])
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 9595
ELECTRON = (REPO / 'node_modules/electron/dist/electron.exe') if WIN else \
    Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
S = WORK / 'tick-retry'
shutil.rmtree(S, ignore_errors=True)
v, ud = S / 'vault', S / 'ud'
(v / 'Biology').mkdir(parents=True); (v / '.mdnotes').mkdir(); ud.mkdir()
with open(v / 'Biology/Sample.md', 'w', encoding='utf-8', newline='\n') as f:
    f.write('# Rates of reaction\n\n**Bold words** and plain words.\n')
(v / '.mdnotes/settings.json').write_text(json.dumps({'spaces': [{'folder': 'Biology'}], 'activeSpaceFolder': 'Biology', 'playStartupAnimation': False}))
(ud / 'config.json').write_text(json.dumps({'vaultPath': str(v), 'hasOnboarded': True}))
for h in (REPO / 'tools/app-check/quiet.cjs', HERE / 'failfonts.cjs'):
    shutil.copy(h, S / h.name)
try:
    socket.create_connection(('127.0.0.1', PORT), 0.3).close()
    raise SystemExit(f'port {PORT} is taken — pass another')
except OSError:
    pass
env = {k: x for k, x in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
env.update(NODE_OPTIONS=f'--require {(S / "quiet.cjs").as_posix()} --require {(S / "failfonts.cjs").as_posix()}',
           FAIL_FONTS='0', FAIL_FONTS_FIRST='2', FONT_LOG=str(S / 'font-requests.txt'), LAB_SIZE='1280x860')
proc = subprocess.Popen([str(ELECTRON), str(WORK / 'out/main/index.js'), f'--user-data-dir={ud}', f'--remote-debugging-port={PORT}',
                         '--mute-audio'], env=env, stdout=open(S / 'app.log', 'a'), stderr=subprocess.STDOUT)
LOADED = "[...document.fonts].some(f => f.family.replace(/\"/g, '') === 'IBM Plex Sans' && f.status === 'loaded')"
res, said = [], []
try:
    with sync_playwright() as p:
        for _ in range(80):
            try:
                b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}'); break
            except Exception:
                time.sleep(0.5)
        pg = next(x for c in b.contexts for x in c.pages if not x.url.startswith('devtools'))
        pg.wait_for_selector('aside .tree-row', timeout=30000); time.sleep(1.5)
        pg.locator('aside .tree-row', has_text='Sample').first.click(); time.sleep(1)
        pg.locator('button[aria-label="Settings"]').click(); time.sleep(1)
        pg.locator('[role="dialog"] button', has_text='Spaces').first.click(); time.sleep(0.8)
        pg.locator('[role="dialog"] button', has_text='Packs').first.click(); time.sleep(0.6)
        card = pg.locator('[role="dialog"] [role="checkbox"]', has_text='Maths').first
        card.click()
        t0 = time.time()
        while time.time() - t0 < 30 and not pg.evaluate(LOADED):
            said.append(card.inner_text().split('\n')[-1]); time.sleep(0.25)
        said.append(card.inner_text().split('\n')[-1])
        res.append(('ticked with the first two tries dropping: the font arrives and the note is drawn in it',
                    pg.evaluate(LOADED), f'after {time.time() - t0:.1f}s'))
        res.append(('…and the card never said it couldn\'t get the font', not any('Couldn' in s for s in said),
                    ' | '.join(sorted(set(said)))[:160]))
        b.close()
finally:
    if WIN:
        subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], capture_output=True)
    else:
        proc.kill()
print('font site requests:', *[' ' + t for t in ((S / 'font-requests.txt').read_text().splitlines() if (S / 'font-requests.txt').exists() else [])], sep='\n')
for name, ok, d in res:
    print(('PASS  ' if ok else 'FAIL  ') + name + (f'  [{d}]' if d else ''), flush=True)
sys.exit(0 if all(r[1] for r in res) else 1)
