"""Start and stop a scratch app for a safety-net robot (Mac, Python 3.9).

    from scratch import launch, stop
    proc = launch(work, port, vault, env={'SAFETY_DIR': ...})   # returns once the sidebar is usable
    ...
    stop(proc)

The app is $WORK/out/main/index.js (tools/safety-net/run.py links WORK/out to its one build) on its own
profile WORK/ud, its window hidden by tools/app-check/quiet.cjs, plus tools/safety-net/hook.cjs.
Refuses a port that is already taken: that is someone else's app, and the robot would drive THEIR window.
"""
import json, os, signal, subprocess, time, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent
QUIET = TOOLS / 'app-check/quiet.cjs'
HOOK = HERE / 'hook.cjs'
ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'


def port_busy(port):
    return subprocess.run(['lsof', '-nP', f'-iTCP:{port}', '-sTCP:LISTEN'], capture_output=True).returncode == 0


def launch(work, port, vault, env=None, size='1280x900', ready_timeout=60):
    work, vault = Path(work), Path(vault)
    if port_busy(port):
        raise SystemExit(f'port {port} is already in use by another app — not starting (it would drive that window)')
    ud = work / 'ud'
    ud.mkdir(parents=True, exist_ok=True)
    (ud / 'config.json').write_text(json.dumps({'vaultPath': str(vault), 'hasOnboarded': True}))
    e = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    e['NODE_OPTIONS'] = f'--require "{QUIET}" --require "{HOOK}"'
    e['LAB_SIZE'] = size
    e.update(env or {})
    log = open(work / 'app.log', 'w')
    proc = subprocess.Popen([str(ELECTRON), str(work / 'out/main/index.js'), f'--user-data-dir={ud}',
                             f'--remote-debugging-port={port}', '--mute-audio',
                             '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
                             '--disable-background-timer-throttling'],
                            env=e, stdout=log, stderr=subprocess.STDOUT)
    t0 = time.time()
    while time.time() - t0 < ready_timeout:
        if proc.poll() is not None:
            raise SystemExit(f'the app quit at launch — see {work / "app.log"}')
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version', timeout=1).read()
            break
        except Exception:
            time.sleep(0.3)
    else:
        stop(proc)
        raise SystemExit(f'the app never opened port {port}')
    if 'Address already in use' in (work / 'app.log').read_text(errors='ignore'):
        stop(proc)
        raise SystemExit(f'port {port} was taken as the app started — stopped')
    try:
        wait_ready(port, ready_timeout - (time.time() - t0))
    except BaseException:
        stop(proc)  # never leave a test app running behind a failed start
        raise
    return proc


def wait_ready(port, timeout):
    """Until a note row shows and the opening splash no longer covers the sidebar (CLAUDE.md gotcha 2026-12-15)."""
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        br = p.chromium.connect_over_cdp(f'http://127.0.0.1:{port}')
        t0 = time.time()
        # the debug port opens before the window does
        while not [x for c in br.contexts for x in c.pages] and time.time() - t0 < max(timeout, 10):
            time.sleep(0.3)
        pages = [x for c in br.contexts for x in c.pages]
        if not pages:
            raise SystemExit('the app opened no window')
        pg = pages[0]
        while time.time() - t0 < max(timeout, 10):
            ok = pg.evaluate("""() => !!document.querySelector('.tree-title') &&
                !!document.elementFromPoint(100, 300)?.closest('aside')""")
            if ok:
                break
            time.sleep(0.3)
        time.sleep(0.8)


def stop(proc):
    if proc.poll() is None:
        proc.send_signal(signal.SIGTERM)
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()
