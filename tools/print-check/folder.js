// Whole-folder Save as check (2026-11-26). Run after seed_folder.py, against a scratch build
// started with PRINT_TEST_OUT (README). Env: S=<screenshot dir>, PORT (default 9333),
// FORMAT="PDF" | "Web page", ITEM="Save as…" | "Print…", FOLDER (default Physics), EMPTY=<a folder with no notes>.
// Right-clicks the folder row, opens the window, screenshots it, picks the format, presses Save….
const { chromium } = require(process.env.HOME + '/.local/webtools/node_modules/playwright')
const S = process.env.S
;(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.PORT || 9333))
  const page = b.contexts()[0].pages()[0]
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: null })
  await page.waitForTimeout(800)
  const name = process.env.EMPTY || process.env.FOLDER || 'Physics'
  const row = page.locator('.tree-row', { has: page.locator('.tree-title', { hasText: new RegExp('^' + name + '$') }) }).first()
  await row.click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.screenshot({ path: S + '/folder-menu.png' })
  await page.getByText(process.env.ITEM || 'Save as…', { exact: true }).first().click()
  await page.waitForTimeout(1800)
  if (process.env.EMPTY) {
    // No window should open; the app says why instead.
    console.log('window open:', await page.locator('.saveas').count())
    console.log('body has message:', await page.evaluate(() => document.body.innerText.includes('There are no notes in this folder')))
    await page.screenshot({ path: S + '/folder-empty.png' })
    process.exit(0)
  }
  console.log('subtitle:', await page.locator('.saveas-head .text-ink-500').innerText())
  console.log('aside:', (await page.locator('.saveas-aside').allInnerTexts()).join(' | '))
  if (process.env.FORMAT) {
    await page.locator('.saveas-choice', { hasText: process.env.FORMAT }).first().click()
    await page.waitForTimeout(900)
    console.log('aside now:', (await page.locator('.saveas-aside').allInnerTexts()).join(' | '))
  }
  await page.screenshot({ path: S + '/folder-' + (process.env.FORMAT || 'first').replace(/\W/g, '') + '.png' })
  if (process.env.SAVE) {
    await page.locator('.saveas-foot button.primary').click()
    await page.waitForTimeout(4000)
    await page.screenshot({ path: S + '/folder-after.png' })
    console.log('window still open:', await page.locator('.saveas').count())
  }
  process.exit(0)
})().catch((e) => {
  console.error('ERR', e.message)
  process.exit(1)
})
