"""The Mac run of the three fixes made on the PC on 2026-12-09 (shipped in 1.7.8, never tried on a Mac) — the same
checks as tools/windows-check/recheck1209.py, on a build from before them and one with them, each in a fresh notes
folder and profile, twice. Windows off-screen, never focused.
  csv  — a CSV written the way Excel writes one (rows end CRLF, a two-line address cell holds a bare LF), another
         cell edited in the app: does the address cell keep its own LF? (No Excel on this Mac: the bytes are read.)
  web  — Save as -> Web page on a note with a picture and two recordings: does the window try to load anything it
         shouldn't? (and the page still has the picture and both players)
  dl   — Transcribe's first download with the connection dropped as it opens (a --require hook makes the FIRST fetch
         to the download site fail as a reset does): "Check you're online", or a second try that downloads?
         Cancelled once it is downloading.
Usage: WORK=/tmp/recheck1209 python3 tools/mac-check/recheck1209_mac.py   (builds both copies itself; needs the internet)"""
import json, os, re, shutil, signal, subprocess, sys, time, urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
WORK = Path(os.environ.get('WORK', '/tmp/recheck1209')).resolve()
MAC = Path.home() / 'notes-app-mac'
ELECTRON = MAC / 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
NODE = Path.home() / '.local/opt/node/bin/node'
REVS = {'before': '3e1d919', 'after': 'HEAD'}
QUIET = REPO / 'tools/app-check/quiet.cjs'
HOOK = REPO / 'tools/savecopy-check/hook.cjs'
rows = []


def say(kind, name, saw=''):
    rows.append((kind, name, saw))
    print(f'{kind:<5} {name}' + (f' — {saw}' if saw else ''), flush=True)


def build(which):
    """A copy of the app at REVS[which]: <WORK>/build-<which> with package.json, out/, node_modules and build-whisper/
    holding the program but NOT the Base file (so Transcribe downloads it)."""
    src, b = WORK / f'src-{which}', WORK / f'build-{which}'
    if (b / 'out/main/index.js').exists():
        return b
    shutil.rmtree(src, ignore_errors=True)
    src.mkdir(parents=True)
    subprocess.run(f'git archive {REVS[which]} | tar -x -C "{src}"', shell=True, cwd=REPO, check=True)
    (src / 'node_modules').symlink_to(MAC / 'node_modules')
    env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
    env['PATH'] = f'{NODE.parent}:{env["PATH"]}'
    subprocess.run(['node_modules/.bin/electron-vite', 'build', '--outDir', str(b / 'out')], cwd=src, env=env, check=True,
                   stdout=subprocess.DEVNULL)
    shutil.copy(src / 'package.json', b / 'package.json')
    (b / 'node_modules').symlink_to(MAC / 'node_modules')
    (b / 'build-whisper').mkdir()
    (b / 'build-whisper/darwin-arm64').symlink_to(REPO / 'build-whisper/darwin-arm64')
    shutil.copy(REPO / 'build-whisper/ggml-silero-v5.1.2.bin', b / 'build-whisper')
    return b


def media():
    m = WORK / 'media'
    if not (m / 'speech.wav').exists():
        m.mkdir(parents=True, exist_ok=True)
        subprocess.run(['say', '-o', str(m / 'speech.aiff'), 'This is a short talk about the water cycle and how rain forms over the sea.'], check=True)
        subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16@16000', str(m / 'speech.aiff'), str(m / 'speech.wav')], check=True)
        subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', str(m / 'speech.aiff'), str(m / 'memo.m4a')], check=True)
    return m


def vault(name, files, binfiles=None):
    root = WORK / name
    shutil.rmtree(root, ignore_errors=True)
    for rel, txt in files.items():
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_text(txt)
    for rel, data in (binfiles or {}).items():
        (root / rel).write_bytes(data)
    (root / '.mdnotes').mkdir()
    (root / '.mdnotes/settings.json').write_text(json.dumps({'spaces': [{'folder': 'Work'}], 'activeSpaceFolder': 'Work', 'playStartupAnimation': False}))
    return root


