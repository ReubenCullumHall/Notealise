"""A pack ticked while its font can't download (offline, or a dropped connection), then the app reopened online.
PASS: the font is fetched when the space opens, and the note is drawn in it. Found on Windows 2026-12-18: the pack
stayed on in the fallback font for good, with no message and no second try.

    WORK=<scratch build: out/ + node_modules> python3 offline_font.py <free port> [Maths|"Easy reading"]

A third launch is the look-alike: the font is there now, so opening the space must ask the font site for nothing.

One hidden window (tools/app-check/quiet.cjs), its own profile and notes folder under $WORK/offline-font.
failfonts.cjs (beside this file) makes the font site unreachable for the first launch only."""
import json, os, shutil, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
WIN = sys.platform == 'win32'
WORK = Path(os.environ['WORK'])
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 9594
PACK = sys.argv[2] if len(sys.argv) > 2 else 'Maths'
FONT = {'Maths': ('ibm-plex-sans', 'IBM Plex Sans'), 'Easy reading': ('lexend', 'Lexend')}[PACK]
ELECTRON = (REPO / 'node_modules/electron/dist/electron.exe') if WIN else \
    Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
S = WORK / 'offline-font'
shutil.rmtree(S, ignore_errors=True)
v, ud = S / 'vault', S / 'ud'
(v / 'Biology').mkdir(parents=True); (v / '.mdnotes').mkdir(); ud.mkdir()
with open(v / 'Biology/Sample.md', 'w', encoding='utf-8', newline='\n') as f:
    f.write('# Rates of reaction\n\n**Bold words** and plain words.\n')
(v / '.mdnotes/settings.json').write_text(json.dumps({'spaces': [{'folder': 'Biology'}], 'activeSpaceFolder': 'Biology', 'playStartupAnimation': False}))
(ud / 'config.json').write_text(json.dumps({'vaultPath': str(v), 'hasOnboarded': True}))
# NODE_OPTIONS can't take a path with spaces (the OneDrive folder has them): the hooks go beside the profile.
for h in (REPO / 'tools/app-check/quiet.cjs', HERE / 'failfonts.cjs'):
    shutil.copy(h, S / h.name)
try:
    socket.create_connection(('127.0.0.1', PORT), 0.3).close()
    raise SystemExit(f'port {PORT} is taken — pass another')
except OSError:
    pass


def launch(fail):
    env = {k: x for k, x in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    env['NODE_OPTIONS'] = f'--require {(S / "quiet.cjs").as_posix()} --require {(S / "failfonts.cjs").as_posix()}'
    env['FAIL_FONTS'] = '1' if fail else '0'
    env['FONT_LOG'] = str(S / 'font-requests.txt')
    env['LAB_SIZE'] = '1280x860'
    return subprocess.Popen([str(ELECTRON), str(WORK / 'out/main/index.js'), f'--user-data-dir={ud}',
                             f'--remote-debugging-port={PORT}', '--mute-audio'], env=env,
                            stdout=open(S / 'app.log', 'a'), stderr=subprocess.STDOUT)


def close(proc):
    if WIN:
        subprocess.run(['taskkill', '/PID', str(proc.pid)], capture_output=True)   # the window's X (no /T)
    else:
        proc.terminate()
    try:
        proc.wait(20)
    except subprocess.TimeoutExpired:
        subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], capture_output=True) if WIN else proc.kill()


def page(p):
    for _ in range(80):
        try:
            b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}'); break
        except Exception:
            time.sleep(0.5)
    pg = next(x for c in b.contexts for x in c.pages if not x.url.startswith('devtools'))
    pg.wait_for_selector('aside .tree-row', timeout=30000)
    time.sleep(1.5)
    return b, pg


LOADED = "[...document.fonts].some(f => f.family.replace(/\"/g, '') === '%s' && f.status === 'loaded')" % FONT[1]
fonts = lambda: sorted(x.name for x in (ud / 'fonts/downloaded').iterdir()) if (ud / 'fonts/downloaded').exists() else []
res = []
proc = launch(True)
try:
    with sync_playwright() as p:
        b, pg = page(p)
        pg.locator('aside .tree-row', has_text='Sample').first.click(); time.sleep(1)
        pg.locator('button[aria-label="Settings"]').click(); time.sleep(1)
        pg.locator('[role="dialog"] button', has_text='Spaces').first.click(); time.sleep(0.8)
        pg.locator('[role="dialog"] button', has_text='Packs').first.click(); time.sleep(0.6)
        pg.locator('[role="dialog"] [role="checkbox"]', has_text=PACK).first.click()
        card = pg.locator('[role="dialog"] [role="checkbox"]', has_text=PACK).first
        t0 = time.time()   # a tick tries the font a few times (~20 s) before it says it couldn't
        while time.time() - t0 < 45 and 'Couldn' not in card.inner_text():
            time.sleep(0.5)
        said = card.inner_text()
        res.append((f'setup: offline, {PACK} ticks and says it couldn\'t get the font',
                    card.get_attribute('aria-checked') == 'true' and 'Couldn' in said and not fonts(), said.replace('\n', ' / ')[-90:]))
        b.close()
    close(proc)
    proc = launch(False)
    with sync_playwright() as p:
        b, pg = page(p)
        t0 = time.time()
        while time.time() - t0 < 75 and not pg.evaluate(LOADED):
            time.sleep(0.5)
        ok = pg.evaluate(LOADED) and f'{FONT[0]}.woff2' in fonts()
        why = '' if ok else ' — the site itself, asked now: ' + str(pg.evaluate("(id) => window.api.downloadFont(id).then(r => r.ok ? 'answers' : r.error)", FONT[0]))
        res.append(('reopened online: the font is fetched and the note is drawn in it', ok,
                    f'loaded={pg.evaluate(LOADED)} downloaded={fonts()} after {time.time() - t0:.1f}s{why}'))
        b.close()
    close(proc)
    before = len((S / 'font-requests.txt').read_text().splitlines()) if (S / 'font-requests.txt').exists() else 0
    proc = launch(False)
    with sync_playwright() as p:
        b, pg = page(p)
        time.sleep(8)
        after = len((S / 'font-requests.txt').read_text().splitlines()) if (S / 'font-requests.txt').exists() else 0
        res.append(('opened again with the font already here: nothing is fetched, the note still uses it',
                    after == before and pg.evaluate(LOADED), f'new requests={after - before}, loaded={pg.evaluate(LOADED)}'))
        b.close()
finally:
    close(proc) if proc.poll() is None else None
tries = (S / 'font-requests.txt').read_text().splitlines() if (S / 'font-requests.txt').exists() else []
print('font site requests:', *[' ' + t for t in tries], sep='\n')
for name, ok, d in res:
    print(('PASS  ' if ok else 'FAIL  ') + name + (f'  [{d}]' if d else ''), flush=True)
sys.exit(0 if all(r[1] for r in res) else 1)
