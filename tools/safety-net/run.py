#!/usr/bin/env python3
"""Safety net — every check that sets itself up, in one go, with one PASS/FAIL table at the end (Mac).

Made 2026-12-16 (Reuben: "do the safety net run"). Run it before a release, or after a big change:

    python3 tools/safety-net/run.py              # everything (~15–25 min)
    python3 tools/safety-net/run.py --quick      # build + typecheck + unit tests only (~2 min)
    python3 tools/safety-net/run.py archive pin-order   # just the robots named (build + them)

What it does:
  1. one scratch build of THIS tree (tools/app-check/build.sh) — never ~/notes-app-mac's files or profile;
  2. typecheck and the unit tests, inside that scratch copy (it borrows ~/notes-app-mac's Mac add-ons);
  3. each robot in ROBOTS below, one after another, each with its own throwaway vault and profile, its window
     hidden (tools/app-check/quiet.cjs) so it never takes the screen;
  4. a table: PASS / FAIL per step, and where each log is. Exit 1 if anything failed.

Everything it makes lives in $SAFETY_WORK (default /tmp/notealise-safety-net) and is wiped at the start.
The robots that are NOT in the run yet, and why, are in NOT_IN_RUN — move one up when it learns to set itself up.
Python 3.9 (this Mac's) — keep it that way.
"""
import os, re, shutil, signal, subprocess, sys, time
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TOOLS = REPO / 'tools'
MAC = Path.home() / 'notes-app-mac'
NODE_BIN = Path.home() / '.local/opt/node/bin'
ROOT = Path(os.environ.get('SAFETY_WORK', '/tmp/notealise-safety-net'))
BUILD = ROOT / 'build'
LOGS = ROOT / 'logs'
QUIET = TOOLS / 'app-check/quiet.cjs'
TIMEOUT = 45 * 60  # per robot (the voice group runs eleven scripts)

# name, folder, command (WORK and {port} filled in), ports it uses, what it covers
ROBOTS = [
    ('archive',      'archive-check',      ['check.py'],                       [9351, 9352], 'the archive: archive a note, Put back, month headings'),
    ('versions',     'versions-check',     ['check.py'],                       [9361, 9362], 'Earlier versions of a note'),
    ('save-a-copy',  'savecopy-check',     ['check.py'],                       [9461],       'Settings → Data → Save a copy'),
    ('new-at-top',   'newtop-check',       ['check.py'],                       [9361],       'new notes and folders go at the top'),
    ('pin-order',    'pin-order-check',    ['check.py'],                       [9367],       'rearranging Pinned by dragging'),
    ('sidebar-side', 'sidebar-side-check', ['check.py'],                       [9368],       'sidebar on the left or the right'),
    ('packs',        'packs-check',        ['check.py', '9481', '{work}/shots'], [9481],     'setting packs'),
    ('chemistry',    'chemistry-check',    ['check.py', '9487'],               [9487],       'chemistry in formulas'),
    ('flow-charts',  'flowchart-check',    ['check.py', '9491'],               [9491],       'flow charts: the card and its own tab'),
    ('copy',         'copy-check',         ['check.py'],                       [9471],       'Copy with formatting (borrows the clipboard, then puts it back)'),
    ('save-as',      'print-check',        ['check.py', '9493'],               [9493],       'Save as: a real PDF, web page and Word file, read back'),
    ('go-to-note',   'safety-net',         ['suites.py', 'jump', '9495'],      [9495],       'Go to a note (Cmd/Ctrl+P)'),
    ('formatting',   'safety-net',         ['suites.py', 'formatting', '9497'], [9497],      'no Markdown code shows: at rest, typed by hand, line edges'),
    ('blocks',       'safety-net',         ['suites.py', 'blocks', '9496'],    [9496],       'blocks: picking, guards, gaps, spacing, 60 random drags'),
    ('voice',        'safety-net',         ['suites.py', 'voice', '9498'],     [9342, 9345, 9346, 9347, 9349, 9461, 9498],
     'voice notes: tape, names, zoom, drags, recording away/marks/crash, the editor, edit by words'),
]

