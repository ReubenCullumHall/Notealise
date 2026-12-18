#!/usr/bin/env python3
"""The safety net's robot GROUPS — older checks that need their notes, files or a hook set up first.

    WORK=<dir with out/ and node_modules linked> python3 suites.py <jump|blocks|formatting|voice> <port>

Each group writes its own made-up notes folder, starts the scratch app (scratch.py) where the scripts need one,
runs its scripts, and prints one PASS/FAIL line per script plus "N/M passed". Exit 1 if any failed.
Made 2026-12-16 (Reuben: "bring the 5 more robots into the run"). Python 3.9.
"""
import json, os, re, shutil, subprocess, sys, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent
sys.path.insert(0, str(HERE))
from scratch import launch, stop  # noqa: E402

WORK = Path(os.environ['WORK'])
NAME, PORT = sys.argv[1], int(sys.argv[2])
TAKES = TOOLS / 'voice-check/fixtures/takes.m4a'   # a short spoken recording, kept in the repo
results = []  # (script, ok, summary)


def say(msg):
    print(msg, flush=True)


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'w', newline='\n') as f:
        f.write(text)


def fresh_vault(settings=None):
    vault = WORK / 'vault'
    if vault.exists():
        shutil.rmtree(vault)
    (vault / '.mdnotes').mkdir(parents=True)
    (vault / '.mdnotes' / 'settings.json').write_text(json.dumps(dict({'playStartupAnimation': False}, **(settings or {}))))
    return vault


def run_script(label, cmd, cwd, env=None, timeout=900, judge=None):
    """Run one robot script; it passes on exit 0 with no FAIL line (and, if given, judge(output) == (True, …))."""
    e = dict(os.environ, PORT=str(PORT), **(env or {}))
    try:
        p = subprocess.run(cmd, cwd=str(cwd), env=e, capture_output=True, text=True, timeout=timeout)
        out, rc = p.stdout + p.stderr, p.returncode
    except subprocess.TimeoutExpired as t:
        out, rc = (t.stdout or '') if isinstance(t.stdout, str) else '', 'timeout'
    say(f'--- {label} ---\n{out.rstrip()}')
    fails = [l.strip() for l in out.splitlines() if re.match(r'\s*FAIL\b', l)]
    ok = rc == 0 and not fails and 'Traceback' not in out
    summary = ''
    m = re.findall(r'(\d+ ?(?:/|of) ?\d+ passed|\d+ ok, \d+ failed|\d+ failed|\d+ problem\(s\)|\d+ pairs, \d+ problems)', out)
    if m:
        summary = m[-1]
        bad = re.search(r'(\d+) (?:failed|problem)', summary)
        if bad and int(bad.group(1)) > 0:
            ok = False
    if judge:
        jok, jsum = judge(out)
        ok = ok and jok
        summary = jsum or summary
    if rc == 'timeout':
        summary = 'stopped: took too long'
    elif not ok and not summary:
        summary = 'Traceback' if 'Traceback' in out else f'exit {rc}'
    results.append((label, ok, summary + (' — ' + '; '.join(fails[:2])[:160] if fails else '')))


# ---------------------------------------------------------------- Go to a note (jump-check)
def jump():
    # start in Study: step 10 counts tabs before/after Cmd+Enter on Optics (in Study) — from Journal the app
    # rightly switches space first, and the count compares two spaces' tab strips
    vault = fresh_vault({'spaces': [{'folder': 'Study'}, {'folder': 'Journal'}], 'activeSpaceFolder': 'Study'})
    for rel, body in [('Study/Physics/Waves.md', '# Waves\n'), ('Study/Physics/Optics.md', '# Optics\n'),
                      ('Study/Waves of change.md', '# Waves of change\n'), ('Study/Plan A.md', '# Plan A\n\nRefraction bends light.\n'),
                      ('Study/Café ideas.md', '# Café ideas\n'), ('Journal/My plan.md', '# My plan\n'),
                      ('Journal/Plan B.md', '# Plan B\n\nA refraction diagram.\n'), ('Loose note.md', '# Loose note\n\nNotes on refraction at the edge.\n')]:
        write(vault / rel, body)
    trigger = WORK / 'jump-trigger'
    proc = launch(WORK, PORT, vault, env={'JUMP_TRIGGER': str(trigger)})
    try:
        run_script('go to a note', [sys.executable, str(TOOLS / 'jump-check/jump_check.py'), str(PORT), str(trigger), str(WORK / 'shots')],
                   TOOLS / 'jump-check')
    finally:
        stop(proc)


