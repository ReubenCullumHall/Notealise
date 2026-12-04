"""newtop-check — "New notes and folders go at the top" (2026-12-04) in the REAL app.

A scratch Electron build (../archive-check/build.sh, same recipe) on its own profile and a throwaway
vault, driven over Playwright with real clicks. ONE quiet window for the whole run
(../app-check/quiet.cjs: off-screen, see-through, never takes focus).

    WORK=/some/scratch/dir ../archive-check/build.sh && WORK=/some/scratch/dir python3 check.py

What it checks, in order:
  1. sidebar Note button: the new note is first in the list, just under the Pinned section
  2. sidebar Folder button: the new folder is first, above the note just made
  3. a folder's own "New note" button: first inside that folder
  4. Settings → Every space → Sidebar → "New notes and folders go at the top" switches it off for
     every space, and the next Note lands at the BOTTOM
  5. inside a PINNED folder, a note dragged (real mouse) above another lands there, and stays pinned
     (2026-12-04: notes inside a pinned folder couldn't be rearranged at all)
It also fails on any error in the window's console.
"""
import json, os, shutil, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

WORK = Path(os.environ.get('WORK', '/tmp/newtop-check'))
HERE = Path(__file__).resolve().parent
ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
QUIET = HERE.parent / 'app-check/quiet.cjs'
PORT = 9361
VAULT = WORK / 'vault'
results: list[tuple[str, bool, str]] = []
errors: list[str] = []


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS  ' if ok else 'FAIL  ') + name + (f'  [{detail}]' if detail else ''), flush=True)


def write(rel, text):
    p = VAULT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(text.encode())


def reset_vault():
    if VAULT.exists():
        shutil.rmtree(VAULT)
    for n in ('Alpha', 'Beta', 'Gamma', 'Pinned one'):
        write(f'Revision/{n}.md', f'# {n}\n')
    write('Revision/Topics/Waves.md', '# Waves\n')
    write('Revision/Topics/Light.md', '# Light\n')
    write('Journal/Day.md', '# Day\n')
    for n in ('One', 'Three', 'Two'):
        write(f'Revision/Lessons/{n}.md', f'# {n}\n')
    (VAULT / '.mdnotes').mkdir()
    (VAULT / '.mdnotes/settings.json').write_text(json.dumps({
        'spaces': [{'folder': 'Revision'}, {'folder': 'Journal'}], 'activeSpaceFolder': 'Revision'}))
    (VAULT / '.mdnotes/workspace.json').write_text(json.dumps({'entries': {
        'Revision/Pinned one.md': {'pinned': True}, 'Revision/Lessons': {'pinned': True}}, 'trash': [], 'recovery': []}))
    ud = WORK / 'ud'
    if ud.exists():
        shutil.rmtree(ud)
    ud.mkdir()
    (ud / 'config.json').write_text(json.dumps({'vaultPath': str(VAULT), 'hasOnboarded': True}))


def launch():
    env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    env['NODE_OPTIONS'] = f'--require "{QUIET}"'
    env['LAB_SIZE'] = '1280x900'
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
            page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.wait_for_selector('.tree-title')
            time.sleep(1.5)
            return b, page
        except Exception:
            time.sleep(0.5)
    raise SystemExit('the scratch app never opened — run ../archive-check/build.sh first')


def titles(page, mode='tree'):
    return [t.strip() for t in page.locator(f'aside [data-tree-mode="{mode}"] .tree-title').all_inner_texts()]


def pinned_count(page):
    return page.locator('aside .tree-title', has_text='Pinned one').count()


