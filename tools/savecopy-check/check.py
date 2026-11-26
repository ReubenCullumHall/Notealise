"""savecopy-check — Settings → Data → Save a copy (one .zip of the whole notes folder) in the REAL app.

A scratch Electron build (build.sh) on its own profile and a throwaway vault, driven over Playwright
with real clicks. ONE window for the whole run, off-screen, never takes focus (hook.cjs). The Save
box and "Show in Finder" are answered by hook.cjs instead of opening on screen. Screenshots go to
$WORK/shots.

    ./build.sh && python3 check.py          (WORK defaults to /tmp/savecopy-check)

What it checks:
  1. Settings → Data has a "Save a copy" tab, and the page draws (both themes screenshotted)
  2. Cancel in the Save box: nothing is written, no line appears
  3. Saving: the .zip appears where chosen, holds every note/picture/voice note/folder (awkward names
     too) byte for byte, the app folder's words but not the bin; the line says what went in and how big
  4. "Show in Finder" reveals exactly that .zip
  5. Choosing a place inside the notes folder is refused, and nothing is written there
  6. Saving over last week's .zip replaces it whole
It also fails on any error in the window's console.
"""
import json, os, shutil, subprocess, sys, time, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
WORK = Path(os.environ.get('WORK', '/tmp/savecopy-check'))
ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
PORT = int(os.environ.get('PORT', '9461'))
SHOTS = WORK / 'shots'
VAULT = WORK / 'My Notes'
OUT = WORK / 'saved'
CTL = WORK / 'ctl'
sys.path.insert(0, str(HERE.parents[1] / 'src/shared'))
AWKWARD = ["Reuben's holiday", 'C# basics', 'photo (1)', 'Notes [draft]', '50% done', 'Prices $5-$10',
           'Q&A – notes', 'emoji 🎉 note', 'Café', 'dots.in.name']

results: list[tuple[str, bool, str]] = []
errors: list[str] = []


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS  ' if ok else 'FAIL  ') + name + (f'  [{detail}]' if detail else ''), flush=True)


def put(rel, data):
    p = VAULT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data if isinstance(data, bytes) else data.encode())


def seed():
    for d in (VAULT, OUT, CTL, SHOTS, WORK / 'ud'):
        if d.exists():
            shutil.rmtree(d)
        d.mkdir(parents=True)
    put('School/Biology/Lecture 4.md', '# Week 4\n\nMitochondria make most of the ATP.\n')
    put('School/Biology/cell.png', bytes(range(256)) * 40)
    put('School/Biology/lecture 4.m4a', os.urandom(300_000))
    put('School/handout.pdf', b'%PDF-1.4 pretend')
    put('Journal/Monday.md', 'Went for a run.\n')
    (VAULT / 'Journal/Empty').mkdir()
    for n in AWKWARD:
        put(f'Odd names/{n}.md', n)
    put('.mdnotes/settings.json', json.dumps({'spaces': [{'folder': 'School', 'emoji': '🧬'}, {'folder': 'Journal'},
                                              {'folder': 'Odd names'}], 'activeSpaceFolder': 'School'}))
    put('.mdnotes/transcripts/lecture 4.json', '{"words": []}')
    put('.mdnotes/trash/x1/Binned.md', 'thrown away')
    put('.DS_Store', b'\x00junk')
    (WORK / 'ud/config.json').write_text(json.dumps({'vaultPath': str(VAULT), 'hasOnboarded': True}))
    (CTL / 'next-target.txt').write_text('')


def launch():
    env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    env['NODE_OPTIONS'] = f'--require "{HERE / "hook.cjs"}"'
    env['SAVECOPY_DIR'] = str(CTL)
    return subprocess.Popen([str(ELECTRON), str(WORK / 'out/main/index.js'), f'--user-data-dir={WORK / "ud"}',
                             f'--remote-debugging-port={PORT}', '--mute-audio',
                             '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
                             '--disable-background-timer-throttling'],
                            env=env, stdout=open(WORK / 'app.log', 'w'), stderr=subprocess.STDOUT)


def connect(p):
    for _ in range(80):
        try:
            b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}')
            page = next(pg for c in b.contexts for pg in c.pages if pg.url.startswith('file:'))
            page.set_default_timeout(10000)
            page.emulate_media(color_scheme='light', reduced_motion='no-preference')
            page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.wait_for_selector('.tree-title')
            time.sleep(1.5)
            return b, page
        except Exception:
            time.sleep(0.5)
    raise SystemExit('the scratch app never opened — run build.sh first')


def press_save(page, target: str, wait_line=True):
    (CTL / 'next-target.txt').write_text(target)
    page.locator('[role="dialog"] button', has_text='Save a copy of everything').last.click()
    if wait_line:
        page.wait_for_function("() => !document.querySelector('[role=dialog]').innerText.includes('Saving…')", timeout=30000)
    time.sleep(0.6)


