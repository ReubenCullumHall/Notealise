// The awkward cases for the paper choices (2026-11-26), against the scratch app on PORT:
//   1. rapid clicks — six tick changes with no pause; the preview must end on the LAST
//      choice, drawn (not blank, no "couldn't be made"), with the right caption
//   2. Print… shows the Paper block; Keep my look + both ticks, screenshot
//   3. Web page save carries no margin boxes (test hook writes last-html.html)
//   4. dark theme screenshot of the window
//   S=<out dir> PDFS=<PRINT_TEST_OUT dir> PORT=9417 node paper_more.js
const { chromium } = require(process.env.HOME + '/.local/webtools/node_modules/playwright')
const fs = require('fs')
const S = process.env.S
;(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.PORT || '9333'))
  const page = b.contexts()[0].pages()[0]
  const out = []
  const open = async (item = 'Save as…', name = 'Waves') => {
    const row = page.locator('.tree-row', { has: page.locator('.tree-title', { hasText: name }) }).first()
    await row.click({ button: 'right' })
    await page.waitForTimeout(300)
    await page.getByText(item, { exact: true }).first().click()
    await page.waitForSelector('.saveas', { timeout: 10000 })
    out.push(`  opened ${item} ${name}: format=${await page.locator('[aria-label=Format] [aria-checked=true] .saveas-choice-title').textContent().catch(() => '-')}`)
    if (item === 'Save as…') await page.locator('.saveas-choice', { hasText: 'PDF' }).click()
    await page.waitForSelector('.saveas-caption', { timeout: 20000 })
    await page.waitForTimeout(800)
  }
  const settle = async () => {
    await page.waitForTimeout(500)
    await page.waitForFunction(() => !document.querySelector('.saveas-pdf iframe.next'), null, { timeout: 15000 })
    await page.waitForTimeout(600)
  }
  const state = () =>
    page.evaluate(() => ({
      caption: document.querySelector('.saveas-caption')?.textContent ?? null,
      frames: document.querySelectorAll('.saveas-pdf iframe').length,
      failed: !!Array.from(document.querySelectorAll('.saveas-wait')).find((e) => /couldn/.test(e.textContent)),
      ticks: Array.from(document.querySelectorAll('.saveas-ticks [role=checkbox]')).map((e) => e.getAttribute('aria-checked'))
    }))
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: null })
  await page.waitForTimeout(600)
  if (await page.locator('.saveas').count()) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }

  // 1. rapid clicks
  await open('Save as…', 'Ünïcödé')
  const nums = page.getByRole('checkbox', { name: 'Page numbers' })
  const head = page.getByRole('checkbox', { name: 'Title and date at the top' })
  for (let i = 0; i < 3; i++) {
    await nums.click()
    await head.click()
  }
  await page.locator('.saveas-seg button', { hasText: 'US Letter' }).click()
  await settle()
  out.push('1 rapid: ' + JSON.stringify(await state()))
  await page.screenshot({ path: `${S}/more-1-rapid.png` })
  await page.locator('.saveas-seg button', { hasText: 'A4' }).click()
  await settle()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)

  // 2. Print, Keep my look, both ticks
  await open('Print…')
  await page.locator('.saveas-choice', { hasText: 'Keep my look' }).click()
  if ((await nums.getAttribute('aria-checked')) !== 'true') await nums.click()
  if ((await head.getAttribute('aria-checked')) !== 'true') await head.click()
  await settle()
  out.push('2 print: ' + JSON.stringify(await state()) + ' paperBlock=' + (await page.locator('.saveas-seg').count()))
  await page.screenshot({ path: `${S}/more-2-print-look.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)

  // 3. Web page save: no margin boxes in the file
  await open()
  out.push('3 reopened with remembered? ' + JSON.stringify(await state()))
  await page.locator('.saveas-choice', { hasText: 'Web page' }).click()
  await page.waitForTimeout(600)
  await page.locator('.saveas-foot button.primary').click()
  await page.waitForTimeout(3000)
  const html = fs.readdirSync(process.env.PDFS).filter((f) => f.startsWith('html-')).sort().pop()
  const text = html ? fs.readFileSync(`${process.env.PDFS}/${html}`, 'utf8') : ''
  out.push(`3 web file ${html}: margin boxes=${/@(bottom|top)-/.test(text)} page size=${/size:(A4|Letter)/.exec(text)?.[1]}`)

  // 4. dark
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: null })
  await page.waitForTimeout(800)
  await open()
  await page.locator('.saveas-choice', { hasText: 'PDF' }).click()
  await settle()
  await page.screenshot({ path: `${S}/more-4-dark.png` })
  await page.keyboard.press('Escape')
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: null })
  console.log(out.join('\n'))
  process.exit(0)
})().catch((e) => {
  console.error('ERR', e.message)
  process.exit(1)
})
