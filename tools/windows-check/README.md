# Windows check harness

What drove the whole 2026-10-09 Windows pass (archive, swipe, tutorials, links/paste/files) without
a human: Python + Playwright over the Chrome debugging port, against a scratch build of the app,
with real OS keys, a real clipboard and real screen grabs where it matters. **Not shipped** and not an
app dependency; needs Python 3 + `pip install playwright pillow numpy` (Playwright's own browsers are
not used — it attaches to the app's Electron).

## Setup (once per pass)

```powershell
$sp = "$env:TEMP\notealise-check"           # or set NOTEALISE_SCRATCH
cd notes-app
npx electron-vite build --outDir "$sp\build\out"
cmd /c mklink /J "$sp\build\node_modules" "$PWD\node_modules"   # a JUNCTION, not a symlink
```

Rebuild after every code change — the harness runs the scratch build, not the source.

## Pieces

- `h.py` — `App(name, vault, port, scale=None)` starts an app on its own `--user-data-dir` and
  `--remote-debugging-port`, `kill_port`, `w(path, text)` to write fixture files, `Results` for PASS/FAIL lines.
- `startapp.py name vault port [scale|-] [keep]` — start an app and leave it running between scripts.
- `ui.py` — `UI(port)`: space switching, tree rows, context menu helpers, `real_shot()` (a real screen grab of
  the window, menu bar 26 px at 100%), `fringe()` (counts ClearType pixels), `raise_window()`.
- `swlib.py` — `Sw(port)` adds real wheel input (`Input.dispatchMouseEvent` with explicit timestamps),
  `Keys(port)` real OS key chords (guarded: refuses unless the app is in front), `set_clip`/`set_clip_files`,
  `resize_window`.

Run scripts with `python -X utf8 -I script.py` and put
`sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))` first (`-I` drops the script folder from the path).

## Traps (all in `notes-app/CLAUDE.md` → Gotchas, "A whole Windows pass can be run from one reusable harness")

Real keys for menu accelerators; Alt-tap + Down for the File menu; `SetForegroundWindow` is refused unless the
input threads are attached; `page.frames` lags (read `iframe` in the DOM); file drops only land over a `.cm-line`;
resize the 1084×655 window; dwell on a folder row before dropping; clicking a file pill opens Word and leaves `~$`
lock files; never put `\n` inside JS held in a Python string.

## The 2026-10-31 pass — ready-made checks (all run from this folder, each prints PASS/FAIL lines)

Build the scratch app first (Setup above), then `powershell -File make_media.ps1` once (spoken test sounds in several
formats — no microphone needed). Run with `python -X utf8 <script>`.

| Script | What it checks |
|---|---|
| `archive_windows.py out` / `onedrive` | the REAL Ctrl+Shift+A key, an odd note name (apostrophe, emoji, brackets, dash), a space with a ~105-character name, Put back — once outside OneDrive, once inside (it makes and deletes `%OneDrive%\_notealise-test-vault`) |
| `bugscan_editor.py` | naming a new note then typing, Tab/Shift+Tab, Enter on an empty bullet, tables, Find in a shut toggle, Search notes, `C#` links, prices, Find & Replace, `/divider` |
| `bugscan_windows.py` | real keys with Settings open, the minimum window size, a folder renamed while typing, a file held open (Move to bin, quit → "Recovered" note), a cut-off settings file, an apostrophe video |
| `quit_windows.py` | typing saved when the window is closed with the × / File → Exit, a second after the last key |
| `voice_windows.py paste` / `record` / `closemid` / `damaged` | pasting sounds of every kind (wma is converted), a fake-microphone recording, closing mid-recording, a damaged file and a 212-character vault path |
| `site_edge.py`, `site_slow_github.py` | the website in the installed Edge (every page, light/dark, desktop/phone width) and the "Download for macOS" wait when GitHub is slow |
| `sharpness.py 1,rounded,light 1.25,sharp,dark …` | text sharpness (ClearType) with the player, mixer, tape card, a dragged paragraph; `scale,corners,theme` |
| `play_press.py` | the voice play button's squeeze and the archive button's press, frame by frame |
| `packaged_smoke.py` | the packaged app (`electron-builder --dir`): opens, plays, records, refuses an inline script |

The Mac scripts in `../voice-check`, `../archive-check` and `../corners-check` also run on Windows now (`WORK` defaults to
`%TEMP%\notealise-check\build`, the same folder the setup above builds into; `NOTE_CRLF=1` makes `voice-check` write Windows
line endings).

More traps (2026-10-31): `Keys(port)` finds the app's process with `Get-NetTCPConnection -State Listen`, which sometimes
returns nothing — build it from the process you started instead (`Keys.__new__(Keys)`, `.pid = app.proc.pid`,
`.h = find_hwnd(pid)`). Python's `write_text` writes CRLF on Windows, which is a different test for the editor (pass
`newline='\n'`). In the archive the sidebar's archive button is called "Back to your notes". A toggle is only a toggle in
its one-line form `<details><summary>Title</summary>`. CDP keys don't reach menu accelerators (Ctrl+N), but Ctrl+F does
reach the editor. A real screen grab only works while the app is in front (`raise_window` before each) and only for rows
inside the window — scroll the line into view first.