def main():
    if subprocess.run(['lsof', '-nP', f'-iTCP:{PORT}', '-sTCP:LISTEN'], capture_output=True).stdout:
        raise SystemExit(f'port {PORT} is taken — set PORT=')
    seed()
    proc = launch()
    try:
        with sync_playwright() as p:
            b, page = connect(p)
            page.locator('button[aria-label="Settings"]').click()
            time.sleep(1.0)
            page.locator('[role="dialog"] button', has_text='Data').first.click()
            time.sleep(0.5)
            tab = page.locator('[role="dialog"] button', has_text='Save a copy')
            check('1. Settings → Data has a "Save a copy" tab', tab.count() >= 1)
            tab.first.click()
            time.sleep(0.6)
            dlg = page.locator('[role="dialog"]').first
            text = dlg.inner_text()
            check('…the page draws its heading and button', 'what goes in' in text.lower() and text.count('Save a copy of everything') >= 2)
            page.screenshot(path=str(SHOTS / '1-page-light.png'))

            # 2. cancel
            press_save(page, '')
            check('2. Cancel writes nothing', list(OUT.iterdir()) == [])
            check('…and shows no line', 'Saved' not in dlg.inner_text() and 'Couldn' not in dlg.inner_text())
            asked = json.loads((CTL / 'asked.json').read_text())
            check('…the Save box suggests "My Notes <date>.zip" in Documents',
                  asked.get('defaultPath', '').endswith('.zip') and '/Documents/My Notes 20' in asked.get('defaultPath', ''),
                  asked.get('defaultPath', ''))

            # 3. save
            target = OUT / 'My Notes backup.zip'
            press_save(page, str(target))
            line = dlg.inner_text()
            check('3. the .zip is saved where chosen', target.exists())
            check('…and nothing else is left beside it', sorted(x.name for x in OUT.iterdir()) == [target.name],
                  str(sorted(x.name for x in OUT.iterdir())))
            want = 'Saved My Notes backup.zip — 12 notes, 1 picture, 1 voice note and 1 other file, in 5 folders.'
            check('…the line says what went in', want in line, line[line.find('Saved'):][:160])
            size_ok = any(u in line for u in (' KB.', ' MB.'))
            check('…and how big it is', size_ok)
            page.screenshot(path=str(SHOTS / '2-saved-light.png'))
            page.emulate_media(color_scheme='dark')
            time.sleep(0.8)
            page.screenshot(path=str(SHOTS / '2-saved-dark.png'))
            page.emulate_media(color_scheme='light')
            with zipfile.ZipFile(target) as z:
                bad = z.testzip()
                names = set(z.namelist())
                check('…the .zip opens with no errors', bad is None, str(bad))
                same = all(z.read(f'My Notes/{p.relative_to(VAULT).as_posix()}') == p.read_bytes()
                           for p in VAULT.rglob('*') if p.is_file() and '.mdnotes/trash' not in p.as_posix()
                           and p.name != '.DS_Store')
                check('…every file comes back byte for byte (awkward names too)', same)
                check('…folders kept, the empty one included', 'My Notes/Journal/Empty/' in names)
                check('…the voice note words are in, the bin and .DS_Store are not',
                      'My Notes/.mdnotes/transcripts/lecture 4.json' in names
                      and not any('trash' in n or '.DS_Store' in n for n in names))

            # 4. reveal
            dlg.locator('button', has_text='Show in Finder').click()
            time.sleep(0.5)
            rev = (CTL / 'revealed.txt').read_text() if (CTL / 'revealed.txt').exists() else ''
            check('4. "Show in Finder" shows that .zip', Path(rev) == target, rev)

            # 5. inside the vault
            inside = VAULT / 'School' / 'copy.zip'
            press_save(page, str(inside))
            check('5. a place inside the notes folder is refused', 'inside your notes folder' in dlg.inner_text())
            check('…and nothing is written there', not inside.exists()
                  and not any(x.name.endswith('.tmp') for x in (VAULT / 'School').iterdir()))
            page.screenshot(path=str(SHOTS / '3-inside.png'))

            # 6. over an older copy
            target.write_text('last week')
            press_save(page, str(target))
            with zipfile.ZipFile(target) as z:
                check('6. saving over last week’s .zip replaces it whole', z.testzip() is None and len(z.namelist()) > 10)

            check('no errors in the window', not errors, '; '.join(errors[:3]))
            b.close()
    finally:
        proc.terminate()
        try:
            proc.wait(10)
        except Exception:
            proc.kill()
    failed = [r for r in results if not r[1]]
    print(f'\nchecked {len(results)} things, {len(failed)} failed. Shots: {SHOTS}')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
