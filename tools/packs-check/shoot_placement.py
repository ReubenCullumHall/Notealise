"""Setting packs — WHERE it could sit in Settings (2026-12-15 mock-up). Re-uses the vault and profile
shoot_packs.py made, opens the real Settings window, and puts a MOCK "Packs" section into it built by
cloning the real Corners cards (so the classes are the app's own), with a thumbnail of each pack cut
from shoot_packs.py's own screenshots. Nothing here is app code.
Usage: WORK=<build dir> python3 shoot_placement.py <port> <shots dir>
"""
import base64, io, json, os, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'app-check'))
import lab
from PIL import Image
from playwright.sync_api import sync_playwright
from packs import PACKS

WORK = Path(os.environ['WORK']); port = int(sys.argv[1]); SHOTS = Path(sys.argv[2])
ud = WORK / 'ud'

def thumb(slug, scheme='light'):
    im = Image.open(SHOTS / f'note-{slug}-{scheme}.png').convert('RGB')
    w, h = im.size
    k = w / 2560
    im = im.crop((int(580 * k), int(420 * k), int(2440 * k), int(1100 * k)))
    im.thumbnail((640, 240))
    b = io.BytesIO(); im.save(b, 'JPEG', quality=82)
    return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()

FONT = {'ibm-plex-sans': 'IBM Plex Sans', 'lora': 'Lora', 'lexend': 'Lexend', 'fraunces': 'Fraunces'}
LOOK = {'graph': 'Graph paper', 'lined': 'Lined', 'worn': 'Worn page', '': 'Plain page'}
def chips(p):
    l = p['look']; out = [LOOK.get(l.get('pageLook', ''), l.get('pageLook'))]
    f = l.get('font') or l.get('dyslexiaFont')
    if f: out.append(FONT.get(f, f))
    if l.get('editorWidth') == 'wide': out.append('Wide page')
    out.append({'sharp': 'Sharp', 'rounded': 'Rounded', 'round': 'Extra round'}[l.get('corners', 'rounded')])
    if l.get('showPath') is False: out.append('No path bar')
    return out
def dots(p):
    seen = []
    for k, v in p['look'].get('formatColors', {}).items():
        c = v['tc'] or v['hl']
        if c and c not in seen: seen.append(c)
    return seen

DATA = [dict(name=p['name'], emoji=p['emoji'], blurb=p['blurb'], chips=chips(p), dots=dots(p),
             img=thumb(p['name'].lower().replace(' ', '-'))) for p in PACKS]

JS = r"""
([mode, packs, onName]) => {
  const dlg = document.querySelector('div[role=dialog][aria-label=Settings]');
  document.querySelectorAll('.mock-packs').forEach(e => e.remove());
  const own = (e) => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
  const leaf = (t) => [...dlg.querySelectorAll('*')].find(e => own(e) === t);
  const sharpLabel = leaf('Sharp'), roundedLabel = leaf('Rounded');
  const sharpCard = sharpLabel.closest('button'), roundedCard = roundedLabel.closest('button');
  const grid = sharpCard.parentElement;
  // the Corners section = the nearest ancestor of the grid that also holds the "Corners" heading
  const cornersHead = leaf('Corners');
  let sec = grid; while (sec && !sec.contains(cornersHead)) sec = sec.parentElement;
  const descText = [...sec.querySelectorAll('*')].find(e => e.childElementCount === 0 && e.textContent.startsWith('The shape of every'));
  const descClass = descText.className, labelClass = sharpLabel.className;
  const subClass = [...sharpCard.querySelectorAll('*')].find(e => e.childElementCount === 0 && e.textContent.startsWith('Square')).className;

  const s = sec.cloneNode(true);
  s.classList.add('mock-packs');
  const h = [...s.querySelectorAll('*')].find(e => own(e) === 'Corners');
  h.textContent = 'Packs';
  [...s.querySelectorAll('*')].filter(e => own(e) === 'spaces differ').forEach(e => { let p = e; while (p.parentElement && !p.parentElement.contains(h) ) p = p.parentElement; p.remove(); });
  [...s.querySelectorAll('*')].find(e => e.childElementCount === 0 && e.textContent.startsWith('The shape of every')).textContent =
    mode === 'look'
      ? 'A ready-made look in one tick — page, fonts and the colours of bold, italic and links. Ticking one here gives it to every space. Your theme and accent colour stay as they are. Untick it to go back to how things were.'
      : 'A ready-made look in one tick — page, fonts and the colours of bold, italic and links. Your theme and accent colour stay as they are. Untick it to go back to how this space was.';
  const g = [...s.querySelectorAll('button')][0].parentElement;
  g.innerHTML = '';
  g.style.display = 'grid'; g.style.gap = '12px'; g.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';
  const tickBox = (on) => `<span style="position:absolute;top:12px;right:12px;width:18px;height:18px;border-radius:var(--r-control);border:1.5px solid ${on ? 'rgb(var(--accent-500))' : 'rgb(var(--ink-300))'};background:${on ? 'rgb(var(--accent-500))' : 'transparent'};display:flex;align-items:center;justify-content:center;color:rgb(var(--paper));font-size:12px;line-height:1">${on ? '✓' : ''}</span>`;
  for (const p of packs) {
    const on = p.name === onName;
    const c = document.createElement('button');
    c.className = (on ? roundedCard.className : sharpCard.className);
    c.style.position = 'relative'; c.style.textAlign = 'left';
    c.innerHTML = tickBox(on) +
      `<img src="${p.img}" style="display:block;width:100%;height:auto;aspect-ratio:1860/680;object-fit:cover;object-position:left top;border-radius:var(--r-control);border:1px solid rgb(var(--ink-300) / 0.35);margin-bottom:10px">` +
      `<div class="${labelClass}">${p.emoji}&nbsp; ${p.name}</div>` +
      `<div class="${subClass}">${p.blurb}</div>` +
      `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:8px;align-items:center">` +
        p.chips.map(x => `<span style="font-size:10.5px;padding:1px 6px;border-radius:var(--r-pill);border:1px solid rgb(var(--ink-300) / 0.5);color:rgb(var(--ink-500))">${x}</span>`).join('') +
        p.dots.map(d => `<span style="width:9px;height:9px;border-radius:50%;background:${d};display:inline-block"></span>`).join('') +
      `</div>`;
    g.appendChild(c);
  }
  const add = document.createElement('button');
  add.className = sharpCard.className;
  add.style.borderStyle = 'dashed'; add.style.textAlign = 'left';
  add.innerHTML = `<div style="aspect-ratio:1860/680;display:flex;align-items:center;justify-content:center;font-size:26px;color:rgb(var(--ink-400));margin-bottom:10px">+</div>` +
    `<div class="${labelClass}">Save as a pack</div><div class="${subClass}">Keep ${mode === 'look' ? 'this look' : 'this space’s look'} as your own pack, next to these five.</div>`;
  g.appendChild(add);
  return s;
}
"""

