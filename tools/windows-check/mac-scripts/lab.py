"""Windows stand-in for tools/app-check/lab.py, so the Mac check scripts run unchanged on the PC.
Never imported directly: run.py loads it first, and a script's own `import lab` then gets this one.
Same names as the Mac one; what differs is the Electron path, how an app is closed and how memory is read.
  LAB_EXTRA   more Electron flags, e.g. --force-device-scale-factor=1.25
  LAB_SHOW=1  watch the window (it is off-screen and see-through otherwise)"""
import importlib.util, os, pathlib, shutil, subprocess, tempfile

REPO = pathlib.Path(__file__).resolve().parents[3]
os.environ.setdefault('WORK', str(pathlib.Path(tempfile.gettempdir()) / 'notealise-check' / 'build'))

_spec = importlib.util.spec_from_file_location('lab_mac', REPO / 'tools/app-check/lab.py')
_m = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_m)

ELECTRON = REPO / 'node_modules/electron/dist/electron.exe'
_m.ELECTRON = ELECTRON
WORK = _m.WORK
WORK.mkdir(parents=True, exist_ok=True)
# NODE_OPTIONS eats backslashes and a path with spaces, so the hook is copied to the space-free WORK folder
# and named with forward slashes.
shutil.copy(REPO / 'tools/app-check/quiet.cjs', WORK / 'quiet.cjs')
_m.HERE = pathlib.PurePosixPath(WORK.as_posix())


def stop(proc):
    subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], capture_output=True)


def rss_mb(proc):
    out = subprocess.run(['powershell', '-NoProfile', '-Command',
        f"$k=@({proc.pid}); do {{$n=$k.Count; $k=@($k + (Get-CimInstance Win32_Process | ? {{ $k -contains $_.ParentProcessId }} | % ProcessId) | sort -Unique)}} while ($k.Count -ne $n); "
        "(Get-CimInstance Win32_Process | ? { $k -contains $_.ProcessId } | Measure-Object WorkingSetSize -Sum).Sum"],
        capture_output=True, text=True).stdout.strip()
    return float(out or 0) / 1024 / 1024


_m.stop, _m.rss_mb = stop, rss_mb
_Popen = subprocess.Popen


class _WithExtra(_Popen):
    def __init__(self, args, *a, **k):
        if isinstance(args, list) and args and str(args[0]) == str(ELECTRON):
            args = args + os.environ.get('LAB_EXTRA', '').split()
        super().__init__(args, *a, **k)


subprocess.Popen = _WithExtra
seed_vault, profile, launch, wait_page_target, connect, open_note, note_text = (
    _m.seed_vault, _m.profile, _m.launch, _m.wait_page_target, _m.connect, _m.open_note, _m.note_text)
