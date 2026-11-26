// Voice notes in a saved web page (2026-11-26). Run against a scratch build started as in README.md
// (test_hooks.py applied, PRINT_TEST_OUT set), with seed.py's notes plus, for the size warning, a long
// recording note: `NOTES=Lecture,Long`.
//   PORT=<debug port> S=<shots dir> OUT=<PRINT_TEST_OUT dir> NOTES=Lecture,Long node voice.js
// For each note: open Save as → Web page, screenshot, PLAY the preview's first player (it must move),
// read the window's side notes, Save…, then open the saved file in a fresh Chromium and play every
// player in it (CHROME=<Chrome for Testing binary>). Prints one line per finding.
const pw = require(process.env.HOME + '/.local/webtools/node_modules/playwright')
const fs = require('fs')
const S = process.env.S
const OUT = process.env.OUT
;(async () => {
  const b = await pw.chromium.connectOverCDP('http://127.0.0.1:' + (process.env.PORT || 9333))
  let page
  for (let i = 0; i < 60 && !(page = b.contexts()[0]?.pages()[0]); i++) await new Promise((r) => setTimeout(r, 500))
  await page.waitForSelector('.tree-row', { timeout: 30000 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: null })
  const phys = page.locator('.tree-title', { hasText: /^Physics$/ }).first()
  if (await phys.count()) await phys.click()
  await page.waitForTimeout(400)
  for (const name of (process.env.NOTES || 'Lecture').split(',')) {
    // a Save as window left open by an earlier run would sit over the sidebar
    while (await page.locator('.saveas').count()) {
      await page.keyboard.press('Escape')
      await page.waitForTimeout(400)
    }
    const row = page.locator('.tree-row', { has: page.locator('.tree-title', { hasText: new RegExp('^' + name + '$') }) }).first()
    await row.click()
    await page.waitForTimeout(600)
    await row.click({ button: 'right' })
    await page.waitForTimeout(300)
    await page.getByText('Save as…', { exact: true }).first().click()
    await page.waitForTimeout(1200)
    await page.locator('.saveas-choice', { hasText: 'Web page' }).first().click()
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${S}/voice-${name}-web.png` })
    // The preview frame runs no script (sandbox without allow-scripts), so Playwright can't work
    // inside it; it shares the app's origin, so the app's page reaches into it instead.
    const probe = async () =>
      page.evaluate(async () => {
        const doc = document.querySelector('.saveas-well iframe')?.contentDocument
        const players = doc ? Array.from(doc.querySelectorAll('audio')) : []
        if (!players.length) return { players: 0, moved: 'no player' }
        const a = players[0]
        a.muted = true
        try {
          const r = await Promise.race([a.play().then(() => 'ok'), new Promise((res) => setTimeout(() => res('play() never answered'), 5000))])
          if (r !== 'ok') return { players: players.length, moved: `${r}, readyState=${a.readyState}, error=${a.error && a.error.code}` }
        } catch (e) {
          return { players: players.length, moved: 'play refused: ' + e.message }
        }
        await new Promise((r) => setTimeout(r, 1200))
        a.pause()
        return {
          players: players.length,
          moved: a.currentTime > 0.3 ? `plays (${a.currentTime.toFixed(1)} s of ${a.duration.toFixed(0)} s)` : `did not move (${a.currentTime})`
        }
      })
    let got = { players: 0, moved: 'not read' }
    for (let tries = 0; tries < 4; tries++) {
      try {
        got = await probe()
        break
      } catch (e) {
        got.moved = 'preview redrawn mid-check: ' + e.message.split('\n')[0]
        await page.waitForTimeout(800)
      }
    }
    const players = got.players
    const moved = got.moved
    const asides = await page.locator('.saveas-aside').allTextContents()
    console.log(`${name}: preview players=${players}, first: ${moved}`)
    console.log(`${name}: side notes: ${JSON.stringify(asides)}`)
    const before = new Set(fs.readdirSync(OUT))
    await page.locator('.saveas-foot button.primary').click()
    let file = null
    for (let i = 0; i < 120 && !file; i++) {
      await page.waitForTimeout(500)
      file = fs.readdirSync(OUT).find((f) => f.startsWith('html-') && !before.has(f)) ?? null
    }
    await page.waitForTimeout(1500) // let the write finish
    if (!file) {
      console.log(`${name}: NOT SAVED`)
      continue
    }
    const html = fs.readFileSync(`${OUT}/${file}`, 'utf8')
    console.log(
      `${name}: saved ${(html.length / 1048576).toFixed(1)} MB, data players=${(html.match(/<audio[^>]*src="data:audio/g) || []).length}, ` +
        `address left=${html.includes('notealise-media:')}, vault path left=${/data-voice|data-pack/.test(html)}, media-src=${html.includes('media-src data:')}`
    )
    fs.renameSync(`${OUT}/${file}`, `${OUT}/${name}.html`)
  }
  await b.close()
  // The saved pages, in a browser of their own.
  const chrome = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
  for (const name of (process.env.NOTES || 'Lecture').split(',')) {
    if (!fs.existsSync(`${OUT}/${name}.html`)) continue
    const p = await chrome.newPage()
    const blocked = []
    p.on('console', (m) => /Content.Security|Refused/i.test(m.text()) && blocked.push(m.text()))
    await p.goto(`file://${OUT}/${name}.html`)
    const res = await p.evaluate(async () =>
      Promise.all(
        Array.from(document.querySelectorAll('audio')).map(async (a) => {
          a.muted = true
          await new Promise((r) => (a.readyState >= 1 ? r() : ((a.onloadedmetadata = r), (a.onerror = r), setTimeout(r, 15000))))
          try {
            a.currentTime = Math.max(0, a.duration - 3)
            await a.play()
            await new Promise((r) => setTimeout(r, 1000))
          } catch (e) {
            return 'refused ' + e.message
          }
          return `${a.duration.toFixed(0)} s long, playing at ${a.currentTime.toFixed(1)}`
        })
      )
    )
    await p.setViewportSize({ width: 900, height: 700 })
    await p.screenshot({ path: `${S}/voice-${name}-saved.png` })
    console.log(`${name}: in Chrome: ${JSON.stringify(res)}${blocked.length ? ' BLOCKED: ' + blocked.join(' | ') : ''}`)
  }
  await chrome.close()
  process.exit(0)
})().catch((e) => {
  console.error('ERR', e.message)
  process.exit(1)
})
