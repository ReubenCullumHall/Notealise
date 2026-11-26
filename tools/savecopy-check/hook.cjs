// Loaded into the SCRATCH app's main process (NODE_OPTIONS=--require) by check.py. Never part
// of the real app. Two things: the window stays off-screen and never takes focus (same as
// tools/app-check/quiet.cjs), and the native boxes this feature opens are answered by files:
//   $SAVECOPY_DIR/next-target.txt — the path the "Save" box answers with; empty = Cancel
//   $SAVECOPY_DIR/revealed.txt    — "Show in Finder" writes the path here instead of opening Finder
const fs = require('fs')
const path = require('path')
const Module = require('module')
const orig = Module.prototype.require
const dir = process.env.SAVECOPY_DIR
let done = false
Module.prototype.require = function (id) {
  const m = orig.apply(this, arguments)
  if (!done && id === 'electron' && m && m.app) { done = true; patch(m) }
  return m
}
function patch({ app, dialog, shell }) {
  app.on('browser-window-created', (_e, win) => {
    win.show = () => win.showInactive()
    win.focus = () => {}
    win.setPosition(-4000, 40)
    win.setSize(1280, 900)
  })
  app.focus = () => {}
  if (process.platform === 'darwin' && app.dock) app.dock.hide()
  dialog.showSaveDialog = async (_w, opts) => {
    fs.writeFileSync(path.join(dir, 'asked.json'), JSON.stringify(opts ?? _w))
    const t = fs.readFileSync(path.join(dir, 'next-target.txt'), 'utf8').trim()
    return t ? { canceled: false, filePath: t } : { canceled: true, filePath: undefined }
  }
  shell.showItemInFolder = (p) => fs.writeFileSync(path.join(dir, 'revealed.txt'), p)
}
