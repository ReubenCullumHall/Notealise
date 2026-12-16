"""The five proposed packs, as space-look fields (shared/settings.ts `Space`). Proposal only —
nothing in the app reads this. Colours are the app's own palette (shared/palette.ts)."""

C = dict(coral='#e07b5c', amber='#d7a542', lime='#7bb654', sage='#4ab56e', teal='#45b0ad',
         sky='#4ba0dd', slate='#7386a5', indigo='#8e7edd', violet='#b283d8', rose='#d7708f')


def fmt(**kinds):
    out = {}
    for k, v in kinds.items():
        tc, hl = (v if isinstance(v, tuple) else (v, ''))
        out[k] = {'tc': tc, 'hl': hl}
    return out


PACKS = [
    # Decided 2026-12-15 (Reuben, multiple choice): packs change the page look, fonts, note colours
    # and sidebar spacing ONLY — never corners, page width, the path bar or links strip, the page
    # look's strength, theme or accent.
    dict(name='Maths', emoji='📐', blurb='Graph paper, clear numbers, blue headings and bold',
         look=dict(pageLook='graph', density='compact', font='ibm-plex-sans',
                   formatColors=fmt(h1=C['sky'], h2=C['sky'], h3=C['sky'], bold=C['sky'], italic=C['slate'],
                                    noteLink=C['teal'], webLink=C['teal']))),
    dict(name='Writing', emoji='✒️', blurb='Lined page, a book font, soft italics',
         look=dict(pageLook='lined', font='lora',
                   formatColors=fmt(italic=C['slate']))),
    dict(name='Revision', emoji='🗂️', blurb='Highlighter bold, a colour per heading, bright links',
         look=dict(pageLook='lined',
                   formatColors=fmt(h1=C['coral'], h2=C['amber'], h3=C['teal'], bold=('', C['amber']),
                                    italic=C['violet'], noteLink=C['violet'], webLink=C['sky']))),
    dict(name='Easy reading', emoji='👓', blurb='Lexend font, roomy sidebar, plain page, one link colour',
         look=dict(pageLook='', density='large', dyslexiaFont='lexend',
                   formatColors=fmt(noteLink=C['indigo'], webLink=C['indigo']))),
    dict(name='Journal', emoji='📓', blurb='Worn page, Fraunces throughout, no colour',
         look=dict(pageLook='worn', font='fraunces')),
]

# Revision in DARK: the bold highlight goes a deeper amber so white words stay readable (decided
# 2026-12-15). The real build needs a per-theme highlight; the mock-up shows it as its own space.
REVISION_DARK_BOLD = '#8c6a24'

SAMPLE = """# Rates of reaction

A quick note to show how each pack reads. **Bold words stand out**, *italic ones lean quietly*,
and a link to [[Photosynthesis]] sits next to [a web link](https://example.com).

## What changes the rate

- Temperature — particles move **faster** and collide *more often*
- Concentration — more particles in the same space
- Surface area — powder reacts faster than a lump

### The formula

$$
\\text{rate} = \\frac{\\Delta \\text{amount}}{\\Delta t}
$$

## Exam tip

Always say *why*: more **successful collisions per second**, not just "more collisions".
"""
