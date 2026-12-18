# Safety net — every robot that sets itself up, in one go (Mac)

Made 2026-12-16/18. Run before a release (docs/release-checklist.md, Gate −½) or after a big change:

    python3 tools/safety-net/run.py               # everything, ~25 min, ends in one PASS/FAIL table
    python3 tools/safety-net/run.py --quick       # build + typecheck + unit tests, ~2 min
    python3 tools/safety-net/run.py voice copy    # build + just those robots

Everything lives in `/tmp/notealise-safety-net` (wiped at the start): `summary.txt`, `logs/<robot>.log`,
`robots/<robot>/` (its notes folder, profile and screenshots). Every test window is hidden
(`tools/app-check/quiet.cjs`); nothing touches `~/notes-app-mac`'s profile, the installed app or real notes.

## The files
- `run.py` — the runner. `ROBOTS` = what runs, `NOT_IN_RUN` = what doesn't and why (printed at the end).
- `suites.py` — robot GROUPS that need notes, media or a hook set up first: Go to a note, blocks, formatting, voice.
  Each prints one PASS/FAIL line per script. The formatting group JUDGES the old report-only scripts — only what
  today's rules make certain (nothing shows code at rest or after you move off a typed format; a click / End at a
  line's end then Enter leaves the line whole in the FILE).
- `scratch.py` — starts a robot's app on its own profile and port, waits until the sidebar is usable, always stops it.
- `hook.cjs` — loaded into the test app: answers the Save box (`$SAFETY_DIR/save-target.txt`) and clicks the
  "Go to Note…" menu item when `$JUMP_TRIGGER` appears.

## Traps already paid for
- **A FAIL is read before it is believed or dismissed.** The first full run had five: four stale robots (the Save as
  preview became a real PDF on 2026-11-26; the tab menu gained three items; Python 3.9 has no `write_text(newline=)`)
  and one real bug (a click after a line's end, fixed 2026-12-18).
- **Never let a robot run without its own port.** A test app that can't bind its port starts without one, and the
  robot then drives whatever else holds it. `scratch.py` and `run.py` refuse; voice scripts that share a port wait for
  it (`free_port`). Test apps are stopped by their scratch folder, never by name or port.
- **The voice scripts refuse a build older than `src/`** — editing the app mid-run makes them stop. Not a bug.
- A build's `out/` resolves add-ons from the folder NEXT to it: an `out` made elsewhere needs a `node_modules` link
  beside it, or the app opens no window.
- Timing: measure before widening a wait (a recording's saved pieces arrive ~1/s but sometimes two at once after 2 s —
  `crash_check.py` waits up to 3 s now).
