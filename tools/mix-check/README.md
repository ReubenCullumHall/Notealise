# mix-check — "Mix notes and folders freely" and the other computer's order (2026-12-18)

Real windows of a scratch build, off-screen. Build once with `../archive-check/build.sh`, then:

    W=/some/scratch/dir
    WORK=$W bash ../archive-check/build.sh
    WORK=$W python3 check_mix.py $W new          # one folder: Mix off → New note → drag → Mix on → Mix off
    WORK=$W PINS=1 python3 check_pins.py $W new  # the same round trip in Pinned
    WORK=$W python3 check_22.py $W new           # two copies of the app on ONE folder: a New note in one
                                                  # shows at the top in the other, untouched
    WORK=$W python3 check_pins_legacy.py $W new  # pins NEVER dragged (no pinOrder — every pin from before pin
                                                  # dragging): Mix off, one drag, Mix on → the old mixed order back
                                                  # (found on Windows 2026-12-18; the build before failed it)

On Windows run each through `../windows-check/mac-scripts/run.py` with the Electron path and `quiet.cjs` swapped
for the PC's (the 2026-12-18 pass did it with a small wrapper; memory `windows-pass-harness-traps-2026-12-18`).

What a pass looks like (Reuben's ruling, 2026-12-18): Mix off shows pinned, then folders, then notes and can be
rearranged; Mix back on brings the mixed order back exactly; a note made with Mix off is the top note, and sits
just under the folders once Mix is on. The build before 2026-12-18 lost the mixed order and showed the other
computer's new note at the bottom. Mix is switched by editing settings.json between launches, not by the switch
in Settings. Not covered: two real computers syncing over OneDrive, Windows.
