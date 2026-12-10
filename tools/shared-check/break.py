"""Tries to break the shared-settings merge (2026-12-10) in a REAL app window: while the app is open, a
script plays "the other computer" by editing .mdnotes/settings.json and workspace.json the way OneDrive
would deliver them, and the robot uses the app with real clicks. Every verdict is read off the files.

    WORK=/tmp/shared-check bash tools/app-check/build.sh && WORK=/tmp/shared-check python3 tools/shared-check/break.py

Mac (scratch build, off-screen). On Windows run it through tools/windows-check/mac-scripts/run.py.
Pictures go to $WORK/pictures. Exit code = number of FAILs.
"""
import json, os, shutil, signal, subprocess, sys, time, urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

WORK = Path(os.environ.get('WORK', '/tmp/shared-check')).resolve()
OUT = WORK / 'pictures'
PORT = int(os.environ.get('PORT', '9473'))
HERE = Path(__file__).resolve().parent
ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
APP = json.loads(os.environ['APP']) if os.environ.get('APP') else [str(ELECTRON), str(WORK / 'out/main/index.js')]
VAULT, PROFILE = WORK / 'vault', WORK / 'profile'
S, W = VAULT / '.mdnotes' / 'settings.json', VAULT / '.mdnotes' / 'workspace.json'
results = []


def report(ok, name, saw):
    kind = 'PASS' if ok else 'FAIL'
    results.append(kind)
    print(f'{kind:<5} {name} — {saw}', flush=True)


def seed():
    for d in (VAULT, PROFILE):
        if d.exists():
            shutil.rmtree(d)
    for f in ('Maths', 'Physics'):
        (VAULT / f).mkdir(parents=True)
    for n in ('Fractions', 'Angles', 'Graphs'):
        (VAULT / 'Maths' / f'{n}.md').write_text(f'# {n}\n\nWords about {n.lower()}.\n')
    (VAULT / 'Physics' / 'Waves.md').write_text('# Waves\n\nA wave carries energy.\n')
    (VAULT / '.mdnotes' / 'trash').mkdir(parents=True)
    S.write_text(json.dumps({'spaces': [{'folder': 'Maths', 'theme': 'dark'}, {'folder': 'Physics', 'theme': 'dark'}],
                             'activeSpaceFolder': 'Maths', 'playStartupAnimation': False}))
    W.write_text(json.dumps({'entries': {}, 'trash': [], 'recovery': []}))
    PROFILE.mkdir(parents=True)
    (PROFILE / 'config.json').write_text(json.dumps({'vaultPath': str(VAULT), 'hasOnboarded': True}))


def launch(name):
    env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    if sys.platform == 'darwin' and not os.environ.get('SHOW'):
        env['NODE_OPTIONS'] = f'--require "{HERE.parent / "app-check" / "quiet.cjs"}"'
        env['LAB_SIZE'] = '1280x900'
    return subprocess.Popen(APP + [f'--user-data-dir={PROFILE}', f'--remote-debugging-port={PORT}'], env=env,
                            stdout=open(WORK / f'{name}.log', 'w'), stderr=subprocess.STDOUT)


def connect(p, proc):
    end = time.time() + 60
    while time.time() < end and proc.poll() is None:
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json', timeout=0.5) as r:
                if any(t.get('type') == 'page' and t.get('url', '').startswith('file:') for t in json.loads(r.read())):
                    b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}')
                    page = next(pg for c in b.contexts for pg in c.pages if pg.url.startswith('file:'))
                    page.set_default_timeout(15000)
                    page.emulate_media(color_scheme='light', reduced_motion='reduce')
                    page.locator('.tree-title').first.wait_for()
                    return b, page
        except Exception:
            pass
        time.sleep(0.3)
    raise SystemExit('the scratch app never opened')


def stop(proc):
    proc.send_signal(signal.SIGTERM)
    try:
        proc.wait(timeout=15)
    except subprocess.TimeoutExpired:
        proc.kill()


def edit(path, change):
    """The other computer's copy arriving: read, change, write whole."""
    f = json.loads(path.read_text())
    change(f)
    path.write_text(json.dumps(f, indent=2))


def look(folder):
    return next((s.get('theme') for s in json.loads(S.read_text())['spaces'] if s['folder'] == folder), None)


def bin_ids():
    return sorted(t['from'] for t in json.loads(W.read_text())['trash'])


def set_space(page, folder, theme_label):
    page.locator('button[aria-label="Settings"]').first.click()
    page.wait_for_timeout(700)
    page.get_by_text('Spaces', exact=True).first.click()
    page.wait_for_timeout(400)
    page.locator(f'.space-tab[data-tip="{folder}"]').first.click()
    page.wait_for_timeout(800)
    on = page.evaluate("document.querySelector('.space-tab.on')?.dataset.tip")
    if on != folder:
        print(f'      (Settings shows {on!r}, not {folder!r})')
    # By the card's own label, exactly: "Light" also appears in the System card's description.
    page.evaluate('''(label) => [...document.querySelectorAll('.theme-card')]
        .find((c) => c.querySelector('.label-row').innerText.replace('✓', '').trim() === label).click()''', theme_label)
    page.wait_for_timeout(600)
    page.keyboard.press('Escape')
    page.wait_for_timeout(1200)