Split-view pass (2026-11-01, `../split-check/`): **make a brand-new practice vault for every scenario** — the app saves the open tabs and splits INSIDE the vault (`.mdnotes/settings.json`), so a reused vault restores the last scenario's layout and the next check starts from the wrong picture (a false FAIL, caught by re-running clean). A mid-drag screenshot needs a 1px nudge first (a still pointer may not get its last `dragover`, so a hover outline reads as missing). One-letter note names make a tab piece ~27px wide and the hover × (laid over the name by design) covers all of it — click such a piece with Enter on the focused piece, not a mouse click. And match menu items by their exact label: `'move' in item` matched "Move to archive" and passed a check that should have failed.

## Measuring smoothness (2026-11-01) — `smooth_check.py`

For "it's laggy / not smooth". `python -X utf8 -I smooth_check.py slider [collection|every]`, `… click`, `… colour`.
Each run copies the real vault (the one in `%APPDATA%\notes-app\config.json`) into the scratch folder, measures,
and deletes the copy — an empty practice vault hides the cost (the first slider fix measured smooth on one and was
still laggy in Reuben's hands). It counts frame gaps with `requestAnimationFrame` (over 25 ms is a stutter you can
see), long tasks (over 50 ms: the window frozen), and for `click` CDP `Performance.getMetrics` per click.

- **Before/after:** build HEAD into its own folder and point `BUILD=` at it — `git archive --format=zip -o <tmp>.zip HEAD`,
  `Expand-Archive`, junction `node_modules` in, `npx electron-vite build --outDir $env:TEMP\notealise-check\build-head\out`,
  junction `node_modules` into `build-head` too. Same script, same input, both builds.
- **Where the time goes:** CDP `Profiler.start` / `Profiler.stop` around the drag and sum self time per function — the
  build isn't minified, so names are real. Style work forced from script shows up as `getBoundingClientRect` /
  `getPropertyValue` self time.
