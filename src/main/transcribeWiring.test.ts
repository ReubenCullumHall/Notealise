import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

// Bug scan 2026-12-07, item 4: renderer/editor/transcribeUi.ts transcribeNoteMoved was written and
// never called, so a note renamed or moved while it transcribed lost the words. App's remapOpen is
// where every rename and move of an open note is passed on; it must pass it on to Transcribe too.
describe('a rename reaches a running transcription', () => {
  it('App.tsx remapOpen calls transcribeNoteMoved beside voiceNoteMoved', () => {
    const app = readFileSync(path.join(__dirname, '..', 'renderer', 'src', 'App.tsx'), 'utf8')
    const start = app.indexOf('const remapOpen = useCallback(')
    expect(start).toBeGreaterThan(0)
    const body = app.slice(start, app.indexOf('\n  )\n', start))
    expect(body).toContain('voiceNoteMoved(oldPath, newRel)')
    expect(body).toContain('transcribeNoteMoved(oldPath, newRel)')
  })
})
