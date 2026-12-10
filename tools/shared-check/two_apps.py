"""Two real copies of the app open on ONE notes folder at the same time — each with its own profile, so
each is "a computer" with its own file in .mdnotes/sync/ — both clicking. Harsher than two computers
on OneDrive (there a change arrives seconds later; here instantly). Nothing either one does may be lost.

    WORK=/tmp/shared-check bash tools/app-check/build.sh && WORK=/tmp/shared-check python3 tools/shared-check/two_apps.py

Mac (scratch build, both windows off-screen). Exit code = number of FAILs.
"""
import json, os, shutil, signal, subprocess, sys, threading, time, urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

WORK = Path(os.environ.get('WORK', '/tmp/shared-check')).resolve()
OUT = WORK / 'pictures'
HERE = Path(__file__).resolve().parent
ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
APP = [str(ELECTRON), str(WORK / 'out/main/index.js')]
VAULT = WORK / 'vault2'
S, W = VAULT / '.mdnotes' / 'settings.json', VAULT / '.mdnotes' / 'workspace.json'
NOTES = ['Fractions', 'Angles', 'Graphs', 'Algebra', 'Ratios', 'Vectors', 'Primes', 'Circles']
results = []


def report(ok, name, saw):
    results.append('PASS' if ok else 'FAIL')
    print(f'{"PASS" if ok else "FAIL":<5} {name} — {saw}', flush=True)


def seed():
    if VAULT.exists():
        shutil.rmtree(VAULT)
    (VAULT / 'Maths').mkdir(parents=True)
    (VAULT / 'Physics').mkdir()
    for n in NOTES:
        (VAULT / 'Maths' / f'{n}.md').write_text(f'# {n}\n\nWords about {n.lower()}.\n')
    (VAULT / 'Physics' / 'Waves.md').write_text('# Waves\n')
    (VAULT / '.mdnotes').mkdir()
    S.write_text(json.dumps({'spaces': [{'folder': 'Maths', 'theme': 'dark'}, {'folder': 'Physics', 'theme': 'dark'}],
                             'activeSpaceFolder': 'Maths', 'playStartupAnimation': False}))
    W.write_text(json.dumps({'entries': {}, 'trash': [], 'recovery': []}))
    for who in ('A', 'B'):
        prof = WORK / f'profile-{who}'
        if prof.exists():
            shutil.rmtree(prof)
        prof.mkdir(parents=True)
        (prof / 'config.json').write_text(json.dumps({'vaultPath': str(VAULT), 'hasOnboarded': True}))


class App:
    def __init__(self, p, who, port):
        self.who, self.port = who, port
        env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
        env['NODE_OPTIONS'] = f'--require "{HERE.parent / "app-check" / "quiet.cjs"}"'
        env['LAB_SIZE'] = '1280x900'
        self.proc = subprocess.Popen(APP + [f'--user-data-dir={WORK / f"profile-{who}"}', f'--remote-debugging-port={port}'],
                                     env=env, stdout=open(WORK / f'app-{who}.log', 'w'), stderr=subprocess.STDOUT)
        end = time.time() + 60
        while True:
            try:
                with urllib.request.urlopen(f'http://127.0.0.1:{port}/json', timeout=0.5) as r:
                    if any(t.get('url', '').startswith('file:') for t in json.loads(r.read())):
                        break
            except Exception:
                pass
            if time.time() > end:
                raise SystemExit(f'app {who} never opened')
            time.sleep(0.3)
        self.b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{port}')
        self.page = next(pg for c in self.b.contexts for pg in c.pages if pg.url.startswith('file:'))
        self.page.set_default_timeout(15000)
        self.page.emulate_media(color_scheme='light', reduced_motion='reduce')
        self.page.locator('.tree-title').first.wait_for()

    def set_look(self, folder, label):
        pg = self.page
        pg.locator('button[aria-label="Settings"]').first.click()
        pg.wait_for_timeout(700)
        pg.get_by_text('Spaces', exact=True).first.click()
        pg.wait_for_timeout(400)
        pg.locator(f'.space-tab[data-tip="{folder}"]').first.click()
        pg.wait_for_timeout(600)
        pg.evaluate('''(label) => [...document.querySelectorAll('.theme-card')]
            .find((c) => c.querySelector('.label-row').innerText.replace('✓', '').trim() === label).click()''', label)
        pg.wait_for_timeout(500)
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(1000)

    def row_button(self, note, tip):
        row = self.page.locator('.tree-row', has=self.page.locator('.tree-title', has_text=note)).first
        row.hover()
        row.locator(f'[data-tip="{tip}"]').first.click(force=True)

    def bin_list(self):
        return sorted(t['from'] for t in self.page.evaluate('window.api.getWorkspace()')['trash'])

    def close(self):
        try:
            self.b.close()
        except Exception:
            pass
        self.proc.send_signal(signal.SIGTERM)
        try:
            self.proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            self.proc.kill()