PLACE = {
  # A: Look → Every space, straight after the "Changes here apply to all" box, above Theme
  'look': r"""(s) => { const dlg = document.querySelector('div[role=dialog][aria-label=Settings]');
      const th = [...dlg.querySelectorAll('*')].find(e => e.childElementCount === 0 && e.textContent.trim() === 'Theme');
      let sec = th; while (sec.parentElement && !sec.parentElement.querySelector(':scope > * button')) sec = sec.parentElement;
      sec.parentElement.insertBefore(s, sec); s.scrollIntoView({block: 'start'}); s.closest('[class*=overflow]')?.scrollBy(0, -24); }""",
  # B: Spaces → one space, between the emoji row and Saved presets
  'spaces': r"""(s) => { const dlg = document.querySelector('div[role=dialog][aria-label=Settings]');
      const sp = [...dlg.querySelectorAll('*')].find(e => e.childElementCount === 0 && e.textContent.trim() === 'Saved presets');
      let box = sp; while (box.parentElement && box.parentElement.children.length < 3) box = box.parentElement;
      box.parentElement.insertBefore(s, box); s.style.marginBottom = '20px'; s.scrollIntoView({block: 'start'}); }""",
  # C: its own tab in Look: Every space | Packs | Your collection
  'tab': r"""(s) => { const dlg = document.querySelector('div[role=dialog][aria-label=Settings]');
      const every = [...dlg.querySelectorAll('button')].find(b => b.textContent.trim() === 'Every space');
      const coll = [...dlg.querySelectorAll('button')].find(b => b.textContent.trim() === 'Your collection');
      const t = coll.cloneNode(true); t.textContent = 'Packs'; t.className = every.className; t.classList.add('mock-packs');
      every.className = coll.className; coll.parentElement.insertBefore(t, coll);
      let strip = every.parentElement; while (strip.parentElement && strip.parentElement.children.length < 3) strip = strip.parentElement;
      const page = strip.parentElement;
      [...page.children].forEach(c => { if (c !== strip) { c.dataset.mockHidden = '1'; c.style.display = 'none'; } });
      page.appendChild(s); page.closest('[class*=overflow]')?.scrollTo(0, 0); }""",
}

proc, _ = lab.launch(ud, port, WORK / 'app2.log')
try:
    with sync_playwright() as p:
        b, page = lab.connect(p, port)
        page.wait_for_selector('button[aria-label="Settings"]'); time.sleep(2.5)
        page.emulate_media(color_scheme='light', reduced_motion='reduce'); time.sleep(0.6)
        page.locator('button[aria-pressed][data-tip="No pack"]').first.click(); time.sleep(0.8)
        dlg = 'div[role="dialog"][aria-label="Settings"]'
        def open_tab(name):
            if page.locator(dlg).count() == 0:
                page.locator('button[aria-label="Settings"]').first.click(); time.sleep(1.1)
            page.locator(dlg).get_by_text(name, exact=True).first.click(); time.sleep(0.9)
        for mode, tab in (('look', 'Look'), ('spaces', 'Spaces'), ('tab', 'Look')):
            open_tab('General'); open_tab(tab)
            if mode == 'spaces':
                page.locator(dlg).get_by_text('No pack', exact=True).first.click(); time.sleep(0.7)
            on = 'Maths'
            h = page.evaluate_handle(JS, [mode, DATA, on])
            page.evaluate(PLACE[mode], h); time.sleep(0.8)
            page.screenshot(path=str(SHOTS / f'place-{mode}.png'))
            print('shot place', mode, flush=True)
            page.keyboard.press('Escape'); time.sleep(1.6)
        # the same Packs section in dark, for the colour dots / thumbnails
        page.emulate_media(color_scheme='dark'); time.sleep(0.6)
        open_tab('Look')
        h = page.evaluate_handle(JS, ['look', [dict(d, img=d['img']) for d in DATA], 'Maths'])
        page.evaluate(PLACE['look'], h); time.sleep(0.8)
        page.screenshot(path=str(SHOTS / 'place-look-dark.png'))
        print('shot place look dark', flush=True)
finally:
    lab.stop(proc)