def bin_row(n, idx):
    (VAULT / '.mdnotes' / 'trash' / f'{idx}-{n}.md').write_text(f'# {n}\n')
    return {'id': idx, 'from': f'Maths/{n}.md', 'name': f'{n}.md', 'type': 'file', 'deletedAt': int(time.time() * 1000)}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    seed()
    with sync_playwright() as p:
        proc = launch('first')
        b, page = connect(p, proc)

        # 1. The other computer turns Physics to Slate; here, Maths is changed with real clicks in Settings.
        edit(S, lambda f: next(s for s in f['spaces'] if s['folder'] == 'Physics').update(theme='slate'))
        set_space(page, 'Maths', 'Light')
        report(look('Maths') == 'light' and look('Physics') == 'slate', 'Look changed here keeps the other computer\'s',
               f'Maths "{look("Maths")}", Physics "{look("Physics")}"')
        page.get_by_role('button', name='2', exact=True).first.click()
        page.wait_for_timeout(1500)
        shown = page.evaluate('document.documentElement.dataset.theme')
        report(shown == 'slate', 'Switching to Physics shows the other computer\'s look', f'the window is drawn "{shown}"')
        page.screenshot(path=str(OUT / '1-physics-slate.png'))

        # 2. Bin a note with its row button while the other computer's Bin row arrives in the same moment.
        page.get_by_role('button', name='1', exact=True).first.click()
        page.wait_for_timeout(1200)
        row = page.locator('.tree-row', has=page.locator('.tree-title', has_text='Fractions')).first
        row.hover()
        row.locator('[data-tip="Move to bin"]').first.click(force=True)
        old = bin_row('Old', 'eeee5555')
        edit(W, lambda f: f['trash'].append(old))
        page.wait_for_timeout(1500)
        report(bin_ids() == ['Maths/Fractions.md', 'Maths/Old.md'], 'Binned here + binned there at once: both kept',
               f'Bin list on disk {bin_ids()}')
        page.locator('[data-tip^="Bin"]').first.click()
        page.wait_for_timeout(1200)
        listed = page.locator('.tree-title').all_inner_texts()
        # KNOWN, not this fix: the window shows the other computer's Bin rows only after its next change or a
        # restart — it never re-reads workspace.json on its own (bug scan 2026-12-07, item 22). Step 6 checks
        # the restart.
        print(f'KNOWN The Bin on screen right away — rows {listed} (the other computer\'s row shows after a restart; item 22)')
        page.screenshot(path=str(OUT / '2-bin.png'))
        page.locator('[data-tip="Back to your notes"]').first.click()
        page.wait_for_timeout(800)

        # 3. OneDrive touches the file (no change) and then a pin is made with real clicks.
        os.utime(W, None)
        row = page.locator('.tree-row', has=page.locator('.tree-title', has_text='Angles')).first
        row.hover()
        row.locator('[data-tip="Pin to favourites"]').first.click(force=True)
        page.wait_for_timeout(1200)
        pinned = json.loads(W.read_text())['entries'].get('Maths/Angles.md', {}).get('pinned')
        report(pinned is True and bin_ids() == ['Maths/Fractions.md', 'Maths/Old.md'], 'A touched file, then a pin: nothing lost',
               f'Angles pinned {pinned}, Bin {bin_ids()}')

        # 4. The settings file arrives cut off; a change is made here meanwhile.
        whole = S.read_text()
        S.write_text(whole[:40])
        set_space(page, 'Physics', 'Extra dark')
        damaged = [n for n in os.listdir(VAULT / '.mdnotes') if n.startswith('settings.damaged-')]
        body = page.locator('body').inner_text()
        report(look('Maths') == 'light' and look('Physics') == 'black' and damaged and "couldn" not in body.lower(),
               'A cut-off settings file during a change: every look kept',
               f'Maths "{look("Maths")}", Physics "{look("Physics")}", damaged copy kept: {bool(damaged)}')
        page.screenshot(path=str(OUT / '4-after-cut-off.png'))

        # 5. Leftovers: no temp files in .mdnotes.
        tmp = [n for n in os.listdir(VAULT / '.mdnotes') if n.endswith('.tmp')]
        report(not tmp, 'No temp files left behind', f'{tmp or "none"}')
        b.close()
        stop(proc)

        # 6. After a restart everything is as it was left.
        proc = launch('second')
        b, page = connect(p, proc)
        page.get_by_role('button', name='2', exact=True).first.click()
        page.wait_for_timeout(1500)
        shown = page.evaluate('document.documentElement.dataset.theme')
        report(shown == 'black' and bin_ids() == ['Maths/Fractions.md', 'Maths/Old.md'], 'After a restart: Physics is Extra dark, Bin kept',
               f'drawn "{shown}", Bin {bin_ids()}')
        page.locator('[data-tip^="Bin"]').first.click()
        page.wait_for_timeout(1200)
        listed = page.locator('.tree-title').all_inner_texts()
        report(any('Old' in t for t in listed) and any('Fractions' in t for t in listed), 'After a restart the Bin shows both',
               f'Bin rows on screen {listed}')
        page.screenshot(path=str(OUT / '6-bin-after-restart.png'))
        b.close()
        stop(proc)

    print(f'\n{results.count("PASS")} passed, {results.count("FAIL")} failed')
    return results.count('FAIL')


if __name__ == '__main__':
    sys.exit(main())