def main():
    reset_vault()
    proc = launch()
    try:
        with sync_playwright() as p:
            b, page = connect(p)
            box = page.evaluate('[window.screenX, window.screenY]')
            check('window kept off-screen', box[0] < -1000, f'x={box[0]}')
            start = titles(page)
            print('start:', start)

            page.locator('aside button[data-tip="New note (Ctrl+N)"]').click()
            time.sleep(1.8)
            t = titles(page)
            print('after Note:', t)
            check('pinned untouched', set(titles(page, 'pinned')) == {'Pinned one', 'Lessons'}, str(titles(page, 'pinned')))
            check('new note first in the list, under Pinned', t[0].startswith('Untitled'), t[0])
            note1 = t[0]

            page.locator('aside button[data-tip="New folder"]').click()
            time.sleep(1.8)
            t = titles(page)
            print('after Folder:', t)
            check('new folder first, above the new note', t[0].startswith('Untitled') and t[0] != note1 and t[1] == note1,
                  ' / '.join(t[:4]))
            folder1 = t[0]

            # A folder's own New note (the hover box on its row) → first INSIDE that folder.
            row = page.locator('aside .tree-row', has=page.locator('.tree-title', has_text='Topics')).first
            row.click()  # expand
            time.sleep(0.8)
            row.hover()
            time.sleep(0.4)
            row.locator('[data-tip="New note in folder"]').first.click()
            time.sleep(1.8)
            t = titles(page)
            print('after New note in Topics:', t)
            i = t.index('Topics')
            check('new note first inside the folder', t[i + 1].startswith('Untitled'), ' / '.join(t[i:i + 4]))

            # Switch it off through the real Settings window, for every space.
            page.locator('button[aria-label="Settings"]').click()
            time.sleep(1.0)
            page.get_by_role('button', name='Look', exact=True).first.click()
            time.sleep(0.8)
            page.locator('button', has_text='How tightly it packs').first.click()
            time.sleep(0.8)
            toggle = page.locator('button[aria-pressed]', has_text='New notes and folders go at the top')
            check('toggle shows ON by default', toggle.get_attribute('aria-pressed') == 'true')
            toggle.click()
            time.sleep(1.2)
            page.keyboard.press('Escape')
            time.sleep(1.2)
            s = json.loads((VAULT / '.mdnotes/settings.json').read_text())
            check('switched off in every space', all(sp.get('newAtTop') is False for sp in s['spaces']),
                  str([sp.get('newAtTop') for sp in s['spaces']]))

            page.locator('aside button[data-tip="New note (Ctrl+N)"]').click()
            time.sleep(1.8)
            t = titles(page)
            print('after Note (off):', t)
            check('with it off, the new note lands at the bottom', t[-1].startswith('Untitled') and t[-1] not in (note1, folder1),
                  ' / '.join(t[-3:]))

            # Inside a pinned folder: drag "Two" above "One" with the real mouse.
            prow = lambda name: page.locator('aside [data-tree-mode="pinned"] .tree-row',
                                             has=page.locator('.tree-title', has_text=name)).first
            prow('Lessons').click()
            time.sleep(0.8)
            before = titles(page, 'pinned')
            print('pinned before drag:', before)
            src, dst = prow('Two').bounding_box(), prow('One').bounding_box()
            page.mouse.move(src['x'] + 60, src['y'] + src['height'] / 2)
            page.mouse.down()
            for k in range(1, 13):
                page.mouse.move(src['x'] + 60, src['y'] + src['height'] / 2 + (dst['y'] + dst['height'] * 0.15 - src['y'] - src['height'] / 2) * k / 12)
                time.sleep(0.05)
            time.sleep(0.4)
            lit = prow('One').get_attribute('class') or ''
            check('a line shows above "One" while carrying', 'drop-before' in lit, lit[-40:])
            page.mouse.move(src['x'] + 61, dst['y'] + dst['height'] * 0.15)
            time.sleep(0.2)
            page.mouse.up()
            time.sleep(1.6)
            after = titles(page, 'pinned')
            print('pinned after drag:', after)
            i = after.index('Lessons')
            check('"Two" now sits first in the pinned folder', after[i + 1:i + 4] == ['Two', 'One', 'Three'], ' / '.join(after[i + 1:i + 4]))
            ws = json.loads((VAULT / '.mdnotes/workspace.json').read_text())['entries']
            check('not pinned on its own (stays a note in the folder)', not ws.get('Revision/Lessons/Two.md', {}).get('pinned'))
            check('still in the folder on disk', (VAULT / 'Revision/Lessons/Two.md').exists())
            b.close()
    finally:
        proc.terminate()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()
    check('no errors in the window', not errors, '; '.join(errors[:3]))
    passed = sum(1 for r in results if r[1])
    print(f'{passed}/{len(results)} passed')
    sys.exit(0 if passed == len(results) else 1)


if __name__ == '__main__':
    main()
