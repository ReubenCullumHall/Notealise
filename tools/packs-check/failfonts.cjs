// TEST ONLY, loaded into a scratch app's main process (NODE_OPTIONS=--require) by offline_font.py:
// while FAIL_FONTS=1, the font site can't be reached — as offline, or a dropped connection.
// FAIL_FONTS_FIRST=<n>: only the first n requests fail — a connection that drops now and then.
// FONT_LOG=<file>: every request to the font site, and how it went, one line each.
// Never part of the app.
const fs = require('fs')
const real = globalThis.fetch
let asked = 0
const note = (line) => {
  if (process.env.FONT_LOG) fs.appendFileSync(process.env.FONT_LOG, `${new Date().toISOString()} ${line}\n`)
}
globalThis.fetch = function (input, init) {
  const url = typeof input === 'string' ? input : (input && input.url) || ''
  if (!url.includes('cdn.jsdelivr.net')) return real.apply(this, arguments)
  asked++
  if (process.env.FAIL_FONTS === '1' || asked <= Number(process.env.FAIL_FONTS_FIRST || 0)) {
    note(`refused (offline) ${url.split('/').pop()}`)
    return Promise.reject(new TypeError('fetch failed'))
  }
  return real.apply(this, arguments).then(
    (r) => (note(`answered ${r.status} ${url.split('/').pop()}`), r),
    (e) => (note(`failed (${e && e.name}) ${url.split('/').pop()}`), Promise.reject(e))
  )
}
