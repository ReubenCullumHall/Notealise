"""Re-check of the three fixes from 2026-12-09, on the build from before them (build-head) and the new one (build),
each in a fresh vault and profile, twice. Windows only; windows off-screen.
  excel  — a CSV made by real Excel (a two-line address), another cell edited in the app: is the address cell's break
           still Excel's own, and does Excel read the cell back without a stray character?
  web    — Save as -> Web page on a note with a picture and two recordings: does the window try to load anything from
           the app's own folder? (and the page still has the picture and both players)
  dl     — Transcribe's first download with the connection dropped as it opens (a --require hook makes the FIRST
           fetch to the download site fail as a reset does): "Check you're online", or a second try that downloads?
           Cancelled once it is downloading, to save the 57 MB.
Usage: python -X utf8 -I recheck1209.py"""
import sys, os, json, time, shutil, re, subprocess, hashlib, base64
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import h
from h import App, Results, SP, w, kill_port, ELECTRON, REPO
from playwright.sync_api import sync_playwright

J = os.path.join
R = Results()
BUILDS = {"before": J(SP, "build-head"), "after": J(SP, "build")}
HERE = os.path.dirname(os.path.abspath(__file__))
QUIET = J(SP, "quiet1207.cjs"); shutil.copy(J(HERE, "..", "app-check", "quiet.cjs"), QUIET)
HOOK = J(SP, "hook1207.cjs"); shutil.copy(J(HERE, "..", "savecopy-check", "hook.cjs"), HOOK)
CTL = J(SP, "ctl1209"); os.makedirs(CTL, exist_ok=True)

def excel_csv(path):
    ps = ("$x = New-Object -ComObject Excel.Application; $x.Visible=$false; $x.DisplayAlerts=$false; try { $wb=$x.Workbooks.Add(); "
          "$s=$wb.Worksheets.Item(1); $s.Cells.Item(1,1).Value2='Name'; $s.Cells.Item(1,2).Value2='Address'; $s.Cells.Item(2,1).Value2='Ann'; "
          "$s.Cells.Item(2,2).Value2=('1 High Street' + [char]10 + 'Leeds'); $s.Cells.Item(3,1).Value2='Bob'; $s.Cells.Item(3,2).Value2='Flat 2'; "
          f"$wb.SaveAs('{path}', 62); $wb.Close($false) }} finally {{ $x.Quit() }}")
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=120)

def excel_reads(path):
    ps = (f"$x = New-Object -ComObject Excel.Application; $x.Visible=$false; $x.DisplayAlerts=$false; try {{ $wb=$x.Workbooks.Open('{path}'); "
          "$v=$wb.Worksheets.Item(1).Cells.Item(2,2).Value2; Write-Output ([int[]][char[]]$v -join ','); $wb.Close($false) } finally { $x.Quit() }")
    codes = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=120).stdout.strip()
    return [int(c) for c in codes.split(",") if c.strip().isdigit()]

def fresh_vault(name, files, binfiles=None):
    root = J(SP, name); shutil.rmtree(root, ignore_errors=True)
    for rel, txt in files.items(): w(J(root, *rel.split("/")), txt)
    for rel, b in (binfiles or {}).items():
        os.makedirs(os.path.dirname(J(root, rel)), exist_ok=True); open(J(root, rel), "wb").write(b)
    os.makedirs(J(root, ".mdnotes"), exist_ok=True)
    json.dump({"spaces": [{"folder": "Work"}], "activeSpaceFolder": "Work", "playStartupAnimation": False}, open(J(root, ".mdnotes", "settings.json"), "w"))
    return root

def row(pg, n):
    return pg.locator("aside .tree-row", has=pg.locator(".tree-title", has_text=re.compile("^" + re.escape(n)))).first