# ---------------------------------------------------------------- blocks (block-check)
DRAG = ('Para A first words\n\n<audio controls src="Lecture%203.m4a" data-name="Voice one"></audio>\n\nPara B middle words\n\n'
        '| a | b |\n| - | - |\n| 1 | 2 |\n\n<audio controls src="Lecture%203%20take%201.m4a" data-name="Voice two"></audio>\n\n'
        '$$\nx^2\n$$\n\nPara C last words\n')
ONE_VOICE = 'Some words above.\n\n<audio controls src="a.m4a" data-name="Voice one"></audio>\n\nSome words below.\n'


def blocks():
    vault = fresh_vault()
    v = vault / 'Blocks'
    v.mkdir()
    for name in ['Lecture 3.m4a', 'Lecture 3 take 1.m4a', 'a.m4a', 'b.m4a']:
        shutil.copy(TAKES, v / name)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360', '-frames:v', '1', str(v / 'pic.png')], check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-t', '3',
                    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', str(v / 'clip.mp4')], check=True)
    write(v / 'Drag.md', DRAG)
    write(v / 'Select.md', ONE_VOICE)
    write(v / 'Guard.md', ONE_VOICE)
    write(v / 'Spacing.md', 'Any text.\n')
    (WORK / 'ui').mkdir(exist_ok=True)
    proc = launch(WORK, PORT, vault, size='1100x1300')
    bc = TOOLS / 'block-check'
    try:
        run_script('blocks: picking', [sys.executable, str(bc / 'pick.py'), str(WORK)], bc)
        run_script('blocks: guard', [sys.executable, str(bc / 'guard.py'), str(WORK)], bc)
        run_script('blocks: awkward gaps', [sys.executable, str(bc / 'gaps.py'), str(v), str(PORT)], bc)
        run_script('blocks: spacing', [sys.executable, str(bc / 'spacing.py'), str(PORT), 'none', 'lined', 'grid'], bc)
        for seed in (1, 2, 3):
            write(v / 'Drag.md', DRAG)   # drag.py moves things and doesn't put them back
            time.sleep(1.5)
            run_script(f'blocks: drags (seed {seed})', [sys.executable, str(bc / 'drag.py'), str(WORK), str(seed), '20'], bc)
    finally:
        stop(proc)


# ---------------------------------------------------------------- formatting (formatting-check)
LEAK = re.compile(r'\*|~~|`|<\/?[a-z]|\[\[|\]\]|\]\(|\$|^#|^>|^\s*- |\[[ x]\]|\|')


