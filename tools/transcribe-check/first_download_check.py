"""The first Transcribe downloads the Base file (main/transcribeBase.ts, 2026-11-26) — in a scratch build with
REAL clicks, against the real download address.

The scratch build's build-whisper/ holds the program and the speech finder but NOT the Base file, so the app
must fetch it into its userData, as an installed copy does now.
1. Click Transcribe: the line under the voice note says "Getting Transcribe ready — a one-time 57 MB download".
2. Cancel part-way: the line goes, no file and no .part is left in userData/whisper.
3. Click Transcribe again: the download finishes, the words land in the note, the file is whole (59,707,625 bytes).
4. Transcribe again: no "Getting Transcribe ready" this time — it goes straight to transcribing.

Usage: python3 first_download_check.py <port> <build dir with out/ from electron-vite build> <out dir for pictures>
Needs the internet (about 57 MB, fetched twice at most).
"""
import json, os, shutil, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

PORT = int(sys.argv[1]); B = Path(sys.argv[2]).resolve(); OUT = Path(sys.argv[3]); OUT.mkdir(parents=True, exist_ok=True)
REPO = Path(__file__).resolve().parents[2]
BASE_BYTES = 59_707_625
work = B / 'work-fd'
if work.exists(): shutil.rmtree(work)
vault = work / 'vault'; ud = work / 'ud'; tmp = work / 'tmp'
(vault / 'Voice').mkdir(parents=True); (vault / '.mdnotes').mkdir(); ud.mkdir(parents=True); tmp.mkdir()
shutil.copy(REPO / 'tools/voice-check/fixtures/takes.m4a', vault / 'Voice' / 'talk.m4a')
note = vault / 'Voice' / 'Lecture.md'
note.write_text('# Lecture\n\nAbove.\n\n<audio controls src="talk.m4a"></audio>\n\nEnd.\n')
(vault / '.mdnotes' / 'settings.json').write_text(json.dumps({'spaces': [{'folder': 'Voice'}], 'activeSpaceFolder': 'Voice', 'playStartupAnimation': False}))
(ud / 'config.json').write_text(json.dumps({'vaultPath': str(vault), 'hasOnboarded': True}))

# build-whisper WITHOUT the Base file, where a test copy looks for it (<app path>/build-whisper)
bw = B / 'build-whisper'
if bw.is_symlink() or bw.is_file(): bw.unlink()
elif bw.exists(): shutil.rmtree(bw)
bw.mkdir()
os.symlink(REPO / 'build-whisper' / 'darwin-arm64', bw / 'darwin-arm64')
os.symlink(REPO / 'build-whisper' / 'ggml-silero-v5.1.2.bin', bw / 'ggml-silero-v5.1.2.bin')
assert not (bw / 'ggml-base-q5_1.bin').exists()
if not (B / 'package.json').exists(): shutil.copy(REPO / 'package.json', B / 'package.json')

results = []
def check(name, ok, detail=''):
    results.append(ok); print(('PASS ' if ok else 'FAIL ') + name + (f' — {detail}' if detail else ''))
def kept(): return sorted(p.name for p in (ud / 'whisper').iterdir()) if (ud / 'whisper').exists() else []
def line(page): return page.evaluate("() => document.querySelector('.cm-voice-txwords')?.innerText || ''")

env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}; env['TMPDIR'] = str(tmp)
E = Path.home() / 'notes-app-mac/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
# off-screen, never taking focus (memory: test windows don't steal focus)
# launched by its folder (package.json's main), so the app path — where a test copy looks for build-whisper/ — is B
proc = subprocess.Popen([str(E), str(B), f'--user-data-dir={ud}', f'--remote-debugging-port={PORT}', '--mute-audio'],
                        cwd=str(B), env=env, stdout=open(work / 'app.log', 'w'), stderr=subprocess.STDOUT)
try:
    with sync_playwright() as p:
        page = None
        for _ in range(120):
            try:
                b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}')
                page = next(pg for c in b.contexts for pg in c.pages if pg.url.startswith('file:')); break
            except Exception: time.sleep(0.25)
        page.emulate_media(color_scheme='light', reduced_motion='reduce'); time.sleep(0.6)
        page.wait_for_selector('.tree-row', timeout=30000); time.sleep(1.5)
        page.locator('.tree-title', has_text='Lecture').first.click()
        page.wait_for_function("() => document.querySelector('.cm-voice')?.dataset.state === 'ready'", timeout=30000); time.sleep(1)
        def shot(name):
            box = page.evaluate("""() => { const b = document.querySelector('.cm-voice'); if (!b) return null
              const r = b.getBoundingClientRect(); return { x: Math.max(0, r.x - 30), y: Math.max(0, r.y - 20), width: r.width + 60, height: r.height + 70 } }""")
            if box: page.screenshot(path=str(OUT / name), clip=box)

        # 1 + 2: start, see the download line, cancel part-way
        page.locator('.cm-voice-txstart').click()
        page.wait_for_function("() => /Getting Transcribe ready/.test(document.querySelector('.cm-voice-txwords')?.innerText || '')", timeout=15000)
        page.wait_for_function("() => /· ([1-9]\\d?)%/.test(document.querySelector('.cm-voice-txwords')?.innerText || '')", timeout=60000)
        words = line(page)
        check('1 the line says it is getting ready, with a one-time size', 'Getting Transcribe ready — a one-time 57 MB download' in words, words)
        shot('1-getting-ready.png')
        check('1b a .part file is being written in userData/whisper', any(n.endswith('.part') for n in kept()), str(kept()))
        page.locator('.cm-voice-tx-link', has_text='Cancel').click()
        page.wait_for_function("() => !document.querySelector('.cm-voice-txline[data-mode=\"busy\"]')", timeout=15000)
        time.sleep(1.5)
        check('2 Cancel part-way leaves nothing in userData/whisper', kept() == [], str(kept()))
        check('2b and the Transcribe line is back', page.locator('.cm-voice-txstart').count() == 1)

        # 3: again, all the way
        page.locator('.cm-voice-txstart').click()
        t = time.time(); saw_tx = False
        while time.time() - t < 300 and '<details data-transcript' not in note.read_text():
            if 'Transcribing' in line(page): saw_tx = True
            time.sleep(0.4)
        time.sleep(1.5)
        f = ud / 'whisper' / 'ggml-base-q5_1.bin'
        check('3 the download finished and is kept, whole', f.exists() and f.stat().st_size == BASE_BYTES, str(kept()))
        check('3b it then went on to transcribe', saw_tx)
        check('3c the words landed in the note', '<details data-transcript' in note.read_text())
        shot('3-transcribed.png')

        # 4: Transcribe again — straight to transcribing
        page.locator('.cm-voice').click(button='right'); time.sleep(0.5)
        page.get_by_text('Transcribe again', exact=True).first.click()
        seen = []
        t = time.time()
        while time.time() - t < 8:
            w = line(page)
            if w: seen.append(w)
            if 'Transcribing' in w: break
            time.sleep(0.1)
        check('4 a second Transcribe downloads nothing', not any('Getting' in w for w in seen) and any('Transcribing' in w for w in seen), str(seen[:3]))
        try: b.close()
        except Exception: pass
finally:
    proc.kill()
    subprocess.run(['pkill', '-f', str(tmp)], capture_output=True)
print(f'{sum(results)}/{len(results)} passed')
