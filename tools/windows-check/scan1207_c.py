"""Bug scan 2026-12-07, Windows pass part C: Save a copy with a note in the Bin (10), Save as -> Web page with an
imported voice note and an app-recorded one (12), a recording too big for one file (13), Save as -> Word with a
numbered list inside a numbered list starting at 3 (16). The window stays off-screen and the Save boxes are
answered by tools/savecopy-check/hook.cjs (copied to a path without spaces)."""
import sys, os, json, time, shutil, re, zipfile, wave, struct, subprocess, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from h import *
from playwright.sync_api import sync_playwright

J = os.path.join
R = Results()
HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = J(SP, "shots1207"); os.makedirs(SHOTS, exist_ok=True)
MEDIA = J(SP, "media")
CTL = J(SP, "ctl1207"); OUT = J(SP, "out1207")
for d in (CTL, OUT): shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
open(J(CTL, "next-target.txt"), "w").write("")
HOOK = J(SP, "hook1207.cjs"); shutil.copy(J(HERE, "..", "savecopy-check", "hook.cjs"), HOOK)

root = J(SP, "v1207-c"); shutil.rmtree(root, ignore_errors=True)
w(J(root, "Work", "Keep.md"), "# Keep\n\nkept\n")
w(J(root, "Work", "Gone.md"), "# Gone\n\nto the bin\n")
w(J(root, "Work", "Voice.md"), "# Voice\n\nImported:\n\n![](memo.m4a)\n\nRecorded here:\n\n<audio controls src=\"lecture.m4a\" data-name=\"Lecture\"></audio>\n\nend\n")
w(J(root, "Work", "Big.md"), "# Big\n\nSmall one:\n\n![](memo.m4a)\n\nHuge one:\n\n<audio controls src=\"big.wav\" data-name=\"Huge lecture\"></audio>\n\nend\n")
w(J(root, "Work", "Pic.md"), "# Pic\n\n![a dot](dot.png)\n\nafter\n")
import base64; open(J(root, "Work", "dot.png"), "wb").write(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
w(J(root, "Work", "Word.md"), "# Word\n\n1. outer one\n   3. inner three\n   4. inner four\n2. outer two\n")
shutil.copy(J(MEDIA, "memo.m4a"), J(root, "Work", "memo.m4a"))
shutil.copy(J(MEDIA, "memo.m4a"), J(root, "Work", "lecture.m4a"))
# ~125 MB WAV (24 min mono 16-bit 44.1 kHz), a quiet tone
with wave.open(J(root, "Work", "big.wav"), "wb") as wv:
    wv.setnchannels(1); wv.setsampwidth(2); wv.setframerate(44100)
    sec = b"".join(struct.pack("<h", int(800 * math.sin(2 * math.pi * 220 * i / 44100))) for i in range(44100))
    for _ in range(int(125e6 // len(sec))): wv.writeframes(sec)
os.makedirs(J(root, ".mdnotes"), exist_ok=True)
json.dump({"spaces": [{"folder": "Work"}], "activeSpaceFolder": "Work"}, open(J(root, ".mdnotes", "settings.json"), "w"))
json.dump({"entries": {"Work/Keep.md": {"pinned": True}}, "trash": [], "recovery": []}, open(J(root, ".mdnotes", "workspace.json"), "w"))
print("big.wav", os.path.getsize(J(root, "Work", "big.wav")) // 1e6, "MB")

os.environ["NODE_OPTIONS"] = "--require " + HOOK.replace("\\", "/")
os.environ["SAVECOPY_DIR"] = CTL

def row(pg, name):
    return pg.locator('aside .tree-row', has=pg.locator('.tree-title', has_text=re.compile('^' + re.escape(name) + '$'))).first
def wait_file(p, t=90):
    last = -1
    for _ in range(t * 2):
        if os.path.exists(p):
            s = os.path.getsize(p)
            if s == last and s > 0: return True
            last = s
        time.sleep(0.5)
    return False
def save_as(pg, note, fmt, target, shot):
    open(J(CTL, "next-target.txt"), "w").write(target)
    row(pg, note).click(button='right'); time.sleep(0.5)
    pg.get_by_text('Save as…', exact=True).first.click(); time.sleep(1.2)
    pg.locator('.saveas-choice', has_text=fmt).first.click(); time.sleep(4.0)
    text = pg.evaluate("document.body.innerText")
    pg.screenshot(path=J(SHOTS, shot))
    pg.get_by_role('button', name='Save…').last.click()
    ok = wait_file(target)
    time.sleep(1.0)
    if pg.locator('.saveas-choice').count():
        pg.keyboard.press('Escape'); time.sleep(0.8)
    return ok, text

app = App("c", root, port=9497, extra=["--mute-audio"]); app.start()
try:
    with sync_playwright() as p:
        pg = app.connect(p); time.sleep(1.5); pg.set_default_timeout(15000)
        FAILED = []
        pg.context.on("requestfailed", lambda r: FAILED.append((r.url[:160], r.failure)))
        mark = lambda tag: FAILED.append(("--- " + tag, None))
        # bin Gone
        row(pg, "Gone").click(button='right'); time.sleep(0.5)
        pg.get_by_text("Move to bin", exact=False).last.click(); time.sleep(1.5)
        ws = json.load(open(J(root, ".mdnotes", "workspace.json"), encoding='utf-8'))
        R.add("10 setup: one note in the Bin", len(ws.get("trash", [])) == 1, str([t.get('name') for t in ws.get('trash', [])]))

        mark('bin')
        # 10 Save a copy
        target = J(OUT, "copy.zip"); open(J(CTL, "next-target.txt"), "w").write(target)
        pg.locator('button[aria-label="Settings"]').click(); time.sleep(1.0)
        pg.locator('[role="dialog"] button', has_text='Data').first.click(); time.sleep(0.5)
        pg.locator('[role="dialog"] button', has_text='Save a copy').first.click(); time.sleep(0.6)
        pg.locator('[role="dialog"] button', has_text='Save a copy of everything').last.click()
        pg.wait_for_function("() => !document.querySelector('[role=dialog]').innerText.includes('Saving…')", timeout=120000)
        time.sleep(0.6)
        line = pg.locator('[role="dialog"]').first.inner_text()
        R.add("10 Save a copy writes the .zip", os.path.exists(target), line[line.find('Saved'):][:140])
        pg.keyboard.press('Escape'); time.sleep(1.5)

        mark('savecopy')
        # 12 Web page: imported + recorded voice notes both get a player
        t = J(OUT, "voice.html")
        ok, text = save_as(pg, "Voice", "Web page", t, "c-voice-web.png")
        html = open(t, encoding='utf-8', errors='replace').read() if ok else ""
        n_audio = len(re.findall(r'<audio\b', html))
        R.add("12 web page: the imported ![](memo.m4a) and the recorded voice note both get a player", ok and n_audio == 2, f"saved={ok}, players={n_audio}, size={len(html)//1024} KB")

        mark('voice')
        # 13 a recording too big for one file
        t = J(OUT, "big.html")
        ok, text = save_as(pg, "Big", "Web page", t, "c-big-web.png")
        html = open(t, encoding='utf-8', errors='replace').read() if ok else ""
        n_audio = len(re.findall(r'<audio\b', html))
        msg = "One recording is too big to fit in the file" in text
        R.add("13 the window says 'One recording is too big to fit in the file…'", msg, [l for l in text.split('\n') if 'big' in l.lower()][:3].__repr__())
        R.add("13 Save works: the small recording gets a player, the huge one stays a label", ok and n_audio == 1 and 'Huge lecture' in html, f"saved={ok}, players={n_audio}, size={len(html)//(1<<20)} MB")

        mark('big')
        t = J(OUT, "pic.html")
        ok, text = save_as(pg, "Pic", "Web page", t, "c-pic-web.png")
        html = open(t, encoding='utf-8', errors='replace').read() if ok else ""
        R.add("web page: a picture in the note is still put in the page", ok and 'src="data:image/png;base64' in html, f"saved={ok}")
        t = J(OUT, "pic.pdf")
        ok, text = save_as(pg, "Pic", "PDF", t, "c-pic-pdf.png")
        R.add("PDF: still saves", ok, f"saved={ok} size={os.path.getsize(t) if ok else 0}")
        # 16 Word
        t = J(OUT, "word.docx")
        ok, text = save_as(pg, "Word", "Word document", t, "c-word.png")
        fmts = []
        if ok:
            with zipfile.ZipFile(t) as z:
                num = z.read("word/numbering.xml").decode()
            fmts = sorted(set(re.findall(r'w:numFmt w:val="(\w+)"', num)))
            has3 = any('<w:start w:val="3"/>' in l for l in re.findall(r'<w:lvl w:ilvl="1"[^>]*>[\s\S]*?</w:lvl>', num))
        R.add("16 Word file: nested numbered list is decimal and starts at 3 (no a./i.)", ok and 'lowerLetter' not in fmts and 'lowerRoman' not in fmts and has3, f"saved={ok}, formats={fmts}")
        print("FAILED REQUESTS:", *FAILED, sep=chr(10) + "  ")
        R.add("C no page errors", not app.errors, str(app.errors[:3]))
finally:
    app.stop()
    os.environ.pop("NODE_OPTIONS", None)

# 16 in real Word: what each paragraph's number reads
docx = J(OUT, "word.docx")
if os.path.exists(docx):
    ps = r'''$ErrorActionPreference='Stop'
$w = New-Object -ComObject Word.Application; $w.Visible = $false; $w.DisplayAlerts = 0
try { $d = $w.Documents.Open('%s', $false, $true)
  foreach ($p in $d.Paragraphs) { $t = $p.Range.Text.Trim(); if ($t) { Write-Output ("{0}|{1}" -f $p.Range.ListFormat.ListString, $t) } }
  $d.Close(0) } finally { $w.Quit() }''' % docx
    r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=120)
    lines = [l for l in r.stdout.splitlines() if '|' in l]
    got = {l.split('|', 1)[1]: l.split('|', 1)[0] for l in lines}
    R.add("16 in real Word: outer 1. 2., inner 3. 4.", got.get('inner three') == '3.' and got.get('inner four') == '4.' and got.get('outer one') == '1.' and got.get('outer two') == '2.', f"{lines} {r.stderr[:200]}")

# 10 unzip and open the copy as the notes folder
unz = J(OUT, "unz"); shutil.rmtree(unz, ignore_errors=True)
with zipfile.ZipFile(J(OUT, "copy.zip")) as z: z.extractall(unz)
top = J(unz, os.listdir(unz)[0])
wsz = json.load(open(J(top, ".mdnotes", "workspace.json"), encoding='utf-8'))
R.add("10 the copy's workspace lists no Bin/Recovery items, keeps the pin", not wsz.get("trash") and not wsz.get("recovery") and (wsz.get("entries", {}).get("Work/Keep.md") or {}).get("pinned"), json.dumps(wsz)[:200])
app = App("c2", top, port=9498, extra=["--mute-audio"]); app.start()
try:
    with sync_playwright() as p:
        pg = app.connect(p); time.sleep(1.5)
        pinned = pg.locator('.pin-zone .tree-title', has_text='Keep').count()
        bin_btn = pg.locator('aside [data-tip^="Bin — deleted"]').first
        bin_btn.click(); time.sleep(1.2)
        body = pg.evaluate("document.querySelector('aside').innerText")
        pg.screenshot(path=J(SHOTS, "c-unzipped-bin.png"))
        R.add("10 the unzipped copy opens with Keep pinned and an empty Bin", pinned == 1 and 'Gone' not in body, body[:200].replace('\n', ' | '))
        R.add("10 no page errors", not app.errors, str(app.errors[:3]))
finally:
    app.stop()

print("\nSUMMARY")
for r in R.rows: print(r[1], r[0], "" if r[1] == "PASS" else r[2][:400])