def disk_bin():
    return sorted(t['from'] for t in json.loads(W.read_text())['trash'])


def looks():
    return {s['folder']: s.get('theme') for s in json.loads(S.read_text())['spaces']}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    seed()
    with sync_playwright() as p:
        a = App(p, 'A', 9473)
        b = App(p, 'B', 9474)

        # 1. Both windows have been open a while; each changes a different space's look.
        a.set_look('Maths', 'Light')
        b.set_look('Physics', 'Slate')
        report(looks() == {'Maths': 'light', 'Physics': 'slate'}, 'Each changes a different look: both kept', f'{looks()}')

        # 2. The same look on both, B last: B's stays.
        a.set_look('Maths', 'Extra dark')
        b.set_look('Maths', 'Light')
        report(looks()['Maths'] == 'light', 'The same look on both: the later one stays', f'{looks()}')

        # 3. Both bin notes at the same moment, four times over.
        # Settings' space tabs also switch space: back to Maths on both.
        for app_ in (a, b):
            app_.page.get_by_role('button', name='1', exact=True).first.click()
            app_.page.wait_for_timeout(1000)
        binned = []
        for na, nb in (('Fractions', 'Angles'), ('Graphs', 'Algebra'), ('Ratios', 'Vectors'), ('Primes', 'Circles')):
            a.row_button(na, 'Move to bin')
            b.row_button(nb, 'Move to bin')
            binned += [f'Maths/{na}.md', f'Maths/{nb}.md']
            a.page.wait_for_timeout(300)
        a.page.wait_for_timeout(1500)
        # A change on each makes it read everyone's files (neither window watches .mdnotes).
        a.page.evaluate("window.api.updateEntries(['Physics/Waves.md'], { pinned: true })")
        b.page.evaluate("window.api.updateEntries(['Physics/Waves.md'], { pinned: true })")
        a.page.wait_for_timeout(1000)
        report(disk_bin() == sorted(binned), 'Both bin at once, four times: every row in workspace.json', f'{len(disk_bin())} of {len(binned)}')
        report(a.bin_list() == sorted(binned) and b.bin_list() == sorted(binned), 'Both apps\' Bin lists agree',
               f'A {len(a.bin_list())}, B {len(b.bin_list())} of {len(binned)}')

        # 4. B puts one back while A pins a note: both hold.
        b.page.locator('[data-tip^="Bin"]').first.click()
        b.page.wait_for_timeout(800)
        b.page.locator('[data-tip="Put back"]').first.click(force=True)
        a.page.evaluate("window.api.updateEntries(['Physics/Waves.md'], { pinned: false })")
        b.page.wait_for_timeout(1500)
        back = [f for f in binned if (VAULT / f).exists()]
        a.page.evaluate("window.api.updateEntries(['Maths/Nothing.md'], { pinned: true })")
        a.page.wait_for_timeout(800)
        ws = json.loads(W.read_text())
        report(len(back) == 1 and back[0] not in disk_bin() and ws['entries'].get('Physics/Waves.md', {}).get('pinned') is not True,
               'A Put back on one and an unpin on the other at once: both hold', f'put back {back}, Bin {len(disk_bin())}, Waves pinned {ws["entries"].get("Physics/Waves.md")}')
        b.page.screenshot(path=str(OUT / 'two-apps-B-bin.png'))
        a.close()
        b.close()

        # 5. Delete settings.json and workspace.json; both reopen with everything.
        S.unlink()
        W.unlink()
        a = App(p, 'A', 9473)
        a.page.get_by_role('button', name='2', exact=True).first.click()
        a.page.wait_for_timeout(1200)
        shown = a.page.evaluate('document.documentElement.dataset.theme')
        report(shown == 'slate' and len(a.bin_list()) == len(binned) - 1, 'Both shared files deleted: every look and Bin row still there',
               f'Physics drawn "{shown}", Bin {len(a.bin_list())} of {len(binned) - 1}')
        a.close()

    print(f'\n{results.count("PASS")} passed, {results.count("FAIL")} failed')
    return results.count('FAIL')


if __name__ == '__main__':
    sys.exit(main())
