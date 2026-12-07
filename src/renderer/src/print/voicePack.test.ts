import { describe, expect, it } from 'vitest'
import { mediaUrl } from '../../../shared/mediaUrl'
import { AWKWARD_NAMES } from '../../../shared/awkwardNames'
import { LARGE_FILE_BYTES, packedBytes, sizeFromMediaUrl, sizeWords, webMime, recordingsThatFit, PACK_MAX_BYTES } from './voicePack'
import { PRINT_MAX_BYTES } from '../../../shared/printNote'

describe('webMime', () => {
  it('plays what browsers play, and nothing else', () => {
    expect(webMime('Physics/Voice note 2026-11-20 09.15.m4a')).toBe('audio/mp4')
    expect(webMime('a.MP3')).toBe('audio/mpeg')
    expect(webMime('a.opus')).toBe('audio/ogg')
    // a player that can't play is worse than the label alone
    expect(webMime('a.caf')).toBeNull()
    expect(webMime('a.amr')).toBeNull()
    expect(webMime('a.mp4')).toBeNull() // a video is not packed
    expect(webMime('no-extension')).toBeNull()
  })
})

describe('sizeFromMediaUrl', () => {
  it('reads the size the real address carries (main/mediaProtocol.ts mediaAddress: `<mtime>-<size>`)', () => {
    expect(sizeFromMediaUrl(mediaUrl('abc', 'Physics/Voice note.m4a', '1795692300709-4937769'))).toBe(4937769)
  })
  it('survives every awkward name in the path', () => {
    for (const name of AWKWARD_NAMES) expect(sizeFromMediaUrl(mediaUrl('abc', `${name}/${name}.m4a`, '17-1234'))).toBe(1234)
  })
  it('says it does not know rather than guessing', () => {
    expect(sizeFromMediaUrl('notealise-media://abc/?p=x&v=1')).toBeNull()
    expect(sizeFromMediaUrl('notealise-media://abc/?p=x')).toBeNull()
  })
})

describe('sizes', () => {
  it('packing adds a third', () => {
    expect(packedBytes(3)).toBe(4)
    expect(packedBytes(30 * 1024 * 1024)).toBe(40 * 1024 * 1024)
  })
  it('an hour of the app\'s own recording (64 kbps) is past the warning; ten minutes is not', () => {
    const minute = (64000 / 8) * 60
    expect(packedBytes(60 * minute)).toBeGreaterThan(LARGE_FILE_BYTES)
    expect(packedBytes(10 * minute)).toBeLessThan(LARGE_FILE_BYTES)
  })
  it('says the size in plain words', () => {
    expect(sizeWords(48.4 * 1024 * 1024)).toBe('about 48 MB')
    expect(sizeWords(300 * 1024)).toBe('under 1 MB')
  })
})

// Bug scan 2026-12-07, item 13: a note with a 15-minute WAV was offered as "may be too big to
// email" and then refused on Save — nothing saved. A recording past the limit stays a label.
describe('recordingsThatFit', () => {
  const MB = 1024 * 1024
  it('a WAV that would pass the one-file limit stays a label; the rest still go in', () => {
    const wav = packedBytes(150 * MB)
    expect(recordingsThatFit([packedBytes(10 * MB), wav, packedBytes(5 * MB)], 1000)).toEqual([true, false, true])
  })
  it('the limit leaves room under what main refuses (page and styles together)', () => {
    expect(PACK_MAX_BYTES).toBeLessThan(PRINT_MAX_BYTES)
    expect(recordingsThatFit([PACK_MAX_BYTES - 1000], 1000)).toEqual([true])
    expect(recordingsThatFit([PACK_MAX_BYTES - 999], 1000)).toEqual([false])
  })
  it('four hour-long recordings of the app’s own (64 kbps) still all fit', () => {
    const hour = packedBytes((64_000 / 8) * 3600)
    expect(recordingsThatFit([hour, hour, hour, hour], 50_000)).toEqual([true, true, true, true])
  })
})