NOT_IN_RUN = [
    ('block-check',      'in, except heights/down/split2/mathkeys/endtype/pickmedia/piccode/bintest — they print what they see, no PASS/FAIL'),
    ('voice-check',      'in, except scroll.py (numbers only) and moment_check.py (uses the clipboard by hand)'),
    ('formatting-check', 'in, judged only where today\'s rules are certain; the style-shortcut steps are printed, not judged'),
    ('print-check',      'in as Save as; Print…, Keep my look, whole folders and paper choices stay by hand (its README)'),
    ('friendly-check',   'Windows paths only'),
    ('split-check',      'Windows only'),
    ('transcribe-check', 'downloads the speech model — too slow and too big for every run'),
    ('import-check',     'prints what it sees for a person to read; no PASS/FAIL'),
    ('corners-check',    'takes pictures only; no PASS/FAIL'),
    ('app-check',        'measures speed — numbers to compare, not PASS/FAIL'),
    ('shared-check',     'runs two copies of the app against one folder — run it by hand after shared-settings changes'),
]


def say(msg):
    print(msg, flush=True)


def env_for(work=None):
    env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    env['PATH'] = f'{NODE_BIN}:{env.get("PATH", "")}'
    if work:
        env['WORK'] = str(work)
    # every robot's window hidden, even the ones that launch Electron themselves
    if not env.get('LAB_SHOW'):
        env['NODE_OPTIONS'] = f'--require "{QUIET}"'
    return env


def port_busy(port):
    return subprocess.run(['lsof', '-nP', f'-iTCP:{port}', '-sTCP:LISTEN'], capture_output=True).returncode == 0


def stop_ours(name):
    """Close any test app this run started for one robot — matched by its scratch folder, never by port or name
    (a port can belong to another session's window). Catches the ones a crashed robot or copy-check's run.sh left."""
    mark = str(ROOT / 'robots' / name) + '/'
    out = subprocess.run(['ps', 'ax', '-o', 'pid=,command='], capture_output=True, text=True).stdout
    for line in out.splitlines():
        pid, _, cmd = line.strip().partition(' ')
        if '/Electron' in cmd and '--type=' not in cmd and (mark in cmd or mark.replace('/tmp/', '/private/tmp/') in cmd):
            try:
                os.kill(int(pid), signal.SIGTERM)
            except (ProcessLookupError, ValueError):
                pass


def run(cmd, cwd, log, env, timeout):
    """Run one step; its whole output goes to log. Returns (exit code or 'timeout', output)."""
    with open(log, 'w') as f:
        p = subprocess.Popen(cmd, cwd=str(cwd), env=env, stdout=f, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            rc = p.wait(timeout)
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGTERM)
            rc = 'timeout'
    return rc, Path(log).read_text(errors='ignore')


def verdict(rc, out):
    """A robot fails on a non-zero exit, a timeout, OR a FAIL line (some robots always exit 0)."""
    failed_lines = [l for l in out.splitlines() if re.match(r'\s*FAIL\b', l)]
    summary = re.findall(r'(\d+ ?(?:/|of) ?\d+ (?:scripts )?passed[^\n]*|ALL PASS|\d+ FAIL of \d+|\d+ failed)', out)
    ok = rc == 0 and not failed_lines and not re.search(r'\d+ FAIL of', out)
    return ok, (summary[-1] if summary else ''), failed_lines


