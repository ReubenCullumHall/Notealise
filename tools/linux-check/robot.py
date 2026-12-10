"""A test robot that opens a copy of Notealise and clicks around — written for Linux, where the app has
never been run by a person (docs/open-items.md, "Linux download"). GitHub's Linux computers run it on
the real AppImage (.github/workflows/linux-check.yml); it runs on the Mac too, against a scratch build,
so the robot itself is known to work before a Linux result is believed.

Each check prints PASS / FAIL / INFO with what it saw, and the window is photographed after each step
into $OUT (GitHub keeps them as a download). Exit code = the number of FAILs.

    APP='["/path/Notealise.AppImage", "--appimage-extract-and-run"]' python3 robot.py   # Linux
    WORK=/tmp/linux-check python3 robot.py                                             # Mac, after build.sh

Never touches the installed app, its profile, or real notes: everything lives in $WORK.
"""
import json, os, shutil, signal, subprocess, sys, time, urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

WORK = Path(os.environ.get('WORK', '/tmp/linux-check')).resolve()
OUT = Path(os.environ.get('OUT', str(WORK / 'pictures'))).resolve()
PORT = int(os.environ.get('PORT', '9471'))
HERE = Path(__file__).resolve().parent
MAC_ELECTRON = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
APP = json.loads(os.environ['APP']) if os.environ.get('APP') else [str(MAC_ELECTRON), str(WORK / 'out/main/index.js')]
LINUX = sys.platform.startswith('linux')

VAULT = WORK / 'vault'
PROFILE = WORK / 'profile'
results = []


def report(kind: str, name: str, saw: str) -> None:
    results.append(kind)
    print(f'{kind:<5} {name} — {saw}', flush=True)


def seed() -> bool:
    """A small notes folder. Returns whether the disk keeps 'Plan.md' and 'plan.md' apart."""
    for d in (VAULT, PROFILE):
        if d.exists():
            shutil.rmtree(d)
    (VAULT / 'Maths').mkdir(parents=True)
    (VAULT / 'Physics').mkdir()
    (VAULT / 'Maths' / 'Plan.md').write_text('# Plan\n\nBig plan words.\n')
    (VAULT / 'Maths' / 'plan.md').write_text('# plan\n\nsmall plan words.\n')
    case_apart = len(list((VAULT / 'Maths').glob('*.md'))) == 2
    if not case_apart:  # a Mac or Windows disk: the second write went into the first file
        (VAULT / 'Maths' / 'Plan.md').write_text('# Plan\n\nBig plan words.\n')
    (VAULT / 'Maths' / 'Fractions.md').write_text('# Fractions\n\nA half is one of two equal parts.\n')
    (VAULT / 'Physics' / 'Waves.md').write_text('# Waves\n\nA wave carries energy.\n')
    (VAULT / '.mdnotes').mkdir()
    (VAULT / '.mdnotes' / 'settings.json').write_text(json.dumps({
        'spaces': [{'folder': 'Maths'}, {'folder': 'Physics'}],
        'activeSpaceFolder': 'Maths',
        'playStartupAnimation': False,
    }))
    PROFILE.mkdir(parents=True)
    (PROFILE / 'config.json').write_text(json.dumps({'vaultPath': str(VAULT), 'hasOnboarded': True}))
    return case_apart


def launch(log_name: str):
    env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    env.setdefault('LANG', 'en_GB.UTF-8')
    if not LINUX and not os.environ.get('SHOW'):
        # On the Mac: off-screen and never takes focus (tools/app-check/quiet.cjs).
        env['NODE_OPTIONS'] = f'--require "{HERE.parent / "app-check" / "quiet.cjs"}"'
    log = open(WORK / log_name, 'w')
    args = APP + [f'--user-data-dir={PROFILE}', f'--remote-debugging-port={PORT}']
    return subprocess.Popen(args, env=env, stdout=log, stderr=subprocess.STDOUT)


def connect(p, proc):
    end = time.time() + 90
    while time.time() < end:
        if proc.poll() is not None:
            return None, None
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json', timeout=0.5) as r:
                if any(t.get('type') == 'page' and t.get('url', '').startswith('file:') for t in json.loads(r.read())):
                    b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}')
                    page = next(pg for c in b.contexts for pg in c.pages if pg.url.startswith('file:'))
                    page.set_default_timeout(20000)
                    return b, page
        except Exception:
            pass
        time.sleep(0.3)
    return None, None


def stop(proc) -> None:
    """A normal quit (the app saves on its way out), then a hard stop if it hangs."""
    proc.send_signal(signal.SIGTERM)
    try:
        proc.wait(timeout=15)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()


def picture(page, name: str) -> None:
    try:
        page.screenshot(path=str(OUT / f'{name}.png'))
    except Exception as e:
        print(f'      (no picture for {name}: {e})')


def row(page, title: str):
    return page.locator('.tree-title', has_text=title).first


