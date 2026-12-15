"""sidebar-side-check — Settings → Sidebar → "Left or right" (Reuben, 2026-12-15: "have the sidebar on the
left or right side of your screen, and all sidebar properties move over with it").

A scratch Electron build (../archive-check/build.sh) on its own profile and a throwaway vault, driven over
Playwright with real clicks, in ONE quiet off-screen window (../app-check/quiet.cjs). Screenshots go to $WORK/shots.

    WORK=/some/scratch/dir ../archive-check/build.sh && WORK=/some/scratch/dir python3 check.py

  1. picking Right in Settings (Look → Every space → Sidebar) puts the sidebar against the window's right edge,
     saved for every space
  2. its edge line is on its left side, the notes side
  3. the resize strip is on its left edge, and dragging it LEFT widens the sidebar
  4. the hide button is at the header's notes-side end; hiding slides it off to the right, the notes take the room
  5. the Show sidebar button lands in the top-RIGHT corner, tucks off the right edge, and pushing the pointer
     against the right edge brings it back; clicking it brings the sidebar back on the right
  6. picking Left puts everything back
It also fails on any error in the window's console.
"""
import json, os, shutil, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

WORK = Path(os.environ.get('WORK', '/tmp/sidebar-side-check'))
HERE = Path(__file__).resolve().parent
ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
QUIET = HERE.parent / 'app-check/quiet.cjs'
PORT = 9368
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
    for n in ('Alpha', 'Beta', 'Gamma'):
        write(f'Revision/{n}.md', f'# {n}\n\nSome words in {n}.\n')
    write('Journal/Day.md', '# Day\n')
    (VAULT / '.mdnotes').mkdir()
    (VAULT / '.mdnotes/settings.json').write_text(json.dumps({
        'spaces': [{'folder': 'Revision'}, {'folder': 'Journal'}], 'activeSpaceFolder': 'Revision'}))
    (VAULT / '.mdnotes/workspace.json').write_text(json.dumps({'entries': {}, 'trash': [], 'recovery': []}))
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


SHOTS = WORK / 'shots'


def shot(page, name):
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f'{name}.png'))


def aside(page):
    return page.evaluate("""() => { const a = document.querySelector('aside.sidebar-shell'); const r = a.getBoundingClientRect();
        const s = getComputedStyle(a); const h = a.querySelector('.sb-handle'); const hr = h && h.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width, win: innerWidth, bl: s.borderLeftWidth, br: s.borderRightWidth,
                 handle: hr ? [hr.left, hr.right] : null } }""")


def pick_side(page, label):
    page.locator('button[aria-label="Settings"]').click()
    time.sleep(1.0)
    page.get_by_role('button', name='Look', exact=True).first.click()
    time.sleep(0.8)
    fold = page.locator('button', has_text='Which side it sits on').first
    if page.locator('.mode-btn', has_text='Notes open on the left').count() == 0 or not page.locator('.mode-btn', has_text='Notes open on the left').first.is_visible():
        fold.click()
        time.sleep(0.8)
    shot(page, f'settings-{label.lower()}')
    page.locator('.mode-btn', has_text=label).first.click()
    time.sleep(1.2)
    shot(page, f'settings-{label.lower()}-picked')
    page.keyboard.press('Escape')
    time.sleep(1.2)


def main():
    reset_vault()
    proc = launch()
    try:
        with sync_playwright() as p:
            b, page = connect(p)
            box = page.evaluate('[window.screenX, window.screenY]')
            check('window kept off-screen', box[0] < -1000, f'x={box[0]}')
            page.locator('aside .tree-title', has_text='Alpha').first.click()
            time.sleep(1.0)
            a0 = aside(page)
            check('starts on the left', a0['left'] == 0, str(a0))
            shot(page, '0-left')

            pick_side(page, 'Right')
            a = aside(page)
            print('right:', a)
            s = json.loads((VAULT / '.mdnotes/settings.json').read_text())
            check('1 sidebar against the right edge', abs(a['right'] - a['win']) < 1 and a['left'] > 300, str(a))
            check('1 saved for every space', all(sp.get('sidebarSide') == 'right' for sp in s['spaces']),
                  str([sp.get('sidebarSide') for sp in s['spaces']]))
            check('2 edge line on its left side', a['bl'] == '1px' and a['br'] == '0px', f"{a['bl']} / {a['br']}")
            check('3 resize strip on its left edge', a['handle'] and abs(a['handle'][0] - a['left']) < 1.5, str(a['handle']))
            shot(page, '1-right')

            hx, hy = a['handle'][0] + 3, 400
            page.mouse.move(hx, hy)
            page.mouse.down()
            for k in range(1, 9):
                page.mouse.move(hx - 60 * k / 8, hy)
                time.sleep(0.03)
            page.mouse.up()
            time.sleep(0.5)
            a2 = aside(page)
            check('3 dragging the strip left widens it by 60', abs(a2['width'] - a['width'] - 60) < 2,
                  f"{a['width']} -> {a2['width']}")

            hb = page.locator('aside button[data-tip^="Collapse sidebar"]').first
            hr = hb.bounding_box()
            name = page.locator('aside p.font-display').first.bounding_box()
            check('4 hide button at the header\'s notes-side end', hr['x'] < name['x'], f"button x={hr['x']:.0f}, name x={name['x']:.0f}")
            hb.click()
            # The slide starts fast (288 → ~125 px in the first 60 ms), so sample straight away.
            widths = []
            for _ in range(6):
                widths.append(round(aside(page)['width']))
                time.sleep(0.03)
            mid = {'width': next((w for w in widths if 0 < w < a2['width']), 0)}
            time.sleep(0.6)
            a3 = aside(page)
            check('4 hiding: width goes to 0 at the right edge', a3['width'] == 0 and abs(a3['left'] - a3['win']) < 1, str(a3))
            check('4 mid-slide the panel is part-way', 0 < mid['width'] < a2['width'], f"{widths} of {a2['width']:.0f}")
            corner = page.locator('button.sb-corner').first
            c = corner.bounding_box()
            check('5 Show sidebar button lands top-right', c['x'] > a3['win'] - 60 and c['y'] < 30, str(c))
            shot(page, '3-corner')
            page.mouse.move(a3['win'] / 2, 400)
            time.sleep(1.3)
            tucked = page.evaluate("() => { const e = document.querySelector('button.sb-corner'); return [e.className.includes('sb-tucked'), e.getBoundingClientRect().left] }")
            check('5 then tucks off the RIGHT edge', tucked[0] and tucked[1] >= a3['win'] - 10, str(tucked))
            page.mouse.move(a3['win'] - 3, 400)
            time.sleep(0.6)
            out = page.evaluate("() => { const e = document.querySelector('button.sb-corner'); return [e.className.includes('sb-tucked'), e.getBoundingClientRect().left] }")
            check('5 pushing against the right edge brings it out', not out[0] and out[1] < a3['win'] - 30, str(out))
            shot(page, '4-peek')
            corner.click()
            time.sleep(0.9)
            a4 = aside(page)
            check('5 clicking it brings the sidebar back on the right', abs(a4['right'] - a4['win']) < 1 and a4['width'] > 200, str(a4))

            pick_side(page, 'Left')
            a5 = aside(page)
            check('6 Left puts it back', a5['left'] == 0 and a5['br'] == '1px' and abs(a5['handle'][1] - a5['right']) < 1.5, str(a5))
            shot(page, '5-left-again')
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
