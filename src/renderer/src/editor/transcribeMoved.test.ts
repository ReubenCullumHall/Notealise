import { describe, expect, it, vi } from 'vitest'

// Bug scan 2026-12-07, item 4: a note renamed or moved while it transcribed lost the words —
// transcribeNoteMoved existed but nothing called it, so the job and its words stayed under the
// old name ("the words go in when you open its note", with the note open). That App calls it
// is checked in main/transcribeWiring.test.ts (a renderer test can't read files).

let finish: (r: unknown) => void = () => {}
vi.mock('./transcribeRun', () => ({
  transcribeRecording: () => ({ done: new Promise((r) => (finish = r)), cancel: () => {} })
}))
vi.mock('./viewRegistry', () => ({
  notePathOf: () => 'Lectures/Week 1.md',
  viewsShowing: () => [],
  onNoteShown: () => {}
}))
const told: string[] = []
vi.mock('./linkEnv', () => ({ linkHandlersFacet: {}, notifyUser: (_s: unknown, m: string) => told.push(m) }))
vi.mock('./audioPass', () => ({ voiceNotesIn: () => [] }))

import { jobFor, startTranscribe, transcribeNoteMoved } from './transcribeUi'

describe('a transcription follows its note', () => {
  it('a rename mid-run moves the running job to the new name', () => {
    const view = { dom: { isConnected: true }, state: {} } as never
    startTranscribe(view, 'memo.m4a', 'Lectures/memo.m4a', 'Memo')
    expect(jobFor('Lectures/Week 1.md', 'memo.m4a')).toBeDefined()
    transcribeNoteMoved('Lectures', 'Physics')
    expect(jobFor('Lectures/Week 1.md', 'memo.m4a')).toBeUndefined()
    expect(jobFor('Physics/Week 1.md', 'memo.m4a')?.notePath).toBe('Physics/Week 1.md')
    finish({ ok: false, reason: 'cancelled' })
  })
})
