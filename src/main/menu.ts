import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import { CH } from '../shared/channels'
import { checkNow } from './updater'

function sendMenuCommand(cmd: string): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  win?.webContents.send(CH.menuCommand, cmd)
}

// Application menu. On macOS this is the top menu bar (with the standard app
// menu as the first item); on Windows it renders as the window's menu bar. All
// accelerators use CommandOrControl so one definition is correct on both.
// The Edit menu uses the built-in role so undo/redo/cut/copy/paste work in the
// editor with the right per-platform shortcuts.
export function installMenu(): void {
  const isMac = process.platform === 'darwin'
  const checkForUpdates: MenuItemConstructorOptions = {
    label: 'Check for Updates…',
    click: () => void checkNow()
  }
  // Cmd/Ctrl+W closes a TAB, not the window — the arrangement every tabbed
  // editor uses, and the renderer owns it (App.tsx's tab keyboard). On macOS
  // both File → Close and the stock Window menu bind Cmd+W by default, and a
  // menu accelerator is consumed before the renderer ever sees the key, so the
  // window would shut instead. Hence Shift+Cmd+W here, and a hand-built Window
  // menu below rather than `role: 'windowMenu'`.
  const closeWindow: MenuItemConstructorOptions = {
    role: 'close',
    label: 'Close Window',
    accelerator: 'Shift+CommandOrControl+W'
  }
  const template: MenuItemConstructorOptions[] = [
    // macOS convention puts "Check for Updates" in the app menu, right under
    // "About"; on Windows there is no app menu, so it goes in File.
    ...(isMac
      ? [
          {
            label: 'Notealise',
            submenu: [
              { role: 'about' },
              checkForUpdates,
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          } as MenuItemConstructorOptions
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Note', accelerator: 'CommandOrControl+N', click: () => sendMenuCommand('new-note') },
        {
          label: 'New Folder',
          accelerator: 'CommandOrControl+Shift+N',
          click: () => sendMenuCommand('new-folder')
        },
        { type: 'separator' },
        // Type part of a note's name, arrows, Enter (App.tsx `JumpToNote`). In the
        // menu so the key is findable, and so a second press closes it again.
        {
          label: 'Go to Note…',
          accelerator: 'CommandOrControl+P',
          click: () => sendMenuCommand('quick-open')
        },
        // The browser's "reopen closed tab" key (App.tsx `reopenClosed`,
        // tabs/closedTabs.ts): the last tab you closed comes back where it was.
        {
          label: 'Reopen Closed Note',
          accelerator: 'CommandOrControl+Shift+T',
          click: () => sendMenuCommand('reopen-closed')
        },
        { type: 'separator' },
        // The note you're in (App.tsx `archiveOpenNote`); the same as its tab's
        // right-click "Move to archive".
        {
          label: 'Move to Archive',
          accelerator: 'CommandOrControl+Shift+A',
          click: () => sendMenuCommand('archive-note')
        },
        { type: 'separator' },
        { label: 'Import notes…', click: () => sendMenuCommand('import-notes') },
        { type: 'separator' },
        // The note you're in (App.tsx `openSaveAs`, the Save as window), same as
        // the right-click on its tab or its sidebar row. No accelerators: Cmd/Ctrl+P
        // is Go to Note.
        { label: 'Save as…', click: () => sendMenuCommand('save-as') },
        { label: 'Print…', click: () => sendMenuCommand('print-note') },
        { type: 'separator' },
        ...(isMac ? [] : [checkForUpdates, { type: 'separator' } as MenuItemConstructorOptions]),
        isMac ? closeWindow : { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      // Electron's stock `viewMenu` role bundles Reload, Force Reload and Toggle
      // Developer Tools. A shipped build shouldn't hand those to someone who
      // just downloaded a notes app: they read as a developer build, and Reload
      // can throw away an edit that hasn't hit the 400ms autosave yet. Dropping
      // the items also drops their F12 / Ctrl+Shift+I accelerators.
      //
      // This is polish, not a security control — an Electron app can always be
      // inspected by someone determined. `npm run dev` keeps the full set.
      submenu: [
        ...(app.isPackaged
          ? []
          : ([
              { role: 'reload' },
              { role: 'forceReload' },
              { role: 'toggleDevTools' },
              { type: 'separator' }
            ] as MenuItemConstructorOptions[])),
        // The two layout shortcuts live in the menu rather than in App.tsx's
        // keydown listener, and that is the whole point of putting them here:
        // a keystroke nothing on screen ever mentions is a keystroke nobody
        // finds. A menu accelerator is consumed by main BEFORE the renderer
        // sees the key (the same mechanism that made Cmd+W need moving above),
        // so these two are menu-owned outright — do not also bind them in the
        // renderer or the split would run twice.
        //
        // Cmd/Ctrl+S is the sidebar, not Save. Every note is written 400ms
        // after you stop typing, so there is no save command to collide with,
        // and the reflex press that would otherwise do nothing at all now
        // does something useful.
        {
          label: 'Toggle Sidebar',
          accelerator: 'CommandOrControl+S',
          click: () => sendMenuCommand('toggle-sidebar')
        },
        {
          label: 'Split the Screen',
          accelerator: 'CommandOrControl+\\',
          click: () => sendMenuCommand('split-pane')
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    // Getting around inside what's open (App.tsx `goBack`, tabs/navHistory.ts;
    // HeadingJump.tsx). Back and Forward take the keys each computer's own apps
    // use for it: Alt+←/→ on Windows (the browsers', File Explorer's) and
    // Ctrl+Cmd+←/→ on a Mac (Xcode's) — Cmd+[ and Cmd+] would have been Safari's,
    // but the note's editor already uses those to indent. Off a Mac the PAGE gets a
    // key before the menu, and the note's editor uses Alt+←/→ itself, so App.tsx's
    // tab keyboard answers Alt+←/→ first (and stops the menu answering it twice);
    // these items are still what makes the keys findable, and the Mac's route.
    {
      label: 'Go',
      submenu: [
        {
          label: 'Back',
          accelerator: isMac ? 'Ctrl+Command+Left' : 'Alt+Left',
          click: () => sendMenuCommand('go-back')
        },
        {
          label: 'Forward',
          accelerator: isMac ? 'Ctrl+Command+Right' : 'Alt+Right',
          click: () => sendMenuCommand('go-forward')
        },
        { type: 'separator' },
        {
          label: 'Go to Heading…',
          accelerator: 'CommandOrControl+Shift+O',
          click: () => sendMenuCommand('go-heading')
        }
      ]
    },
    isMac
      ? {
          label: 'Window',
          submenu: [
            { role: 'minimize' },
            { role: 'zoom' },
            { type: 'separator' },
            closeWindow,
            { type: 'separator' },
            { role: 'front' }
          ]
        }
      : // Windows' stock window menu ALSO binds Ctrl+W (its Close item), and on
        // Windows closing the window quits the app. Whenever the tab keyboard
        // lets Ctrl+W through — the key held down (repeats are ignored), or no
        // tab open — a real Ctrl+W shut the whole app (found 2026-09-28 with
        // real OS keys; CDP keys skip the menu, which is why no earlier check
        // saw it). So the same hand-built menu as the Mac's, with Close on
        // Shift+Ctrl+W.
        { label: 'Window', submenu: [{ role: 'minimize' }, closeWindow] },
    // Every key the app answers, in one searchable list (App.tsx, Shortcuts.tsx,
    // shortcutList.ts). Cmd/Ctrl+Shift+/ is "Cmd/Ctrl+?" on most keyboards.
    {
      label: 'Help',
      submenu: [
        {
          label: 'Keyboard Shortcuts',
          accelerator: 'CommandOrControl+Shift+/',
          click: () => sendMenuCommand('shortcuts')
        }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
