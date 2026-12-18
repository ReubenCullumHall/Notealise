#!/usr/bin/env python3
"""Save as — the real files, judged (2026-12-16, for the safety net). Mac, Python 3.9.

    WORK=<dir with out/ and node_modules linked> python3 check.py <port>

seed.py's notes, the scratch app (tools/safety-net/scratch.py), and the computer's Save box answered by
tools/safety-net/hook.cjs. For the note "Waves" it saves a PDF, a web page and a Word document through the
real right-click → Save as… window, then opens each file and checks the note's words are in it and no
Markdown code is. Also: Cancel in the Save box writes nothing. Not covered: Print… (the Mac's own print box),
"Keep my look", a whole folder, paper choices — see README.md for those by hand.
"""
import json, os, re, subprocess, sys, time, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'safety-net'))
from scratch import launch, stop  # noqa: E402

WORK = Path(os.environ['WORK'])
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 9493
VAULT, UD, BOX, FILES = WORK / 'vault', WORK / 'ud', WORK / 'safety', WORK / 'saved'
results = []

# words from seed.py's Waves note that every format must carry
WORDS = ['Waves', 'energy', 'not matter', 'Equations', 'Read chapter 4', '343 m/s', 'Waves are disturbances', 'Hidden']
CODE = ['**', '[[', ']]', '<mark', '- [ ]', '^k3x9']


def check(name, ok, detail=''):
    results.append(bool(ok))
    print(('PASS  ' if ok else 'FAIL  ') + name + (f'  [{detail}]' if detail and not ok else ''), flush=True)


def text_of(path, kind):
    if kind == 'pdf':
        out = subprocess.run(['swift', str(HERE / 'pdftext.swift'), str(path)], capture_output=True, text=True, timeout=180).stdout
        return out
    if kind == 'html':
        html = path.read_text(errors='ignore')
        body = html[html.find('<body'):]
        return re.sub(r'<[^>]+>', ' ', body) + '\n<<RAW>>\n' + body
    with zipfile.ZipFile(path) as z:
        return re.sub(r'<[^>]+>', '', z.read('word/document.xml').decode('utf-8', 'ignore'))


def open_save_as(page):
    page.locator('.tree-row', has=page.locator('.tree-title', has_text='Waves')).first.click(button='right')
    time.sleep(0.4)
    page.get_by_text('Save as…', exact=True).first.click()
    page.wait_for_selector('[role=radiogroup][aria-label=Format]', timeout=15000)
    time.sleep(0.6)


def save(page, fmt, target):
    (BOX / 'save-target.txt').write_text(str(target) if target else '')
    open_save_as(page)
    page.locator('.saveas-choice', has=page.locator('.saveas-choice-title', has_text=fmt)).first.click()
    time.sleep(1.2)
    page.locator('.saveas-foot button.primary').click()


for d in (BOX, FILES):
    d.mkdir(parents=True, exist_ok=True)
subprocess.run([sys.executable, str(HERE / 'seed.py'), str(VAULT), str(UD)], check=True)
proc = launch(WORK, PORT, VAULT, env={'SAFETY_DIR': str(BOX)})
try:
    with sync_playwright() as p:
        page = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}').contexts[0].pages[0]
        page.emulate_media(color_scheme='light', reduced_motion='reduce')
        time.sleep(0.6)
        for fmt, kind, name in [('PDF', 'pdf', 'Waves.pdf'), ('Web page', 'html', 'Waves.html'), ('Word document', 'docx', 'Waves.docx')]:
            target = FILES / name
            save(page, fmt, target)
            t0 = time.time()
            while time.time() - t0 < 60 and not (target.exists() and target.stat().st_size > 0):
                time.sleep(0.3)
            time.sleep(1.0)
            check(f'{fmt}: the file is written', target.exists() and target.stat().st_size > 0)
            if not target.exists():
                page.keyboard.press('Escape')
                continue
            asked = json.loads((BOX / 'save-asked.json').read_text())
            check(f'{fmt}: the Save box suggests the note\'s name', 'Waves' in str(asked.get('defaultPath', '')), asked.get('defaultPath'))
            txt = text_of(target, kind)
            plain = txt.split('\n<<RAW>>\n')[0]
            missing = [w for w in WORDS if w not in plain]
            check(f'{fmt}: carries the note\'s words', not missing, f'missing: {missing}')
            shown = [c for c in CODE if c in plain]
            check(f'{fmt}: shows no Markdown code', not shown, f'found: {shown}')
            if kind == 'pdf':
                m = re.search(r'pages: (\d+)', txt)
                check('PDF: has at least one page', m and int(m.group(1)) >= 1, txt[:80])
            if kind == 'html':
                raw = txt.split('\n<<RAW>>\n')[1]
                check('Web page: the table is a real table', '<table' in raw)
                check('Web page: the formula is drawn (MathML)', '<math' in raw)
                check('Web page: carries no script', '<script' not in raw.lower())
            # the window closes itself after a save; if not, close it
            if page.locator('.saveas-foot').count():
                page.keyboard.press('Escape')
            time.sleep(0.8)

        # Cancel in the computer's Save box: nothing written, no error shown
        before = sorted(os.listdir(FILES))
        save(page, 'PDF', None)
        time.sleep(3)
        check('Cancel in the Save box writes nothing', sorted(os.listdir(FILES)) == before)
        failed = page.locator('.saveas-failed')
        check('Cancel shows no error', failed.count() == 0, failed.first.inner_text() if failed.count() else '')
        if page.locator('.saveas-foot').count():
            page.keyboard.press('Escape')

        errs = [l for l in (WORK / 'app.log').read_text(errors='ignore').splitlines() if 'Uncaught' in l or 'crashed' in l]
        check('no uncaught errors', not errs, '; '.join(errs[:2]))
finally:
    stop(proc)

print(f'\n{sum(results)}/{len(results)} passed')
sys.exit(0 if all(results) else 1)