class App:
    def __init__(self, p, b, root, port, hook=QUIET, env_extra=None):
        ud = WORK / f'ud-{port}'
        shutil.rmtree(ud, ignore_errors=True)
        ud.mkdir(parents=True)
        (ud / 'config.json').write_text(json.dumps({'vaultPath': str(root), 'hasOnboarded': True}))
        env = {k: v for k, v in os.environ.items() if k != 'ELECTRON_RUN_AS_NODE'}
        env['NODE_OPTIONS'] = f'--require "{hook}"'
        env.update(env_extra or {})
        self.proc = subprocess.Popen([str(ELECTRON), str(b), f'--user-data-dir={ud}', f'--remote-debugging-port={port}', '--mute-audio'],
                                     cwd=b, env=env, stdout=open(WORK / f'app-{port}.log', 'w'), stderr=subprocess.STDOUT)
        for _ in range(240):
            try:
                with urllib.request.urlopen(f'http://127.0.0.1:{port}/json', timeout=0.5) as r:
                    if any(t.get('url', '').startswith('file:') for t in json.loads(r.read())):
                        break
            except Exception:
                pass
            time.sleep(0.25)
        self.b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{port}')
        self.pg = next(x for c in self.b.contexts for x in c.pages if x.url.startswith('file:'))
        self.pg.set_default_timeout(20000)
        self.pg.wait_for_selector('.tree-row', timeout=30000)
        time.sleep(1.5)

    def row(self, name):
        return self.pg.locator('aside .tree-row', has=self.pg.locator('.tree-title', has_text=re.compile('^' + re.escape(name)))).first

    def stop(self):
        try:
            self.b.close()
        except Exception:
            pass
        self.proc.send_signal(signal.SIGTERM)
        try:
            self.proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.proc.kill()


# Excel's own bytes for a sheet with a two-line address (Windows pass, 2026-12-09): rows CRLF, the in-cell break LF.
EXCEL_CSV = b'Name,Address\r\nAnn,"1 High Street\nLeeds"\r\nBob,Flat 2\r\n'


def csv(p, which, run):
    root = vault(f'csv-{which}{run}', {'Work/N.md': '# N\n'}, {'Work/excel.csv': EXCEL_CSV})
    app = App(p, build(which), root, 9521)
    try:
        app.row('excel').click()
        time.sleep(1.5)
        app.pg.locator('table.doc-sheet tbody td', has_text='Flat 2').first.click()
        time.sleep(0.4)
        app.pg.keyboard.press('Meta+a')
        app.pg.keyboard.type('Flat 3')
        app.pg.keyboard.press('Enter')
        time.sleep(2)
    finally:
        app.stop()
    after = (root / 'Work/excel.csv').read_bytes()
    say('info', f'csv [{which} #{run}] after editing ANOTHER cell, the address cell holds '
        + ('\\r\\n (a stray character for Excel)' if b'Street\r\nLeeds' in after else '\\n (as Excel wrote it)'), repr(after))
    return b'Street\r\nLeeds' in after, b'Flat 3' in after


PNG = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010806000000'
                    '1f15c4890000000d4944415478da63f8cf000000020001e5274de40000000049454e44ae426082')


def web(p, which, run):
    memo = (media() / 'memo.m4a').read_bytes()
    root = vault(f'web-{which}{run}',
                 {'Work/Mixed.md': '# Mixed\n\n![a dot](dot.png)\n\n![](memo.m4a)\n\n<audio controls src="lecture.m4a" data-name="Lecture"></audio>\n\nend\n'},
                 {'Work/dot.png': PNG, 'Work/memo.m4a': memo, 'Work/lecture.m4a': memo})
    ctl = WORK / f'ctl-{which}{run}'
    shutil.rmtree(ctl, ignore_errors=True)
    ctl.mkdir()
    target = ctl / 'mixed.html'
    (ctl / 'next-target.txt').write_text(str(target))
    app = App(p, build(which), root, 9522, hook=HOOK, env_extra={'SAVECOPY_DIR': str(ctl)})
    failed = []
    try:
        app.pg.context.on('requestfailed', lambda r: failed.append(r.url.rsplit('/', 1)[-1]))
        app.row('Mixed').click(button='right')
        time.sleep(0.5)
        app.pg.get_by_text('Save as…', exact=True).first.click()
        time.sleep(1.2)
        app.pg.locator('.saveas-choice', has_text='Web page').first.click()
        time.sleep(4)
        app.pg.get_by_role('button', name='Save…').last.click()
        for _ in range(60):
            if target.exists() and target.stat().st_size > 0:
                break
            time.sleep(0.5)
        time.sleep(1.5)
    finally:
        app.stop()
    html = target.read_text(errors='replace') if target.exists() else ''
    players, pic = len(re.findall(r'<audio\b', html)), 'src="data:image/png;base64' in html
    say('info', f'web [{which} #{run}] loads that failed: {sorted(set(failed)) or "none"}; page has {players} players, picture {"in" if pic else "MISSING"}')
    return failed, players == 2 and pic


