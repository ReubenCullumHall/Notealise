#!/usr/bin/env python3
"""Seed a practice vault for the whole-folder check: python3 seed_folder.py <vault-dir> <user-data-dir>

A space "School" holding a folder "Physics" with:
  Waves.md (pinned, order 0)  — links [[Light]], [[Physics/Optics/Lenses|the lenses]] (a path is read inside the space, as the app
                                 reads it), [[Rome]] (outside),
                                 [[#Speed]] (itself), a markdown link to Atoms.md, a picture
  Atoms.md (order 1)          — links [[Waves#Speed]], [[Missing note]]
  Café's notes.md (order 2)   — an awkward name; starts with its own title heading
  Notes.pdf                   — not a note: left out, and named in the window's line
  Optics/Light.md, Optics/Lenses.md — a folder inside; read where it sits
and School/History/Rome.md outside Physics. Then the app's config, so it opens straight in.
Expected order: the sidebar's. A new space mixes folders in with notes, and a folder with no
hand-set place sorts after those that have one: Waves, Atoms, Café's notes, Lenses, Light.
"""
import json, os, struct, sys, zlib

vault, ud = sys.argv[1], sys.argv[2]


def png(w, h, rgb):
    raw = b''.join(b'\x00' + b''.join(bytes(rgb(x, y)) for x in range(w)) for y in range(h))

    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xFFFFFFFF)

    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')


P = vault + '/School/Physics'
for d in (P + '/Optics', vault + '/School/History', vault + '/.mdnotes', ud):
    os.makedirs(d, exist_ok=True)
open(P + '/wave.png', 'wb').write(png(600, 200, lambda x, y: (x * 255 // 600, 120, 200)))
open(P + '/Notes.pdf', 'wb').write(b'%PDF-1.4\n%%EOF\n')


def w(path, text):
    open(path, 'w', encoding='utf-8').write(text)


w(P + '/Waves.md', '''A wave carries energy. Read [[Light]] next, then [[Physics/Optics/Lenses|the lenses]].
Rome is in another folder: [[Rome]]. Jump down to [[#Speed]]. See also [atoms](Atoms.md).

![a wave](wave.png)

## Speed

Speed = frequency × wavelength.
''')
w(P + '/Atoms.md', 'Atoms vibrate — see [[Waves#Speed]]. And [[Missing note]] does not exist.\n')
w(P + "/Café's notes.md", "# Café's notes\n\nA note with an awkward name. Back to [[Waves]].\n")
w(P + '/Optics/Light.md', 'Light is a wave: [[Waves]].\n')
w(P + '/Optics/Lenses.md', 'Lenses bend [[Light]].\n')
w(vault + '/School/History/Rome.md', 'Rome links to [[Waves]].\n')

w(vault + '/.mdnotes/workspace.json', json.dumps({
    'entries': {
        'School/Physics/Waves.md': {'order': 0, 'pinned': True},
        'School/Physics/Atoms.md': {'order': 1},
        "School/Physics/Café's notes.md": {'order': 2},
    },
    'trash': [], 'recovery': []
}))
w(ud + '/config.json', json.dumps({'vaultPath': vault, 'hasOnboarded': True}))
print('seeded', vault)
