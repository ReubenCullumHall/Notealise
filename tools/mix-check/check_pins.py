import os, sys, time, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_mix as cm  # reuses run/drag/mix; its own top-level run is skipped by PINS=1
import os
from pathlib import Path
PIN = "(() => { const pins = new Set(['Trips/n1.md','Trips/A','Trips/n2.md']); return Array.from(document.querySelectorAll('aside .tree-row')).map(r => r.dataset.rowPath).filter(p => pins.has(p)).map(p => p.slice(6).replace(/\\.md$/, '')) })()"
cm.seed()
ws = json.loads((cm.V / '.mdnotes/workspace.json').read_text())
for p, o in (('Trips/n1.md', 0), ('Trips/A', 1), ('Trips/n2.md', 2)):
    ws['entries'][p] = {**ws['entries'].get(p, {}), 'pinned': True, 'pinOrder': o}
(cm.V / '.mdnotes/workspace.json').write_text(json.dumps(ws))
def off(pg):
    print('Pinned, Mix off:        ', pg.evaluate(PIN))
    row = lambda n: pg.locator(f'aside .tree-row[data-row-path="Trips/{n}"]').first
    cm.drag(pg, row('n2.md'), row('n1.md'), 0.2)
    print('…after dragging n2 up:  ', pg.evaluate(PIN))
cm.run(off)
cm.mix(True)
cm.run(lambda pg: print('Pinned, Mix ON:         ', pg.evaluate(PIN)))
cm.mix(False)
cm.run(lambda pg: print('Pinned, Mix OFF again:  ', pg.evaluate(PIN)))