def dl(p, which, run):
    root = vault(f'dl-{which}{run}', {'Work/Lecture.md': '# Lecture\n\nAbove.\n\n<audio controls src="talk.wav"></audio>\n\nEnd.\n'})
    shutil.copy(media() / 'speech.wav', root / 'Work/talk.wav')
    log = WORK / f'flaky-{which}{run}.log'
    log.unlink(missing_ok=True)
    flaky = WORK / 'flaky.cjs'
    flaky.write_text(f"""require({json.dumps(str(QUIET))})
const fs = require('fs')
let n = 0
const real = globalThis.fetch
globalThis.fetch = async (url, init) => {{
  if (String(url).includes('huggingface')) {{
    n++
    fs.appendFileSync(process.env.FLAKY_LOG, 'fetch ' + n + '\\n')
    if (n === 1) throw Object.assign(new TypeError('fetch failed'), {{ cause: Object.assign(new Error('read ECONNRESET'), {{ code: 'ECONNRESET' }}) }})
  }}
  return real(url, init)
}}
""")
    app = App(p, build(which), root, 9523, hook=flaky, env_extra={'FLAKY_LOG': str(log)})
    seen, got = [], False
    try:
        pg = app.pg
        pg.evaluate("""() => { window.__seen = []; new MutationObserver(() => { const t = document.body.innerText
          for (const l of t.split(String.fromCharCode(10))) if (/Transcrib|online|download/i.test(l) && !window.__seen.includes(l)) window.__seen.push(l) })
          .observe(document.body, { subtree: true, childList: true, characterData: true }) }""")
        app.row('Lecture').click()
        pg.wait_for_function("() => document.querySelector('.cm-voice')?.dataset.state === 'ready'", timeout=30000)
        time.sleep(1)
        pg.locator('.cm-voice-txstart').first.click()
        for i in range(60):
            time.sleep(0.25)
            seen = pg.evaluate('window.__seen')
            if any(re.search(r'download · ([1-9]\d?)%', l) for l in seen):
                got = True
                break
            if any('online' in l for l in seen) and i > 12:
                break
        if got:
            pg.locator('.cm-voice-tx-link', has_text='Cancel').first.click()
            time.sleep(1.5)
    finally:
        app.stop()
    calls = log.read_text().count('fetch') if log.exists() else 0
    online = any("Check you" in l for l in seen)
    say('info', f'dl [{which} #{run}] connection dropped as it opened: tries {calls}; '
        + ('said Check you’re online' if online else '') + (' and ' if online and got else '') + ('went on downloading' if got else ''),
        ' | '.join(x[:70] for x in seen[:6]))
    return online, got, calls


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    for which in REVS:
        build(which)
    res = {}
    with sync_playwright() as p:
        for run in (1, 2):
            for which in REVS:
                res['csv', which, run] = csv(p, which, run)
                res['web', which, run] = web(p, which, run)
                res['dl', which, run] = dl(p, which, run)
    fails = 0
    for run in (1, 2):
        sb, eb = res['csv', 'before', run]
        sa, ea = res['csv', 'after', run]
        ok = sb and not sa and eb and ea
        say('PASS' if ok else 'FAIL', f'CSV #{run}: the break turns into \\r\\n before the fix, stays \\n after (edit saved in both)', f'before={sb} after={sa}')
        fb, okb = res['web', 'before', run]
        fa, oka = res['web', 'after', run]
        ok2 = not fa and oka and okb
        say('PASS' if ok2 else 'FAIL', f'WEB #{run}: no stray loads with the fix; the page is whole in both', f'before={sorted(set(fb))} after={sorted(set(fa))}')
        ob, gb, cb = res['dl', 'before', run]
        oa, ga, ca = res['dl', 'after', run]
        ok3 = ob and not gb and cb == 1 and ga and not oa and ca == 2
        say('PASS' if ok3 else 'FAIL', f'DOWNLOAD #{run}: before says Check you’re online after 1 try; after tries again and downloads',
            f'before online={ob} got={gb} tries={cb}; after online={oa} got={ga} tries={ca}')
        fails += (not ok) + (not ok2) + (not ok3)
    return fails


if __name__ == '__main__':
    sys.exit(main())
