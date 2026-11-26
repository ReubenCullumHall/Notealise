# Print / Save as PDF check (2026-11-03)

What it proves, in a real window: right-click a note → Save as… → the Save as window
(format PDF / Web page, page Plain / Keep my look, live preview) → Save… → a real file is
written; the page holds everything in `seed.py`'s notes. Print… opens the same window.
Pure parts (markdown → page HTML, the font-file allow-check) are in `npm test`
(`src/renderer/src/print/noteHtml.test.ts`, `src/shared/printNote.test.ts`).

## Run it (Mac; Windows needs the same steps with its own paths)

1. Scratch copy of the project with `node_modules` linked (never `~/notes-app-mac`'s source —
   other sessions share it). `python3 test_hooks.py <scratch-copy>` adds three TEST-ONLY lines
   to the COPY's `src/main/printNote.ts`: with `PRINT_TEST_OUT=<dir>` set, Save as PDF skips the
   native dialog and writes `<dir>/pdf-<time>.pdf`, the finished page is kept as
   `<dir>/last-pdf.html`, and the print dialog's outcome goes to `<dir>/print-result.txt`.
   The real file is never edited.
2. `electron-vite build --outDir <out>`, `python3 seed.py <vault> <ud>`.
3. `env -u ELECTRON_RUN_AS_NODE PRINT_TEST_OUT=<pdfs> electron <out>/main/index.js
   --user-data-dir=<ud> --remote-debugging-port=<free port> --remote-allow-origins='*'`
   (check the port with `lsof` first: two sessions both picked 9333 on 2026-11-03).
4. `S=<scratch> CLICKS="Web page,Keep my look" SAVE=1 node ui.js` — opens the window from the
   sidebar, clicks those choices (screenshot after each), presses Save…. Env: `NOTE=More`,
   `ITEM="Print…"`, `DARK=1` (dark theme). Needs Playwright from `~/.local/webtools`; to open a
   saved web page, launch Chrome for Testing from `~/Library/Caches/ms-playwright/chromium-*/`.
5. Look at the PDF: `qlmanage -t -s 1300 -o <dir> file.pdf` shows page 1 only.

## A whole folder (2026-11-26)
`python3 seed_folder.py <vault> <ud>`, launch as in step 3 (quietly: `NODE_OPTIONS="--require <copy of
tools/app-check/quiet.cjs>"` — a path with spaces breaks NODE_OPTIONS, so copy it somewhere without), then
`S=<shots> PORT=<port> FORMAT=PDF SAVE=1 node folder.js` (also `FORMAT="Web page"`, and `EMPTY=Empty` after
`mkdir <vault>/School/Physics/Empty` for the no-notes message). Seen on the Mac: 5 pages in the sidebar's order, 8
links that jump inside the PDF (named destinations) and the web page, Rome and a missing note left as words, the
PDF and the other-file line, no window for an empty folder.

6. Paper choices (2026-11-26): `S=<out> PORT=<port> NOTE="<note>" SAVE=1 node paper.js` (open → each tick →
   US Letter → Web page hides them → back; prints caption + tick states, saves a PDF) and
   `S=<out> PDFS=<PRINT_TEST_OUT dir> PORT=<port> node paper_more.js` (fast clicking ends on the last choice,
   Print shows them, a saved web page has no margin boxes, dark theme). Copy `tools/app-check/quiet.cjs` to a
   path WITHOUT spaces before passing it to `NODE_OPTIONS=--require`.

**Voice notes (2026-11-26):** `OUT=<pdfs> S=<shots> PORT=<port> CHROME=<Chrome for Testing> NOTES=Lecture,Long node voice.js`
— Web page preview players play, the side notes, Save, then the saved page's players play in a fresh Chrome. `Long` needs
an hour-long recording added by hand (`Physics/Hour lecture.m4a` + a note pointing at it) to show the size warning.
Set `OUT` before `S` on the command line: zsh reads `S=$S/x OUT=$S/y` left to right.

**Word document (2026-11-26):** `python3 seed_docx.py <vault>` after seed.py (adds "Word": lists that restart and
start at 3, nested quote, a flow chart, a formula in a heading, a picture in a list, a table, odd characters), launch as
in step 3, then `OUT=<PRINT_TEST_OUT dir> S=<shots> PORT=<port> NOTES=Word,Waves,More,Lecture LOOKS="Plain page,Keep my look" node docx.js`
— one line per file (time, failure, paper choices hidden). Look at them with `qlmanage -t -s 1400 -o <dir> <file>.docx`
(page 1 only). A folder: `FORMAT="Word document" SAVE=1 node folder.js` on seed_folder.py's vault, then count
`w:anchor` / `w:bookmarkStart` / `w:pageBreakBefore` in `word/document.xml` (seen: 8 links, 4 bookmarks, 4 page breaks).

## What was seen (Mac, 2026-11-03)
Frontmatter, block tag, `[[links]]` as words, colour marks, maths + price-as-text, ticks and a nested
bullet, table, toggle (printed open), 2400px picture shrunk and inline, voice note / video / remote
picture as labelled boxes, file link as text, code kept as written. "Keep my look" embeds Inter and
JetBrains Mono (5 faces). The Mac print dialog opens and stays until acted on; Escape → "cancelled".
The web page opens in Chrome with its fonts and no failed loads. The window in light and dark: the
sheet stays white paper in both.

## Not covered
Windows (save dialog, print dialog, fonts via `file://`), Linux, the dev-server font path
(`http://localhost:5173/…`), a note with hundreds of photos, a printer actually printing.
