"""pin-order-check — rearranging Pinned by dragging (Reuben, 2026-12-15: "can't rearrange pinned notes").

A scratch Electron build (../archive-check/build.sh) on its own profile and a throwaway vault, driven over
Playwright with the real mouse, in ONE quiet off-screen window (../app-check/quiet.cjs).

    WORK=/some/scratch/dir ../archive-check/build.sh && WORK=/some/scratch/dir python3 check.py

  1. a pinned note dragged above another pinned note (from a different folder) lands there, and stays
  2. a pinned note dragged below another lands there
  3. a note from the notes list let go on a line between two pins is pinned at that line
  4. a pinned FOLDER can be dragged between pins too, and keeps its notes
  5. a note inside a pinned folder dragged onto the pins' own lines shows no line and isn't pinned on its own
  6. the order survives closing and reopening the app
  7. unpinning forgets the place: pinned again, it joins at the bottom
It also fails on any error in the window's console.
"""
import json, os, shutil, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

WORK = Path(os.environ.get('WORK', '/tmp/pin-order-check'))
HERE = Path(__file__).resolve().parent
ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
QUIET = HERE.parent / 'app-check/quiet.cjs'
PORT = 9367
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


def write(rel, text):
    p = VAULT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(text.encode())


def reset_vault():
    if VAULT.exists():
        shutil.rmtree(VAULT)
    for n in ('Alpha', 'Beta', 'Gamma'):
        write(f'Revision/{n}.md', f'# {n}\n')
    write('Revision/Topics/Waves.md', '# Waves\n')
    for n in ('One', 'Two'):
        write(f'Revision/Lessons/{n}.md', f'# {n}\n')
    (VAULT / '.mdnotes').mkdir()
    (VAULT / '.mdnotes/settings.json').write_text(json.dumps({'spaces': [{'folder': 'Revision'}], 'activeSpaceFolder': 'Revision'}))
    # Each pin's place in ITS OWN folder says Waves first — the old Pinned order.
    (VAULT / '.mdnotes/workspace.json').write_text(json.dumps({'entries': {
        'Revision/Alpha.md': {'pinned': True, 'order': 3},
        'Revision/Topics/Waves.md': {'pinned': True, 'order': 0},
        'Revision/Gamma.md': {'pinned': True, 'order': 5},
        'Revision/Lessons': {'pinned': True, 'order': 9}}, 'trash': [], 'recovery': []}))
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
            # The opening splash covers the window for a few seconds; a drag under it reaches nothing.
            page.wait_for_function("""() => document.elementFromPoint(100, 300)?.closest('aside')""", timeout=20000)
            time.sleep(0.5)
            return b, page
        except Exception:
            time.sleep(0.5)
    raise SystemExit('the scratch app never opened — run ../archive-check/build.sh first')


def titles(page, mode='tree'):
    return [t.strip() for t in page.locator(f'aside [data-tree-mode="{mode}"] .tree-title').all_inner_texts()]


def pins(page):
    """The pinned entries themselves (not what's inside a pinned folder), top to bottom."""
    return page.evaluate("""() => [...document.querySelectorAll('aside [data-tree-mode="pinned"] [data-row-path]')]
        .map(e => e.dataset.rowPath).filter(p => !/^Revision\\/Lessons\\//.test(p))
        .map(p => p.split('/').pop().replace(/\\.md$/, ''))""")


def row(page, mode, name):
    return page.locator(f'aside [data-tree-mode="{mode}"] .tree-row', has=page.locator('.tree-title', has_text=name)).first


def drag(page, src_row, dst_row, frac):
    """Real mouse: press on `src_row`, carry it to `frac` of the way down `dst_row`, report the
    line shown there, let go."""
    s, d = src_row.bounding_box(), dst_row.bounding_box()
    x, y0, y1 = s['x'] + 60, s['y'] + s['height'] / 2, d['y'] + d['height'] * frac
    page.mouse.move(x, y0)
    page.mouse.down()
    for k in range(1, 15):
        page.mouse.move(x, y0 + (y1 - y0) * k / 14)
        time.sleep(0.05)
        if os.environ.get('DBG'):
            print('    step', k, round(y0 + (y1 - y0) * k / 14), page.evaluate("""(y) => { const e = document.elementFromPoint(100, y); const r = e && e.closest('[data-row-path]'); return [r && r.dataset.rowPath, [...document.querySelectorAll('.drop-before,.drop-after,.drop-into,.pin-lit')].map(e => e.className.match(/drop-\\w+|pin-lit/)[0])] }""", y0 + (y1 - y0) * k / 14))
    # A made-up drag only sends the page a drag event on some moves, so settle on the spot first:
    # the line read is the one showing when the mouse lets go.
    for dx in (1, 2, 1):
        page.mouse.move(x + dx, y1)
        time.sleep(0.15)
    lit = dst_row.get_attribute('class') or ''
    page.mouse.up()
    time.sleep(1.6)
    return 'drop-before' if 'drop-before' in lit else 'drop-after' if 'drop-after' in lit else 'drop-into' if 'drop-into' in lit else ''


