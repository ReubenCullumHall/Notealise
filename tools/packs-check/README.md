# packs-check — Setting packs in the real app

Hidden windows of a scratch build (out/ + node_modules), their own profile and a throwaway notes folder.

    WORK=<build> python3 check.py <port> <shots dir>                 # the 30 checks: the fold, tick / untick /
                                                                       # switch, Revision in dark, Every space,
                                                                       # Save as a pack + Escape, the new-space line
    WORK=<build> python3 offline_font.py <port> [Maths|"Easy reading"] # a pack ticked while its font can't download,
                                                                       # then reopened online: the font is fetched
                                                                       # and used; opened again, nothing is fetched

    WORK=<build> python3 tick_retry.py <port>                         # ticked on a connection that drops the first
                                                                       # two tries: the font still arrives, and the
                                                                       # card never says it couldn't get it

`offline_font.py` and `tick_retry.py` load `failfonts.cjs` into the test app: with `FAIL_FONTS=1` the font site can't
be reached (as offline), with `FAIL_FONTS_FIRST=<n>` only the first n requests fail, and `FONT_LOG` lists every
request to it — the runs print them, so a dropped connection and the retries show.
Found on Windows 2026-12-18: the pack stayed on in the fallback font after a restart, with no message and no second
try (the build before fails the "reopened online" line). On Windows run `check.py` through
`../windows-check/mac-scripts/run.py`; `offline_font.py` runs as it is on both.

Not covered: the packaged app; a tick while the connection drops part-way through the download.