def open_note(page, title: str) -> str:
    row(page, title).click()
    page.wait_for_timeout(800)
    return page.locator('.cm-content').first.inner_text()


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    case_apart = seed()
    print(f'App: {" ".join(APP)}\nSystem: {sys.platform}, LANG={os.environ.get("LANG", "en_GB.UTF-8")}\n', flush=True)

    with sync_playwright() as p:
        proc = launch('first-launch.log')
        b, page = connect(p, proc)
        if not page:
            report('FAIL', 'The app opens', f'no window within 90 s (exit code {proc.poll()}); see first-launch.log')
            return 1
        page.emulate_media(color_scheme='light')
        try:
            row(page, 'Fractions').wait_for(timeout=30000)
            report('PASS', 'The app opens and shows the notes folder', 'the sidebar lists "Fractions"')
        except Exception:
            report('FAIL', 'The app opens and shows the notes folder', 'no "Fractions" row in the sidebar after 30 s')
        picture(page, '01-opened')

        # Dates and numbers follow the computer's region (bug scan 2026-12-07, "might be": Linux's
        # en_GB.UTF-8 style language strings giving US dates and Letter paper).
        loc = page.evaluate('window.api.systemLocale')
        sample = page.evaluate("new Date(Date.UTC(2026, 11, 25)).toLocaleDateString(window.api.systemLocale, {timeZone: 'UTC'})")
        if LINUX:
            ok = str(loc).lower().startswith('en-gb')
            report('PASS' if ok else 'FAIL', 'A UK computer gets UK dates', f'region "{loc}", Christmas reads "{sample}"')
        else:
            report('INFO', 'Region the app read', f'"{loc}", Christmas reads "{sample}"')

        # Linux keeps "Plan.md" and "plan.md" apart; each must open with its own words.
        if case_apart:
            texts = []
            rows = page.locator('.tree-title', has_text='lan')
            for i in range(rows.count()):
                rows.nth(i).click()
                page.wait_for_timeout(800)
                texts.append(page.locator('.cm-content').first.inner_text())
            ok = any('Big plan words' in t for t in texts) and any('small plan words' in t for t in texts)
            report('PASS' if ok else 'FAIL', '"Plan.md" and "plan.md" each open with their own words',
                   f'{rows.count()} rows; opened: {[t.splitlines()[-1] if t else "" for t in texts]}')
            picture(page, '02-plan-and-plan')
        else:
            report('INFO', '"Plan.md" and "plan.md"', 'this disk can\'t hold both — checked on Linux only')

        # Typing reaches the file on disk.
        text = open_note(page, 'Fractions')
        page.locator('.cm-content').first.click()
        page.keyboard.press('Control+End' if LINUX else 'Meta+ArrowDown')
        page.keyboard.type(' Typed by the robot.')
        on_disk = ''
        for _ in range(20):
            page.wait_for_timeout(250)
            on_disk = (VAULT / 'Maths' / 'Fractions.md').read_text()
            if 'Typed by the robot.' in on_disk:
                break
        report('PASS' if 'Typed by the robot.' in on_disk else 'FAIL', 'Typing is saved to the file',
               f'the file ends "{on_disk.strip()[-40:]}"')
        picture(page, '03-typed')

        # A settings change is saved, and keeps a change made meanwhile by "another computer".
        f = VAULT / '.mdnotes' / 'settings.json'
        s = json.loads(f.read_text())
        for sp in s['spaces']:
            if sp['folder'] == 'Physics':
                sp['theme'] = 'slate'
        f.write_text(json.dumps(s, indent=2))
        page.evaluate("window.api.setSettings({ dateFormat: 'ymd' })")
        s = json.loads(f.read_text())
        physics = next((sp for sp in s['spaces'] if sp['folder'] == 'Physics'), {})
        ok = s.get('dateFormat') == 'ymd' and physics.get('theme') == 'slate'
        report('PASS' if ok else 'FAIL', 'A settings change is saved and keeps the other computer\'s change',
               f'date format "{s.get("dateFormat")}", Physics look "{physics.get("theme")}"')

        # The updater: on Linux the AppImage updates itself; "unsupported" here would mean it can't.
        state = page.evaluate('window.api.getUpdateState()')
        report('INFO', 'Updates', json.dumps(state)[:300])

        try:
            b.close()
        except Exception:
            pass
        stop(proc)

        # Opens again (the single-copy lock was let go) and the typing is still there.
        proc = launch('second-launch.log')
        b, page = connect(p, proc)
        if not page:
            report('FAIL', 'The app opens a second time', f'no window within 90 s (exit code {proc.poll()})')
        else:
            page.emulate_media(color_scheme='light')
            try:
                row(page, 'Fractions').wait_for(timeout=30000)
                text = open_note(page, 'Fractions')
                report('PASS' if 'Typed by the robot.' in text else 'FAIL', 'After a restart the typing is still there',
                       f'the note reads "{text.strip()[-40:]}"')
            except Exception as e:
                report('FAIL', 'After a restart the typing is still there', f'{e}'.splitlines()[0])
            picture(page, '04-after-restart')
            try:
                b.close()
            except Exception:
                pass
            stop(proc)

    fails = results.count('FAIL')
    print(f'\n{results.count("PASS")} passed, {fails} failed, {results.count("INFO")} for information.')
    return fails


if __name__ == '__main__':
    sys.exit(main())
