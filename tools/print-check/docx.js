// Save as → Word document, in a real window (2026-11-26). Run as ui.js is run (README step 3),
// with test_hooks.py applied so Save writes to PRINT_TEST_OUT without the computer's save box:
//   S=<shots> PORT=<port> NOTES=Waves,Word,More,Lecture LOOKS="Plain page,Keep my look" node docx.js
// For each note and look: opens Save as from the sidebar, picks Word document and the look,
// screenshots the window, presses Save… and waits for the .docx to appear. Prints one line per file.
const fs = require('fs')
const { chromium } = require(process.env.HOME + '/.local/webtools/node_modules/playwright')
const S = process.env.S
const OUT = process.env.OUT // PRINT_TEST_OUT, to wait for each file
;(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.PORT || 9333))
  let page
  for (let i = 0; i < 60 && !(page = b.contexts()[0]?.pages()[0]); i++) await new Promise((r) => setTimeout(r, 500))
  await page.waitForSelector('.tree-row', { timeout: 30000 })
  await page.emulateMedia({ colorScheme: process.env.DARK ? 'dark' : 'light' })
  await page.waitForTimeout(1000)
  const phys = page.locator('.tree-title', { hasText: /^Physics$/ }).first()
  if (await phys.count()) await phys.click()
  await page.waitForTimeout(300)
  for (const note of (process.env.NOTES || 'Word').split(',')) {
    for (const look of (process.env.LOOKS || 'Plain page').split(',')) {
      const row = page.locator('.tree-row', { has: page.locator('.tree-title', { hasText: new RegExp('^' + note + '$') }) }).first()
      await row.click()
      await page.waitForTimeout(600)
      await row.click({ button: 'right' })
      await page.waitForTimeout(300)
      await page.getByText('Save as…', { exact: true }).first().click()
      await page.waitForSelector('.saveas')
      await page.locator('.saveas-choice', { hasText: 'Word document' }).first().click()
      await page.locator('.saveas-choice', { hasText: look }).first().click()
      await page.waitForTimeout(1200)
      const tag = note + '-' + look.replace(/\W/g, '')
      await page.screenshot({ path: S + '/docx-window-' + tag + '.png' })
      const paperShown = await page.locator('.saveas-paper-row').count()
      const before = OUT ? new Set(fs.readdirSync(OUT)) : new Set()
      const t0 = Date.now()
      await page.locator('.saveas-foot button.primary').click()
      const clicked = Date.now() - t0
      let made = ''
      for (let i = 0; i < 240 && !made; i++) {
        await page.waitForTimeout(250)
        if (OUT) made = fs.readdirSync(OUT).find((f) => f.endsWith('.docx') && !before.has(f)) || ''
      }
      const ms = Date.now() - t0
      await page.waitForTimeout(400)
      // (textContent on a missing element waits 30 s for it to appear)
      const failed = (await page.locator('.saveas-failed').count()) ? await page.locator('.saveas-failed').textContent() : null
      const open = await page.locator('.saveas').count()
      if (made) fs.renameSync(OUT + '/' + made, OUT + '/' + tag + '.docx')
      console.log(JSON.stringify({ note, look, file: made ? tag + '.docx' : null, clicked, ms, paperShown, failed, windowStillOpen: open > 0 }))
      if (open) await page.keyboard.press('Escape')
      await page.waitForTimeout(500)
    }
  }
  process.exit(0)
})().catch((e) => {
  console.error('ERR', e.message)
  process.exit(1)
})
