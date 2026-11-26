// Paper choices in Save as / Print (2026-11-26): A4 / US Letter, Page numbers, Title and
// date at the top — PDF and Print only. Opens the window on NOTE, screenshots after each
// step, saves a PDF (test hook: PRINT_TEST_OUT) and prints what the window says.
// Run against the scratch app from README step 3, on PORT:
//   S=<out dir> PORT=9417 NOTE="<note name>" node paper.js
const { chromium } = require(process.env.HOME + '/.local/webtools/node_modules/playwright')
const S = process.env.S
const shot = async (page, name) => page.screenshot({ path: `${S}/paper-${name}.png` })
;(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:' + (process.env.PORT || '9333'))
  const page = b.contexts()[0].pages()[0]
  await page.emulateMedia({ colorScheme: process.env.DARK ? 'dark' : 'light', reducedMotion: null })
  await page.waitForTimeout(800)
  const phys = page.locator('.tree-title', { hasText: /^Physics$/ }).first()
  if (await phys.count()) await phys.click()
  await page.waitForTimeout(300)
  const name = process.env.NOTE || 'Waves'
  const row = page.locator('.tree-row', { has: page.locator('.tree-title', { hasText: name }) }).first()
  await row.click()
  await page.waitForTimeout(700)
  await row.click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.getByText(process.env.ITEM || 'Save as…', { exact: true }).first().click()

  const caption = () => page.locator('.saveas-caption').textContent().catch(() => null)
  const settle = async () => {
    // the preview PDF is remade ~120 ms after a change, then swapped in once drawn
    await page.waitForTimeout(400)
    await page.waitForFunction(() => !document.querySelector('.saveas-pdf iframe.next'), null, { timeout: 15000 })
    await page.waitForTimeout(500)
  }
  await page.waitForSelector('.saveas-caption', { timeout: 20000 })
  await settle()
  const report = []
  const note = async (label) => {
    const paper = await page.locator('.saveas-seg').count()
    const ticks = await page.locator('.saveas-ticks [role=checkbox]').evaluateAll((els) => els.map((e) => `${e.textContent}=${e.getAttribute('aria-checked')}`))
    const sel = await page.locator('.saveas-seg [aria-checked=true]').textContent().catch(() => '-')
    report.push(`${label}: caption="${await caption()}" paperBlock=${paper} size=${sel} ${ticks.join(' ')}`)
    await shot(page, label)
  }
  await note('1-open')
  for (const [label, click] of [
    ['2-numbers', () => page.getByRole('checkbox', { name: 'Page numbers' }).click()],
    ['3-header', () => page.getByRole('checkbox', { name: 'Title and date at the top' }).click()],
    ['4-letter', () => page.locator('.saveas-seg button', { hasText: 'US Letter' }).click()]
  ]) {
    await click()
    await settle()
    await note(label)
  }
  if (process.env.ITEM !== 'Print…') {
    await page.locator('.saveas-choice', { hasText: 'Web page' }).click()
    await page.waitForTimeout(900)
    await note('5-web')
    await page.locator('.saveas-choice', { hasText: 'PDF' }).click()
    await settle()
    await note('6-back-to-pdf')
  }
  if (process.env.SAVE) {
    await page.locator('.saveas-foot button.primary').click()
    await page.waitForTimeout(4000)
    report.push('saved; window open after = ' + (await page.locator('.saveas').count()))
  }
  console.log(report.join('\n'))
  process.exit(0)
})().catch((e) => {
  console.error('ERR', e.message)
  process.exit(1)
})
