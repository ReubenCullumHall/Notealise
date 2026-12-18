// Loaded into a SCRATCH app's main process by tools/safety-net (NODE_OPTIONS=--require), after
// tools/app-check/quiet.cjs. Never part of the real app. Answers what a robot cannot reach over CDP:
//   $JUMP_TRIGGER (a file path)  — when that file appears, click the real "Go to Note…" menu item, then delete it
//                                  (tools/jump-check/jump_check.py writes it; CDP keys skip menu shortcuts)
//   $SAFETY_DIR/save-target.txt  — the path the computer's Save box answers with; empty or missing = Cancel.
//                                  What the box was asked is written to $SAFETY_DIR/save-asked.json
//   Show in Finder               — writes the path to $SAFETY_DIR/revealed.txt instead of opening Finder
const fs = require('fs')
const path = require('path')
const Module = require('module')
const orig = Module.prototype.require
let done = false
Module.prototype.require = function (id) {
  const m = orig.apply(this, arguments)
  if (!done && id === 'electron' && m && m.app) {
    done = true
    patch(m)
  }
  return m
}
function findItem(items, label) {
  for (const i of items) {
    if (i.label === label) return i
    const sub = i.submenu && findItem(i.submenu.items, label)
    if (sub) return sub
  }
  return null
}
function patch({ app, dialog, shell, Menu }) {
  const dir = process.env.SAFETY_DIR
  if (dir) {
    dialog.showSaveDialog = async (a, b) => {
      fs.writeFileSync(path.join(dir, 'save-asked.json'), JSON.stringify(b ?? a))
      let t = ''
      try {
        t = fs.readFileSync(path.join(dir, 'save-target.txt'), 'utf8').trim()
      } catch {}
      return t ? { canceled: false, filePath: t } : { canceled: true, filePath: undefined }
    }
    shell.showItemInFolder = (p) => fs.writeFileSync(path.join(dir, 'revealed.txt'), p)
  }
  const trigger = process.env.JUMP_TRIGGER
  if (trigger) {
    app.whenReady().then(() =>
      setInterval(() => {
        if (!fs.existsSync(trigger)) return
        fs.rmSync(trigger, { force: true })
        const menu = Menu.getApplicationMenu()
        const it = menu && findItem(menu.items, 'Go to Note…')
        if (it) it.click()
      }, 100)
    )
  }
}
