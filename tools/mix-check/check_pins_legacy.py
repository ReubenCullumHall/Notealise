"""Pins that were NEVER dragged — every pin made before pin dragging existed has no `pinOrder` saved.
Mix on shows them by their old order; Mix off, one drag; Mix back on must bring that old order back exactly.
Found on Windows 2026-12-18: the drag stamped the Mix-off order (folders first) into the mixed memory.

    WORK=$W python3 check_pins_legacy.py $W new        (Windows: through ../windows-check/mac-scripts/run.py)
"""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ['PINS'] = '1'  # check_mix's own run is skipped; its run/drag/mix helpers are reused
import check_mix as cm

PIN = "(() => { const pins = new Set(['Trips/n1.md','Trips/A','Trips/n2.md']); return Array.from(document.querySelectorAll('aside .tree-row')).map(r => r.dataset.rowPath).filter(p => pins.has(p)).map(p => p.slice(6).replace(/\\.md$/, '')) })()"
cm.seed()
ws = json.loads((cm.V / '.mdnotes/workspace.json').read_text())
for p in ('Trips/n1.md', 'Trips/A', 'Trips/n2.md'):
    ws['entries'][p] = {**ws['entries'].get(p, {}), 'pinned': True}   # no pinOrder: never dragged
(cm.V / '.mdnotes/workspace.json').write_text(json.dumps(ws))
seen = {}
cm.mix(True)
cm.run(lambda pg: seen.__setitem__('start', pg.evaluate(PIN)))
cm.mix(False)


def off(pg):
    seen['off'] = pg.evaluate(PIN)
    row = lambda n: pg.locator(f'aside .tree-row[data-row-path="Trips/{n}"]').first
    cm.drag(pg, row('n2.md'), row('n1.md'), 0.2)
    seen['dragged'] = pg.evaluate(PIN)


cm.run(off)
cm.mix(True)
cm.run(lambda pg: seen.__setitem__('on', pg.evaluate(PIN)))
cm.mix(False)
cm.run(lambda pg: seen.__setitem__('off2', pg.evaluate(PIN)))
for k in ('start', 'off', 'dragged', 'on', 'off2'):
    print(f'{k:8}', seen.get(k))
ok_on = seen.get('on') == seen.get('start')
ok_off = seen.get('off2') == seen.get('dragged') and seen.get('dragged') != seen.get('off')
print(('PASS' if ok_on else 'FAIL') + '  Mix back on: the never-dragged pins are back in their old mixed order', f"[{seen.get('start')} -> {seen.get('on')}]")
print(('PASS' if ok_off else 'FAIL') + '  Mix off again: the drag made with Mix off is still there', f"[{seen.get('dragged')} -> {seen.get('off2')}]")
sys.exit(0 if ok_on and ok_off else 1)
