"""Run a Mac check script on Windows:   python -X utf8 run.py <script.py> [its arguments]
Build the scratch app first (../README.md, Setup). Files are written with LF, Meta+ keys become Control+."""
import os, pathlib, runpy, sys

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
os.environ.pop('ELECTRON_RUN_AS_NODE', None)
_write, _read = pathlib.Path.write_text, pathlib.Path.read_text
pathlib.Path.write_text = lambda self, data, encoding='utf-8', errors=None, newline='\n': _write(self, data, encoding=encoding, errors=errors, newline=newline)
pathlib.Path.read_text = lambda self, encoding='utf-8', errors=None: _read(self, encoding=encoding, errors=errors or 'replace')
import lab  # noqa: E402,F401  — the stand-in, before the script asks for it
from playwright.sync_api import _generated as g  # noqa: E402

_press, _down, _up = g.Keyboard.press, g.Keyboard.down, g.Keyboard.up
g.Keyboard.press = lambda self, key, **k: _press(self, key.replace('Meta', 'Control'), **k)
g.Keyboard.down = lambda self, key: _down(self, 'Control' if key == 'Meta' else key)
g.Keyboard.up = lambda self, key: _up(self, 'Control' if key == 'Meta' else key)
script = sys.argv[1]
sys.argv = sys.argv[1:]
sys.path.insert(1, os.path.dirname(os.path.abspath(script)))
runpy.run_path(script, run_name='__main__')