# ------------------------------------------------------------------ excel
def excel(which, run):
    h.BUILD = BUILDS[which]
    root = fresh_vault(f"rc-excel-{which}{run}", {"Work/N.md": "# N\n"})
    f = J(root, "Work", "excel.csv"); excel_csv(f)
    made = open(f, "rb").read()
    os.environ["NODE_OPTIONS"] = "--require " + QUIET.replace("\\", "/")
    app = App(f"rcx{which}", root, port=9511, extra=["--mute-audio"]); app.start()
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5)
            row(pg, "excel").click(); time.sleep(1.5)
            pg.locator("table.doc-sheet tbody td", has_text="Flat 2").first.click(); time.sleep(0.4)
            pg.keyboard.press("Control+a"); pg.keyboard.type("Flat 3"); pg.keyboard.press("Enter"); time.sleep(2)
    finally:
        app.stop()
    after = open(f, "rb").read()
    codes = excel_reads(f)
    stray = 13 in codes
    R.add(f"excel [{which} #{run}] Excel made {'\\n' if b'Street\\nLeeds' in made else '?'} in the cell; after editing ANOTHER cell the address cell holds "
          f"{'\\r\\n' if b'Street\\r\\nLeeds' in after else '\\n'}; Excel reads the cell {'WITH a stray character' if stray else 'clean'}",
          "info", repr(after))
    return stray, b"Flat 3" in after

# ------------------------------------------------------------------ web
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
def web(which, run):
    h.BUILD = BUILDS[which]
    memo = open(J(SP, "media", "memo.m4a"), "rb").read()
    root = fresh_vault(f"rc-web-{which}{run}", {"Work/Mixed.md": "# Mixed\n\n![a dot](dot.png)\n\n![](memo.m4a)\n\n<audio controls src=\"lecture.m4a\" data-name=\"Lecture\"></audio>\n\nend\n"},
                       {"Work/dot.png": PNG, "Work/memo.m4a": memo, "Work/lecture.m4a": memo})
    out = J(SP, f"rc-web-out-{which}{run}"); shutil.rmtree(out, ignore_errors=True); os.makedirs(out)
    target = J(out, "mixed.html"); open(J(CTL, "next-target.txt"), "w").write(target)
    os.environ["NODE_OPTIONS"] = "--require " + HOOK.replace("\\", "/"); os.environ["SAVECOPY_DIR"] = CTL
    app = App(f"rcw{which}", root, port=9512, extra=["--mute-audio"]); app.start()
    failed = []
    try:
        with sync_playwright() as p:
            pg = app.connect(p); time.sleep(1.5); pg.set_default_timeout(15000)
            pg.context.on("requestfailed", lambda r: failed.append(r.url.rsplit("/", 1)[-1]))
            row(pg, "Mixed").click(button="right"); time.sleep(0.5)
            pg.get_by_text("Save as…", exact=True).first.click(); time.sleep(1.2)
            pg.locator(".saveas-choice", has_text="Web page").first.click(); time.sleep(4)
            pg.get_by_role("button", name="Save…").last.click()
            for _ in range(60):
                if os.path.exists(target) and os.path.getsize(target) > 0: break
                time.sleep(0.5)
            time.sleep(1.5)
    finally:
        app.stop()
    html = open(target, encoding="utf-8", errors="replace").read() if os.path.exists(target) else ""
    players, pic = len(re.findall(r"<audio\b", html)), 'src="data:image/png;base64' in html
    R.add(f"web [{which} #{run}] loads that failed: {sorted(set(failed)) or 'none'}; saved page has {players} players, picture {'in' if pic else 'MISSING'}", "info", "")
    return failed, players == 2 and pic