def formatting():
    vault = fresh_vault({'spaces': [{'folder': 'Test', 'emoji': '🧪'}], 'markdownPro': True})
    write(vault / 'Test/Start.md', '# Start\n\nhello\n')
    proc = launch(WORK, PORT, vault)
    fc = TOOLS / 'formatting-check'
    try:
        # realtest: judged only on what today's rules make certain (README 2026-09-27: marks show where you type)
        def judge_test(_out):
            d = json.loads((WORK / 'real-rest-drag-pro-type-keys-click.json').read_text())
            bad = [r['form'] for r in d.get('rest', []) if r['leak']]
            opened = [r['form'] for r in d.get('drag', []) if r['opened_something'] and r['form'] not in ('wiki link', 'link')]
            click = d.get('click', {}).get('wiki_click_opened_start', '') == '# Start'
            pro = d.get('pro', {}).get('switch_found', False)
            problems = ([f'code shows at rest: {", ".join(bad)}'] if bad else []) + \
                       ([f'a drag opened something: {", ".join(opened)}'] if opened else []) + \
                       ([] if click else ['a click on [[Start]] did not open it']) + ([] if pro else ['no Markdown pro switch'])
            return (not problems, '; '.join(problems) or f"{len(d.get('rest', []))} forms clean at rest, link click opens, Markdown pro switch there")
        run_script('formatting: at rest, drag, Markdown pro, link click', [sys.executable, str(fc / 'realtest.py')], fc, judge=judge_test)

        def judge_type(out):
            d = json.loads(out[out.index('{'):out.rindex('}') + 1])
            bad = [h['form'] for h in d['hand'] if h['final_leak']]
            return (not bad, f'code still shows after typing: {", ".join(bad)}' if bad else f"{len(d['hand'])} forms typed by hand, none show code once you move off")
        run_script('formatting: typed by hand', [sys.executable, str(fc / 'realtype.py')], fc, judge=judge_type)

        def judge_edge(_out):
            d = json.loads((WORK / 'realedge.json').read_text())
            # a click at the line's far end / End, then Enter: the styled line must be left WHOLE in the file
            # (judged on the file, not on what shows: the new line holds the cursor, and a quote's `> ` rightly
            # shows there since 2026-09-27). The 2026-12-16 bug split `x **bold words**` into `x **bold words` / `next**`.
            judged = [r for r in d if r['gesture'] in ('click far right, Enter, type', 'End, Enter, type')]
            bad = [f"{r['line']} ({r['gesture'].split(',')[0]}) → {r['file'][:2]}" for r in judged if not r['file'] or r['file'][0] != r['line']]
            return (not bad, f'line split: {"; ".join(bad[:3])}' if bad else f'{len(judged)} click-at-end / End cases leave the line whole')
        run_script('formatting: edges of a line', [sys.executable, str(fc / 'realedge.py')], fc, judge=judge_edge)
    finally:
        stop(proc)


# ---------------------------------------------------------------- voice notes (voice-check: each script starts its own app)
def voice():
    memo = WORK / 'memo.m4a'
    if not memo.exists():
        subprocess.run(['say', '-o', str(WORK / 'memo.aiff'), 'This is a test voice note for the zoom check. It talks for a while so '
                        'the recording is long enough to zoom in a few times. One, two, three, four, five, six, seven, eight, nine, ten.'], check=True)
        subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', str(WORK / 'memo.aiff'), str(memo)], check=True)
    vc = TOOLS / 'voice-check'
    for script in ['tape.py', 'name.py', 'menu_zoom.py', 'grip.py', 'ghost.py', 'dragvoice.py',
                   'away_check.py', 'marks_check.py', 'crash_check.py', 'clip_edit.py', 'words_check.py']:
        free_port(PORT)  # several of these share PORT; the last one's app can still be closing
        run_script(f'voice: {script[:-3]}', [sys.executable, str(vc / script)], vc)


def free_port(port, wait=30):
    """Wait for the port to come free. If one of OUR test apps (its command names WORK) still holds it after a
    while, close it; anyone else's is left alone, and the script then refuses the port and says so."""
    t0 = time.time()
    while time.time() - t0 < wait:
        out = subprocess.run(['lsof', '-t', '-nP', f'-iTCP:{port}', '-sTCP:LISTEN'], capture_output=True, text=True).stdout.split()
        if not out:
            return
        if time.time() - t0 > 10:
            for pid in out:
                cmd = subprocess.run(['ps', '-o', 'command=', '-p', pid], capture_output=True, text=True).stdout
                if str(WORK) in cmd or str(WORK).replace('/tmp/', '/private/tmp/') in cmd:
                    subprocess.run(['kill', pid])
        time.sleep(0.5)


GROUPS = {'jump': jump, 'blocks': blocks, 'formatting': formatting, 'voice': voice}

if __name__ == '__main__':
    try:
        GROUPS[NAME]()
    except SystemExit as e:
        results.append(('start-up', False, str(e)))
    say('')
    for label, ok, summary in results:
        say(f'{"PASS" if ok else "FAIL"}  {label:<42} {summary}')
    good = sum(1 for r in results if r[1])
    say(f'{good} of {len(results)} scripts passed')
    sys.exit(0 if results and good == len(results) else 1)
