// Loaded into the SCRATCH app's main process (NODE_OPTIONS=--require) by check.py. Never part of
// the real app. Two jobs:
//  1. the window stays off-screen and never takes focus (as tools/app-check/quiet.cjs), so a check
//     never gets in the way of whoever is using the computer;
//  2. the app's MENU can be driven without real key presses: write a label path such as
//     "Go>Back" into $FRIENDLY_DIR/click.txt and the hook clicks that real menu item (its own
//     click handler, so the same route a key press takes from the menu on), and the whole menu —
//     labels and the keys they carry — is written to $FRIENDLY_DIR/menu.json once it exists.
const fs = require('fs')
const path = require('path')
const Module = require('module')
const orig = Module.prototype.require
const dir = process.env.FRIENDLY_DIR
let done = false
Module.prototype.require = function (id) {
  const m = orig.apply(this, arguments)
  if (!done && id === 'electron' && m && m.app) {
    done = true
    patch(m)
  }
  return m
}
function patch({ app, Menu }) {
  app.on('browser-window-created', (_e, win) => {
    win.show = () => win.showInactive()
    win.focus = () => {}
    win.setPosition(-4000, 40)
    win.setSize(1280, 860)
  })
  app.focus = () => {}
  const walk = (items) =>
    items.map((i) => ({ label: i.label, accelerator: i.accelerator || null, ...(i.submenu ? { submenu: walk(i.submenu.items) } : {}) }))
  const find = (items, parts) => {
    const it = items.find((i) => i.label === parts[0])
    if (!it) return null
    return parts.length === 1 ? it : it.submenu ? find(it.submenu.items, parts.slice(1)) : null
  }
  app.whenReady().then(() => {
    const dump = setInterval(() => {
      const menu = Menu.getApplicationMenu()
      if (!menu) return
      fs.writeFileSync(path.join(dir, 'menu.json'), JSON.stringify(walk(menu.items), null, 1))
      clearInterval(dump)
    }, 300)
    setInterval(() => {
      const f = path.join(dir, 'click.txt')
      let want = ''
      try {
        want = fs.readFileSync(f, 'utf8').trim()
      } catch {
        return
      }
      if (!want) return
      fs.writeFileSync(f, '')
      const menu = Menu.getApplicationMenu()
      const it = menu && find(menu.items, want.split('>'))
      fs.writeFileSync(path.join(dir, 'clicked.txt'), it ? want : 'NOT FOUND: ' + want)
      if (it) it.click()
    }, 100)
  })
}
