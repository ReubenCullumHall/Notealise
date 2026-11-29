"""Answer a real Windows Save / Open box by its own controls — no keys, so nothing can land in Reuben's windows.
   d = find(app_pid); set_text(namebox(d), path); click(d, 1)     # 1 = Save/Open, 2 = Cancel
Print is NOT one of these: Windows 11's print window belongs to another process (class ApplicationFrameWindow,
title "... - Print"); find it among the new top-level windows and post WM_CLOSE (0x10) to cancel."""
import ctypes, time, subprocess, os, json
from ctypes import wintypes as wt
u=ctypes.windll.user32
def kids(h):
    out=[]; P=ctypes.WINFUNCTYPE(ctypes.c_bool,wt.HWND,wt.LPARAM)
    def cb(x,l): out.append(x); return True
    u.EnumChildWindows(h,P(cb),0); return out
def cls(h): b=ctypes.create_unicode_buffer(128); u.GetClassNameW(h,b,128); return b.value
def txt(h): b=ctypes.create_unicode_buffer(512); u.GetWindowTextW(h,b,512); return b.value
def pids(root):
    # root + children
    import subprocess
    o=subprocess.run(['powershell','-NoProfile','-Command',f"$k=@({root}); for($i=0;$i -lt 4;$i++){{$k=@($k+(Get-CimInstance Win32_Process|?{{$k -contains $_.ParentProcessId}}|% ProcessId)|sort -Unique)}}; $k -join ','"],capture_output=True,text=True).stdout.strip()
    return {int(x) for x in o.split(',') if x}
def find(root,cl='#32770',timeout=15,title=None):
    ps=pids(root); t=time.time()
    while time.time()-t<timeout:
        res=[]; P=ctypes.WINFUNCTYPE(ctypes.c_bool,wt.HWND,wt.LPARAM)
        def cb(h,l):
            p=wt.DWORD(); u.GetWindowThreadProcessId(h,ctypes.byref(p))
            if p.value in ps and u.IsWindowVisible(h) and (cls(h)==cl) and (title is None or title in txt(h)): res.append(h)
            return True
        u.EnumWindows(P(cb),0)
        if res: return res[0]
        time.sleep(.2)
    return None
def namebox(h):
    for k in kids(h):
        if cls(k)=='Edit' and u.IsWindowVisible(k) and cls(u.GetParent(k))=='ComboBox': return k
def get_text(h):
    n=u.SendMessageW(h,0x0E,0,0); b=ctypes.create_unicode_buffer(n+2); u.SendMessageW(h,0x0D,n+1,b); return b.value
def set_text(h,s): u.SendMessageW(h,0x0C,0,s)
def click(dialog,id_):
    for k in kids(dialog):
        if cls(k)=='Button' and u.GetDlgCtrlID(k)==id_: u.PostMessageW(k,0xF5,0,0); return True
    # standard
    u.PostMessageW(dialog,0x111,id_,0); return False