# ------------------------------------------------------------------ dl
FLAKY = J(SP, "flaky1209.cjs")
open(FLAKY, "w").write(f"""require({json.dumps(QUIET.replace(chr(92), '/'))})
const fs = require('fs')
const log = {json.dumps(J(SP, 'flaky1209.log').replace(chr(92), '/'))}
let n = 0
const real = globalThis.fetch
globalThis.fetch = async (url, init) => {{
  if (String(url).includes('huggingface')) {{
    n++
    fs.appendFileSync(log, 'fetch ' + n + '\\n')
    if (n === 1) throw Object.assign(new TypeError('fetch failed'), {{ cause: Object.assign(new Error('read ECONNRESET'), {{ code: 'ECONNRESET' }}) }})
  }}
  return real(url, init)
}}
""")
def dl(which, run):
    B = BUILDS[which]
    bw = J(B, "build-whisper")
    if not os.path.exists(J(bw, "win32-x64", "whisper-cli.exe")):
        os.makedirs(bw, exist_ok=True)
        subprocess.run(["cmd", "/c", "mklink", "/J", J(bw, "win32-x64"), J(REPO, "build-whisper", "win32-x64")], capture_output=True)
        shutil.copy(J(REPO, "build-whisper", "ggml-silero-v5.1.2.bin"), J(bw, "ggml-silero-v5.1.2.bin"))
    assert not os.path.exists(J(bw, "ggml-base-q5_1.bin"))
    root = fresh_vault(f"rc-dl-{which}{run}", {"Work/Lecture.md": '# Lecture\n\nAbove.\n\n<audio controls src="talk.wav"></audio>\n\nEnd.\n'})
    shutil.copy(J(SP, "media", "speech.wav"), J(root, "Work", "talk.wav"))
    ud = J(SP, f"ud-rcd{which}"); shutil.rmtree(ud, ignore_errors=True); os.makedirs(ud)
    json.dump({"vaultPath": root, "hasOnboarded": True}, open(J(ud, "config.json"), "w"))
    if os.path.exists(J(SP, "flaky1209.log")): os.remove(J(SP, "flaky1209.log"))
    PORT = 9513; kill_port(PORT)
    env = {k: v for k, v in os.environ.items() if k != "ELECTRON_RUN_AS_NODE"}
    env["NODE_OPTIONS"] = "--require " + FLAKY.replace("\\", "/")
    proc = subprocess.Popen([ELECTRON, B, f"--user-data-dir={ud}", f"--remote-debugging-port={PORT}", "--mute-audio"], cwd=B, env=env,
                            stdout=open(J(SP, f"rcd-{which}.log"), "w"), stderr=subprocess.STDOUT)
    seen = []
    try:
        with sync_playwright() as p:
            for _ in range(160):
                try:
                    b = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}"); pg = next(x for c in b.contexts for x in c.pages if x.url.startswith("file:")); break
                except Exception: time.sleep(0.25)
            pg.wait_for_selector(".tree-row", timeout=30000); time.sleep(1.5)
            pg.evaluate("""() => { window.__seen = []; new MutationObserver(() => { const t = document.body.innerText
              for (const l of t.split(String.fromCharCode(10))) if (/Transcrib|online|download/i.test(l) && !window.__seen.includes(l)) window.__seen.push(l) })
              .observe(document.body, { subtree: true, childList: true, characterData: true }) }""")
            row(pg, "Lecture").click()
            pg.wait_for_function("() => document.querySelector('.cm-voice')?.dataset.state === 'ready'", timeout=30000); time.sleep(1)
            pg.locator(".cm-voice-txstart").first.click()
            got = False
            for _ in range(40):
                time.sleep(0.25)
                seen = pg.evaluate("window.__seen")
                if any(re.search(r"download · ([1-9]\d?)%", l) for l in seen): got = True; break
                if any("online" in l for l in seen) and _ > 12: break
            if got:
                pg.locator(".cm-voice-tx-link", has_text="Cancel").first.click(); time.sleep(1.5)
    finally:
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True); kill_port(PORT)
    calls = open(J(SP, "flaky1209.log")).read().count("fetch") if os.path.exists(J(SP, "flaky1209.log")) else 0
    online = any("Check you" in l for l in seen)
    R.add(f"dl [{which} #{run}] connection dropped as it opened: tries {calls}; {'said Check you’re online' if online else ''}{' and ' if online and got else ''}{'went on downloading' if got else ''}",
          "info", " | ".join(x[:70] for x in seen[:6]))
    return online, got, calls

res = {}
for run in (1, 2):
    for which in ("before", "after"):
        res[("excel", which, run)] = excel(which, run)
        res[("web", which, run)] = web(which, run)
        res[("dl", which, run)] = dl(which, run)
os.environ.pop("NODE_OPTIONS", None)

for run in (1, 2):
    sb, eb = res[("excel", "before", run)]; sa, ea = res[("excel", "after", run)]
    R.add(f"EXCEL #{run}: the bug shows before the fix and is gone after", sb and not sa and eb and ea, f"stray before={sb} after={sa}")
    fb, okb = res[("web", "before", run)]; fa, oka = res[("web", "after", run)]
    R.add(f"WEB #{run}: stray loads before, none after; page whole in both", bool(fb) and not fa and okb and oka, f"before={sorted(set(fb))} after={sorted(set(fa))}")
    ob, gb, cb = res[("dl", "before", run)]; oa, ga, ca = res[("dl", "after", run)]
    R.add(f"DOWNLOAD #{run}: before says Check you're online after 1 try; after tries again and downloads", ob and not gb and cb == 1 and ga and not oa and ca == 2, f"before online={ob} got={gb} tries={cb}; after online={oa} got={ga} tries={ca}")

print("\nSUMMARY")
for r in R.rows: print(r[1], r[0], "" if r[1] in ("PASS", "info") else r[2][:300])