def entries():
    return json.loads((VAULT / '.mdnotes/workspace.json').read_text())['entries']


def main():
    reset_vault()
    proc = launch()
    try:
        with sync_playwright() as p:
            b, page = connect(p)
            box = page.evaluate('[window.screenX, window.screenY]')
            check('window kept off-screen', box[0] < -1000, f'x={box[0]}')
            print('pins at start:', pins(page))

            line = drag(page, row(page, 'pinned', 'Gamma'), row(page, 'pinned', 'Waves'), 0.2)
            check('1 a line shows above "Waves" while carrying "Gamma"', line == 'drop-before', line)
            order = pins(page)
            print('after 1:', order)
            check('1 "Gamma" now sits right above "Waves"', order.index('Gamma') == order.index('Waves') - 1, str(order))
            check('1 still a note in its own folder', (VAULT / 'Revision/Gamma.md').exists())

            first = pins(page)[0]
            line = drag(page, row(page, 'pinned', first), row(page, 'pinned', 'Alpha'), 0.8)
            order = pins(page)
            print('after 2:', order)
            check(f'2 "{first}" dragged below "Alpha" lands there', line == 'drop-after' and order.index(first) == order.index('Alpha') + 1,
                  f'{line} {order}')

            line = drag(page, row(page, 'tree', 'Beta'), row(page, 'pinned', 'Alpha'), 0.2)
            order = pins(page)
            print('after 3:', order)
            check('3 "Beta" from the notes list is pinned at the line above "Alpha"',
                  line == 'drop-before' and 'Beta' in order and order.index('Beta') == order.index('Alpha') - 1, f'{line} {order}')
            check('3 "Beta" left the notes list', row(page, 'tree', 'Beta').count() == 0)

            top = pins(page)[0]
            line = drag(page, row(page, 'pinned', 'Lessons'), row(page, 'pinned', top), 0.1)
            order = pins(page)
            print('after 4:', order)
            check('4 the pinned folder "Lessons" moves to the top', order[0] == 'Lessons', f'{line} {order}')
            check('4 its notes are still inside it on disk', (VAULT / 'Revision/Lessons/One.md').exists() and (VAULT / 'Revision/Lessons/Two.md').exists())

            if 'One' not in page.locator('aside [data-tree-mode="pinned"]').inner_text():
                row(page, 'pinned', 'Lessons').click()
                time.sleep(0.8)
            last = pins(page)[-1]
            line = drag(page, row(page, 'pinned', 'One'), row(page, 'pinned', last), 0.8)
            check('5 a note inside the pinned folder gets no line on a pin', line == '', line)
            check('5 and is not pinned on its own', not entries().get('Revision/Lessons/One.md', {}).get('pinned'))
            check('5 and stays in the folder', (VAULT / 'Revision/Lessons/One.md').exists())
            saved = pins(page)
            b.close()
        proc.terminate()
        proc.wait(10)
        proc = launch()
        with sync_playwright() as p:
            b, page = connect(p)
            check('6 the order survives reopening the app', pins(page) == saved, f'{saved} -> {pins(page)}')

            # 7: unpin "Alpha" with its star, pin it again with the star in the notes list.
            r = row(page, 'pinned', 'Alpha')
            r.hover()
            time.sleep(0.4)
            r.locator('[data-tip="Unpin"]:visible').first.click()
            time.sleep(1.4)
            check('7 unpinned "Alpha" forgets its place', 'pinOrder' not in entries().get('Revision/Alpha.md', {}),
                  str(entries().get('Revision/Alpha.md')))
            r = row(page, 'tree', 'Alpha')
            r.hover()
            time.sleep(0.4)
            r.locator('[data-tip="Pin to favourites"]:visible').first.click()
            time.sleep(1.4)
            order = pins(page)
            check('7 pinned again, it joins at the bottom', order[-1] == 'Alpha', str(order))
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