def stage_build():
    # the build log lands in BUILD/build.log
    rc, out = run(['bash', str(TOOLS / 'app-check/build.sh')], REPO, LOGS / 'build.log', env_for(BUILD), 15 * 60)
    if rc != 0:
        return False, out.strip().splitlines()[-1:] or ['build failed']
    # the unit tests also read a few files outside src/
    app = BUILD / 'app'
    for rel in ['electron-builder.yml', '.github/workflows/release.yml']:
        (app / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO / rel, app / rel)
    subprocess.run(['rsync', '-a', '--delete', '--exclude', 'media', '--exclude', '*.mp4', '--exclude', '*.mov',
                    f'{REPO}/site/', f'{app}/site/'], check=True)
    # …and tools/ (the no-NUL scan walks it; transcribeBase pins tools/whisper/build.sh)
    subprocess.run(['rsync', '-a', '--delete', '--exclude', '__pycache__', f'{REPO}/tools/', f'{app}/tools/'], check=True)
    return True, []


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    quick = '--quick' in sys.argv
    unknown = [a for a in args if a not in {r[0] for r in ROBOTS}]
    if unknown:
        say(f'unknown robot(s): {", ".join(unknown)} — choose from: {", ".join(r[0] for r in ROBOTS)}')
        return 2
    if not (MAC / 'node_modules').is_dir():
        say(f'needs {MAC}/node_modules (the Mac add-ons) — run the app once from there first')
        return 2
    if ROOT.exists():
        shutil.rmtree(ROOT)
    LOGS.mkdir(parents=True)
    t0 = time.time()
    rows = []  # (step, ok, summary, log)

    robots = [] if quick else [r for r in ROBOTS if not args or r[0] in args]
    total = 3 + len(robots)

    say(f'[1/{total}] building a scratch copy…')
    ok, why = stage_build()
    rows.append(('build', ok, '' if ok else ' '.join(why), LOGS / 'build.log'))
    if not ok:
        return report(rows, t0)

    app = BUILD / 'app'
    say(f'[2/{total}] typecheck…')
    rc, out = run(['bash', '-c', 'node_modules/.bin/tsc --noEmit --composite false -p tsconfig.node.json && '
                                 'node_modules/.bin/tsc --noEmit --composite false -p tsconfig.web.json'],
                  app, LOGS / 'typecheck.log', env_for(), 10 * 60)
    errors = len(re.findall(r'error TS\d+', out))
    rows.append(('typecheck', rc == 0, f'{errors} errors' if errors else '', LOGS / 'typecheck.log'))

    say(f'[3/{total}] unit tests…')
    rc, out = run(['node_modules/.bin/vitest', 'run'], app, LOGS / 'unit-tests.log', env_for(), 15 * 60)
    plain = re.sub(r'\x1b\[[0-9;]*m', '', out)
    m = re.findall(r'^\s*Tests\s+(\d.*)$', plain, re.M)
    fails = re.findall(r'^\s*FAIL\s+(\S+ > .*)$', plain, re.M)
    summary = (m[-1].strip() if m else '') + (' — ' + '; '.join(f[:90] for f in fails[:3]) if fails else '')
    rows.append(('unit tests', rc == 0, summary, LOGS / 'unit-tests.log'))

    for i, (name, folder, cmd, ports, what) in enumerate(robots, start=4):
        say(f'[{i}/{total}] robot: {name} — {what}')
        busy = [p for p in ports if port_busy(p)]
        if busy:
            rows.append((name, False, f'skipped: port {busy[0]} is in use by something else', None))
            continue
        work = ROOT / 'robots' / name
        work.mkdir(parents=True)
        (work / 'out').symlink_to(BUILD / 'out')
        (work / 'node_modules').symlink_to(MAC / 'node_modules')
        log = LOGS / f'{name}.log'
        here = TOOLS / folder
        if name == 'copy':
            # copy-check builds and opens its own app first (run.sh), then check.py talks to it
            rc, out = run(['bash', str(here / 'run.sh')], here, LOGS / 'copy-app.log', env_for(work), 15 * 60)
            app_log = (work / 'app.log').read_text(errors='ignore') if (work / 'app.log').exists() else ''
            if rc != 0 or 'Address already in use' in app_log:
                # without its port the robot would talk to whatever else holds 9471 — never let it
                stop_ours(name)
                rows.append((name, False, 'its app did not start, or did not get port 9471', LOGS / 'copy-app.log'))
                continue
        full = [sys.executable, str(here / cmd[0])] + [c.replace('{work}', str(work)) for c in cmd[1:]]
        rc, out = run(full, here, log, env_for(work), TIMEOUT)
        stop_ours(name)
        ok, summary, fails = verdict(rc, out)
        if rc == 'timeout':
            summary = f'stopped after {TIMEOUT // 60} min'
        elif not ok and not summary:
            summary = f'exit {rc}'
        if fails:
            summary += ' — ' + '; '.join(f.strip()[:90] for f in fails[:3])
        rows.append((name, ok, summary, log))

    return report(rows, t0, show_skipped=not quick)


def report(rows, t0, show_skipped=False):
    mins = (time.time() - t0) / 60
    lines = ['', f'SAFETY NET — {time.strftime("%Y-%m-%d %H:%M")} — {mins:.0f} min', '']
    for step, ok, summary, log in rows:
        lines.append(f'  {"PASS" if ok else "FAIL"}  {step:<13} {summary}')
    failed = [r for r in rows if not r[1]]
    lines.append('')
    lines.append('ALL PASS' if not failed else f'{len(failed)} FAILED — logs: ' + ', '.join(str(r[3]) for r in failed if r[3]))
    if show_skipped:
        lines += ['', 'Not in the run yet:'] + [f'  {n:<17} {why}' for n, why in NOT_IN_RUN]
    text = '\n'.join(lines)
    say(text)
    (ROOT / 'summary.txt').write_text(text + '\n')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
