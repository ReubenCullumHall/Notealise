"""Bug scan 2026-12-07, Windows pass part D: Transcribe's first download for real (11, control) and renaming a note
from the sidebar while it transcribes (4). The window is off-screen and see-through (tools/app-check/quiet.cjs).
Needs the internet (the 57 MB Base file, once)."""
import sys, os, json, time, shutil, re, subprocess, wave
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from h import *
from playwright.sync_api import sync_playwright

J = os.path.join
R = Results()
HERE = os.path.dirname(os.path.abspath(__file__))
B = BUILD
BASE_BYTES = 59_707_625
SHOTS = J(SP, "shots1207"); os.makedirs(SHOTS, exist_ok=True)
PORT = 9499

# build-whisper WITHOUT the Base file, where a test copy looks for it (<app path>/build-whisper)
bw = J(B, "build-whisper")
if os.path.isdir(bw):
    if os.path.isdir(J(bw, "win32-x64")): os.rmdir(J(bw, "win32-x64")) if os.path.islink(J(bw, "win32-x64")) or os.path.isjunction(J(bw, "win32-x64")) else shutil.rmtree(J(bw, "win32-x64"))
    shutil.rmtree(bw, ignore_errors=True)
os.makedirs(bw)
subprocess.run(["cmd", "/c", "mklink", "/J", J(bw, "win32-x64"), J(REPO, "build-whisper", "win32-x64")], capture_output=True)
shutil.copy(J(REPO, "build-whisper", "ggml-silero-v5.1.2.bin"), J(bw, "ggml-silero-v5.1.2.bin"))
assert os.path.exists(J(bw, "win32-x64", "whisper-cli.exe")) and not os.path.exists(J(bw, "ggml-base-q5_1.bin"))
shutil.copy(J(REPO, "package.json"), J(B, "package.json"))
QUIET = J(SP, "quiet1207.cjs"); shutil.copy(J(HERE, "..", "app-check", "quiet.cjs"), QUIET)

work = J(SP, "v1207-d"); shutil.rmtree(work, ignore_errors=True)
vault = J(work, "vault"); ud = J(work, "ud"); tmp = J(work, "tmp")
for d in (J(vault, "Voice"), J(vault, ".mdnotes"), ud, tmp): os.makedirs(d)
# a ~2-minute spoken recording: Windows' own voice, six times over
src = wave.open(J(SP, "media", "speech.wav"), "rb"); params = src.getparams(); frames = src.readframes(src.getnframes()); src.close()
for name in ("talk.wav", "long.wav"):
    with wave.open(J(vault, "Voice", name), "wb") as out:
        out.setparams(params)
        for _ in range(1 if name == "talk.wav" else 6): out.writeframes(frames)
w(J(vault, "Voice", "Lecture.md"), '# Lecture\n\nAbove.\n\n<audio controls src="talk.wav"></audio>\n\nEnd.\n')
w(J(vault, "Voice", "Rename me.md"), '# Rename me\n\nAbove.\n\n<audio controls src="long.wav"></audio>\n\nEnd.\n')
json.dump({"spaces": [{"folder": "Voice"}], "activeSpaceFolder": "Voice", "playStartupAnimation": False}, open(J(vault, ".mdnotes", "settings.json"), "w"))
json.dump({"vaultPath": vault, "hasOnboarded": True}, open(J(ud, "config.json"), "w"))

kill_port(PORT)
env = {k: v for k, v in os.environ.items() if k != "ELECTRON_RUN_AS_NODE"}
env["TEMP"] = env["TMP"] = tmp
env["NODE_OPTIONS"] = "--require " + QUIET.replace("\\", "/")
proc = subprocess.Popen([ELECTRON, B, f"--user-data-dir={ud}", f"--remote-debugging-port={PORT}", "--mute-audio"],
                        cwd=B, env=env, stdout=open(J(work, "app.log"), "w"), stderr=subprocess.STDOUT)
