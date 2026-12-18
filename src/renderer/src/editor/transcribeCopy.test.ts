import { describe, expect, it, vi } from 'vitest'
import { EditorState, type TransactionSpec } from '@codemirror/state'

// Bug scan 2026-12-07, item 28: with the same recording twice in one note, Transcribe on the
// SECOND copy put its words under the first.

let finish: (r: unknown) => void = () => {}
vi.mock('./transcribeRun', () => ({
  transcribeRecording: () => ({ done: new Promise((r) => (finish = r)), cancel: () => {} })
}))
const NOTE = 'Trips/Lisbon.md'
let view: { dom: { isConnected: boolean }; state: EditorState; dispatch: (t: TransactionSpec) => void }
vi.mock('./viewRegistry', () => ({
  notePathOf: () => NOTE,
  viewsShowing: () => [view],
  onNoteShown: () => {}
}))
vi.mock('./linkEnv', () => ({ linkHandlersFacet: {}, notifyUser: () => {} }))
// The two copies, found the simple way: every line that is the recording's own markdown.
vi.mock('./audioPass', () => ({
  voiceNotesIn: (state: EditorState) => {
    const out: { from: number; to: number; src: string }[] = []
    for (let n = 1; n <= state.doc.lines; n++) {
      const l = state.doc.line(n)
      if (l.text === '![Memo](memo.m4a)') out.push({ from: l.from, to: l.to, src: 'memo.m4a' })
    }
    return out
  }
}))

import { copyAt, startTranscribe } from './transcribeUi'

describe('the words go under the copy that was pressed', () => {
  it('the second copy gets them, the first is left alone', async () => {
    const doc = '# Lisbon\n\n![Memo](memo.m4a)\n\nDay one.\n\n![Memo](memo.m4a)\n\nDay two.'
    view = {
      dom: { isConnected: true },
      state: EditorState.create({ doc }),
      dispatch: (t) => (view.state = view.state.update(t).state)
    }
    const second = doc.lastIndexOf('![Memo]')
    expect(copyAt(view.state, 'memo.m4a', second)).toBe(1)
    startTranscribe(view as never, 'memo.m4a', 'Trips/memo.m4a', 'Memo', copyAt(view.state, 'memo.m4a', second))
    finish({ ok: true, paragraphs: ['Take a jumper.'] })
    await new Promise((r) => setTimeout(r, 0))
    const text = view.state.doc.toString()
    const words = text.indexOf('Take a jumper.')
    expect(words).toBeGreaterThan(text.lastIndexOf('![Memo]'))
    expect(text.indexOf('Take a jumper.')).toBe(text.lastIndexOf('Take a jumper.'))
  })
})