- **Traps:** Look's page has more than one colour square — the folder-colour picker comes first (it saves only when
  you confirm); use the accent's own panel (the "Any colour" button's `ancestor::div[2]`). The accent's shades come
  from the colour's HUE alone, so a near-grey accent, or a drag in the square, recolours nothing — pick a strong
  colour and drag the strip; the script prints how many different shades it saw. The vault copy sits in TEMP, not
  OneDrive, so OneDrive's slower writes are NOT reproduced. Python's `shutil` needs `\\?\` long paths for a real vault.

## Mac scripts on Windows — `mac-scripts/` (2026-11-29)

`python -X utf8 mac-scripts/run.py ../app-check/run_list_hang.py 9421 <shots>` runs a Mac check script as it is: `lab.py` stands in for
`app-check/lab.py` (Electron path, closing, memory), files are written with LF and Meta+ keys become Control+. `LAB_EXTRA` adds Electron flags
(`--force-device-scale-factor=1.25`). `dlg.py` answers a real Save/Open box through its own controls, so nothing is typed into Reuben's windows.

**Mac scripts that start Electron themselves** (`newtop-check/check.py`, 2026-12-06) don't go through `lab.py`: copy the script,
point its `ELECTRON` at `node_modules/electron/dist/electron.exe`, and give `NODE_OPTIONS=--require` a **forward-slash** path
(`QUIET.as_posix()`) — a backslash path is stripped to `C:Usersrc-h0…` and the app never opens.

## The 2026-12-07/09 pass — `scan1207_a.py` … `scan1207_e.py`, `recheck1209.py`

a: CSV cells + `;` CSVs + a held settings.json at launch + newer-version keys · b: copy cut inside blocks, Toggle list, a binned
loose note across spaces, chart Split / Alt+click, Pinned drops · c: Save a copy, web page players / too-big recording, pictures,
PDF, Word (read back in REAL Word) · d: Transcribe's real first download + rename mid-run · e: 125/150%, light/dark.
`recheck1209.py` runs a bug on a build of HEAD (`%TEMP%\notealise-check\build-head`) and on the fixed build, fresh vault each, twice.

Things learned (none of them app bugs):
- **Real Excel and Word over COM** make and read test files without a window: `Excel.Application` → `Workbooks.Add()`, a cell
  with `[char]10` inside, `SaveAs(path, 62)` (CSV UTF-8: BOM, `\r\n` rows, bare `\n` inside a quoted cell); reopen and print the
  cell's character codes to see a stray `\r` (13). Word: `Documents.Open(path, $false, $true)`, each paragraph's
  `Range.ListFormat.ListString` is the number Word shows. Always `Quit()` in a `finally`.
- **Off-screen grabs that keep ClearType:** `PrintWindow(hwnd, dc, 3)` (client only + full content) on a window parked at
  x = -4000 by `../savecopy-check/hook.cjs`, launched with `--disable-features=CalculateNativeWinOcclusion` (`scan1207_e.py grab`).
  Nothing on Reuben's screen is captured. (`quiet.cjs` makes the window see-through — don't use it for grabs.)
- **"Nothing covers a control" must skip hidden buttons:** the sidebar's hover buttons sit at opacity 0 / `pointer-events: none`
  at rest, so `elementFromPoint` passes through them and every one reads as "covered". Filter on computed style first.
- **A held settings.json:** `CreateFileW(path, GENERIC_READ, 0 /* share nothing */, …)` from Python; the app's read retries ride
  out 0.3 s holds; a longer one shows the "busy" notice.
- **The download site (huggingface.co) resets connections from this PC now and then**, outside the app too (`fetch` HEAD gave
  ECONNRESET 5 times in 6). Since v1.7.8 the app tries once more; a test of that path forces the first reset with a `--require`
  hook that wraps `globalThis.fetch` in main (`recheck1209.py` FLAKY) rather than waiting for the real one.
- **Never click in a test window a script is driving** — a hand-made Transcribe click during `scan1207_d.py` started the
  download the script was timing and muddied its result; open a second window on its own port instead.
- **A copied check script can lose its `\n`s**: patching a Python file whose strings hold `\n` through a heredoc + `str.replace`
  turned them into real newlines (SyntaxError). Patch with the Edit tool, or write the new text from a file.

## The 2026-12-11/12 pass — `scan1211.py`, `recheck1212.py`, `usemenu_fit.py`

`python -X utf8 -I scan1211.py c1 c2 c3 …` runs the bug-scan 2026-12-11 checks (c1 held own sync file, c2 another computer's,
c3 failing save + close, c4 rename after typing ×10, c5/c6/c11 REAL keys — the window comes to the front, c7 links, c8 accents,
c9a/c9b CSV + real Excel, c10 byte-order mark, c13 emptied note, c15 Reset). `VROOT=<folder>` puts the throwaway vaults there (an
OneDrive folder for the inside run); `BUILD_DIR` names the build under `%TEMP%\notealise-check`. `recheck1212.py c1` / `e light 1.25`
are the 2026-12-12 re-checks (refusal words; Escape inside Settings with real keys, light/dark, 100/125%). Traps: while the settings
file is held a space click does nothing until the app re-reads it (`window.api.settingsHeld()`), so wait for that before judging a
look; Go to a heading labels repeated names "Food in Day"; a file row in the sidebar may carry its extension (match by substring).
`two_apps.py` / `break.py` on Windows: copy them with `HERE`/`ELECTRON` pointed at this repo and `VAULT` from `VAULTDIR`, and their
`quiet.cjs` into a space-free `WORK` folder (NODE_OPTIONS can't take the OneDrive path).
