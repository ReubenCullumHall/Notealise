import { describe, expect, it } from 'vitest'
import { mediaUrl } from '../../../shared/mediaUrl'
import { AWKWARD_NAMES } from '../../../shared/awkwardNames'
import { LARGE_FILE_BYTES, packedBytes, sizeFromMediaUrl, sizeWords, webMime } from './voicePack'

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