kept = lambda: sorted(os.listdir(J(ud, "whisper"))) if os.path.isdir(J(ud, "whisper")) else []
def line(pg): return pg.evaluate("() => [...document.querySelectorAll('.cm-voice-txwords')].map(e => e.innerText).join(' / ')")
errors = []
try:
    with sync_playwright() as p:
        pg = None
        for _ in range(160):
            try:
                b = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}")
                pg = next(x for c in b.contexts for x in c.pages if x.url.startswith("file:")); break
            except Exception: time.sleep(0.25)
        pg.emulate_media(color_scheme="light", reduced_motion="reduce"); time.sleep(0.6)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.wait_for_selector(".tree-row", timeout=30000); time.sleep(1.5)
        row = lambda n: pg.locator("aside .tree-row", has=pg.locator(".tree-title", has_text=re.compile("^" + re.escape(n) + "$"))).first

        # 11 control: the first Transcribe downloads the Base file and goes on to transcribe
        row("Lecture").click()
        pg.wait_for_function("() => document.querySelector('.cm-voice')?.dataset.state === 'ready'", timeout=30000); time.sleep(1)
        pg.locator(".cm-voice-txstart").first.click()
        note = J(vault, "Voice", "Lecture.md")
        t = time.time(); saw_get = saw_tx = False
        seen = []
        while time.time() - t < 400 and "<details data-transcript" not in open(note, encoding="utf-8").read():
            l = line(pg)
            if not seen or seen[-1] != l: seen.append(l); print("   line:", repr(l)[:160], round(time.time() - t, 1), kept(), flush=True)
            saw_get |= "Getting Transcribe ready" in l; saw_tx |= "Transcribing" in l
            time.sleep(0.4)
        time.sleep(1.5)
        f = J(ud, "whisper", "ggml-base-q5_1.bin")
        R.add("11 control: the first Transcribe downloads the Base file, whole", os.path.exists(f) and os.path.getsize(f) == BASE_BYTES, f"{kept()} saw 'Getting ready': {saw_get}")
        txt = open(note, encoding="utf-8").read()
        R.add("11 control: ...then transcribes, and the words land in the note", saw_tx and "<details data-transcript" in txt and re.search(r"quick brown fox|test recording", txt, re.I) is not None, txt[-300:].replace("\n", " "))

        # 4 rename the note from the sidebar while it transcribes
        row("Rename me").click()
        pg.wait_for_function("() => document.querySelector('.cm-voice')?.dataset.state === 'ready'", timeout=30000); time.sleep(1)
        pg.locator(".cm-voice-txstart").first.click()
        pg.wait_for_function("() => /Transcribing/.test([...document.querySelectorAll('.cm-voice-txwords')].map(e => e.innerText).join(' '))", timeout=60000)
        time.sleep(1.0)
        before = line(pg); print("   before rename:", before, flush=True)
        row("Rename me").click(button="right"); time.sleep(0.5)
        pg.locator(".menu .menu-item", has_text=re.compile(r"^Rename$")).first.click(); time.sleep(0.6)
        pg.keyboard.press("Control+a"); pg.keyboard.type("Renamed"); pg.keyboard.press("Enter"); time.sleep(1.5)
        moved = os.path.exists(J(vault, "Voice", "Renamed.md")) and not os.path.exists(J(vault, "Voice", "Rename me.md"))
        bar = pg.locator('.cm-voice-txline[data-mode="busy"]').count()
        after = line(pg)
        pg.screenshot(path=J(SHOTS, "d-renamed-mid-transcribe.png"))
        R.add("4 the note is renamed while Transcribe runs, and its bar stays", moved and bar >= 1 and "Transcribing" in after, f"moved={moved}, busy bars={bar}, before='{before}', after='{after}'")
        new = J(vault, "Voice", "Renamed.md")
        t = time.time()
        while time.time() - t < 400 and "<details data-transcript" not in open(new, encoding="utf-8").read():
            time.sleep(0.5)
        time.sleep(1.5)
        txt = open(new, encoding="utf-8").read()
        parked = [x for x in os.listdir(J(vault, ".mdnotes")) if "transcript" in x.lower() or "pending" in x.lower()]
        R.add("4 the words arrive in the renamed note", "<details data-transcript" in txt and re.search(r"quick brown fox|test recording", txt, re.I) is not None, txt[-200:].replace("\n", " "))
        R.add("4 no 'the words go in when you open its note' line", "when you open its note" not in pg.evaluate("document.body.innerText"), f".mdnotes: {parked}")
        R.add("D no page errors", not errors, str(errors[:3]))
        try: b.close()
        except Exception: pass
finally:
    subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
    kill_port(PORT)

print("\nSUMMARY")
for r in R.rows: print(r[1], r[0], "" if r[1] == "PASS" else r[2][:400])
