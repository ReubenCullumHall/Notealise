import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promises as fs, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// One notes folder open on two computers (OneDrive, Dropbox, iCloud): settings.json and
// workspace.json are read and written by both copies of the app. Until 2026-12-10 each save put
// this computer's WHOLE picture over the file, so a change the other computer had just made was
// quietly undone — a space's look by any settings change here, a Bin row by a pin made in the
// moment before it arrived. Against a real temporary vault: the bug lived in the write.

const userData = path.join(os.tmpdir(), `notealise-shared-test-${process.pid}`)
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

const { renameWithRetry, setVaultRoot } = await import('./vault')
const { getSettingsForWindow, setSettings } = await import('./settings')
const { getWorkspace, resetWorkspaceForVaultSwitch, trashEntries, updateEntries } = await import('./workspace')
const { reconcileSpaces, withSpacePatch, withSpaceRenamed } = await import('../shared/settings')

let root = ''
const mdnotes = (name: string): string => path.join(root, '.mdnotes', name)
const readJson = async (name: string): Promise<Record<string, any>> => JSON.parse(await fs.readFile(mdnotes(name), 'utf8'))
/** The other computer's copy of the app: read the file, change it, write it back whole — in one moment.
 *  An older version's own read-then-write is a gap this computer can't close: a change saved here inside
 *  it is written over by what it read (as between any two versions before 1.8.0). Done async, a busy
 *  machine landed a save here in that gap and the test failed at random (Windows, 2026-12-11). A copy
 *  landing in the middle of a save HERE is what the app guards — sharedFilesMidSave.test.ts. */
const otherComputer = async (name: string, change: (f: Record<string, any>) => void): Promise<void> => {
  const f = JSON.parse(readFileSync(mdnotes(name), 'utf8'))
  change(f)
  writeFileSync(mdnotes(name), JSON.stringify(f, null, 2))
}
const space = (f: Record<string, any>, folder: string): Record<string, any> =>
  f.spaces.find((s: { folder: string }) => s.folder === folder)
/** Wait until `check` passes (a write is ~150 ms after a change, longer on a busy machine), up to 5 s. */
const until = async (check: () => Promise<void>): Promise<void> => {
  const end = Date.now() + 5000
  for (;;) {
    try {
      return await check()
    } catch (e) {
      if (Date.now() > end) throw e
      await new Promise((r) => setTimeout(r, 50))
    }
  }
}

beforeEach(async () => {
  await fs.mkdir(userData, { recursive: true })
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'mdnotes-shared-'))
  for (const d of ['Maths', 'Physics', '.mdnotes']) await fs.mkdir(path.join(root, d), { recursive: true })
  await fs.writeFile(
    mdnotes('settings.json'),
    JSON.stringify({
      spaces: [
        { folder: 'Maths', theme: 'dark' },
        { folder: 'Physics', theme: 'dark' }
      ],
      activeSpaceFolder: 'Maths'
    })
  )
  await resetWorkspaceForVaultSwitch()
  setVaultRoot(root)
})
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('settings.json shared with another computer', () => {
  it('a look changed on the other computer survives a change here to another space', async () => {
    const mine = await getSettingsForWindow()
    await otherComputer('settings.json', (f) => (space(f, 'Maths').theme = 'slate'))
    await setSettings(withSpacePatch(mine, 'Physics', { theme: 'light' }))
    const after = await readJson('settings.json')
    expect(space(after, 'Maths').theme).toBe('slate')
    expect(space(after, 'Physics').theme).toBe('light')
  })

  it('the answer hands the other computer’s change back to the window', async () => {
    const mine = await getSettingsForWindow()
    await otherComputer('settings.json', (f) => (space(f, 'Maths').theme = 'slate'))
    const next = await setSettings({ dateFormat: 'ymd' })
    expect(next.spaces.find((s) => s.folder === 'Maths')?.theme).toBe('slate')
    expect(mine.dateFormat).not.toBe('ymd') // the test means something: the window's copy was older
  })

  it('the open-tabs save does not count as the window catching up', async () => {
    const mine = await getSettingsForWindow()
    await otherComputer('settings.json', (f) => (space(f, 'Maths').theme = 'slate'))
    // App.tsx sends `session` alone and drops the answer, so its copy still has the old Maths.
    await setSettings({ session: { tabs: ['Maths/A.md'], panes: ['Maths/A.md'], focus: 0 } })
    await setSettings(withSpacePatch(mine, 'Physics', { theme: 'light' }))
    expect(space(await readJson('settings.json'), 'Maths').theme).toBe('slate')
  })

  it('when both computers changed the same thing, the change made here wins', async () => {
    const mine = await getSettingsForWindow()
    await otherComputer('settings.json', (f) => (space(f, 'Maths').theme = 'slate'))
    await setSettings(withSpacePatch(mine, 'Maths', { theme: 'light' }))
    expect(space(await readJson('settings.json'), 'Maths').theme).toBe('light')
  })

  it('a space added on the other computer is kept', async () => {
    const mine = await getSettingsForWindow()
    await fs.mkdir(path.join(root, 'History'))
    await otherComputer('settings.json', (f) => f.spaces.push({ folder: 'History', theme: 'black' }))
    await setSettings(withSpacePatch(mine, 'Physics', { theme: 'light' }))
    const after = await readJson('settings.json')
    expect(after.spaces.map((s: { folder: string }) => s.folder)).toEqual(['Maths', 'Physics', 'History'])
    expect(space(after, 'History').theme).toBe('black')
  })

  it('a space renamed here keeps its look and the other computer’s change to another space', async () => {
    const mine = await getSettingsForWindow()
    await otherComputer('settings.json', (f) => (space(f, 'Physics').theme = 'slate'))
    await fs.rename(path.join(root, 'Maths'), path.join(root, 'Mathematics'))
    await setSettings(withSpaceRenamed(mine, 'Maths', 'Mathematics'))
    const after = await readJson('settings.json')
    expect(after.spaces.map((s: { folder: string }) => s.folder)).toEqual(['Mathematics', 'Physics'])
    expect(after.activeSpaceFolder).toBe('Mathematics')
    expect(space(after, 'Physics').theme).toBe('slate')
  })

  it('a file found damaged at a save is replaced by the window’s copy, not the defaults', async () => {
    await otherComputer('settings.json', (f) => (space(f, 'Maths').theme = 'slate'))
    await getSettingsForWindow()
    await fs.writeFile(mdnotes('settings.json'), '{"spaces": [{"folder": "Ma')
    await setSettings({ dateFormat: 'ymd' })
    const after = await readJson('settings.json')
    expect(space(after, 'Maths').theme).toBe('slate')
    expect(after.dateFormat).toBe('ymd')
    // and the damaged one was kept beside it, as before
    expect((await fs.readdir(path.join(root, '.mdnotes'))).some((n) => n.startsWith('settings.damaged-'))).toBe(true)
  })

  it('a copy caught half-way through arriving is read again, not taken for damaged', async () => {
    await otherComputer('settings.json', (f) => (space(f, 'Maths').theme = 'slate'))
    const whole = await fs.readFile(mdnotes('settings.json'), 'utf8')
    await fs.writeFile(mdnotes('settings.json'), whole.slice(0, 30))
    setTimeout(() => void fs.writeFile(mdnotes('settings.json'), whole), 150)
    const s = await getSettingsForWindow()
    expect(s.spaces.find((x) => x.folder === 'Maths')?.theme).toBe('slate')
    expect((await fs.readdir(path.join(root, '.mdnotes'))).some((n) => n.startsWith('settings.damaged-'))).toBe(false)
  })
})

describe('workspace.json (the Bin list, pins, order) shared with another computer', () => {
  const binRow = (id: string, name: string): Record<string, unknown> => ({
    id,
    from: `Maths/${name}`,
    name,
    type: 'file',
    deletedAt: 1765300000000
  })
  const start = async (ws: Record<string, unknown> = {}): Promise<void> => {
    await fs.writeFile(mdnotes('workspace.json'), JSON.stringify({ entries: {}, trash: [], recovery: [], ...ws }))
    await getWorkspace()
  }
  const ids = (f: Record<string, any>): string[] => f.trash.map((t: { id: string }) => t.id)

  it('a Bin row that arrives while a pin here is waiting to be written is kept', async () => {
    await start()
    await updateEntries(['Maths/A.md'], { pinned: true }) // written ~150 ms later
    await otherComputer('workspace.json', (f) => f.trash.push(binRow('a1b2c3d4', 'Old.md')))
    await until(async () => {
      const after = await readJson('workspace.json')
      expect(ids(after)).toEqual(['a1b2c3d4'])
      expect(after.entries['Maths/A.md'].pinned).toBe(true)
    })
    // ...and the app's own picture has it too, so the next change doesn't drop it again
    await updateEntries(['Maths/B.md'], { pinned: true })
    await until(async () => expect((await readJson('workspace.json')).entries['Maths/B.md']?.pinned).toBe(true))
    expect(ids(await readJson('workspace.json'))).toEqual(['a1b2c3d4'])
    expect((await getWorkspace()).trash).toHaveLength(1)
  })

  it('binned here and binned on the other computer in the same moment: both rows kept', async () => {
    // Seen in a real window (tools/shared-check/break.py): the bin's opening flush rewrote an unchanged
    // file over the other computer's copy that had landed 8 ms earlier.
    await fs.writeFile(path.join(root, 'Maths', 'A.md'), 'a')
    await start()
    const binning = trashEntries(['Maths/A.md'])
    await new Promise((r) => setTimeout(r, 1))
    await otherComputer('workspace.json', (f) => f.trash.push(binRow('eeee5555', 'Old.md')))
    await binning
    await until(async () => expect((await readJson('workspace.json')).trash.map((t: { from: string }) => t.from).sort()).toEqual(['Maths/A.md', 'Maths/Old.md']))
  })

  it('a pin taken off on the other computer stays off when this one pins something else', async () => {
    await start({ entries: { 'Maths/A.md': { pinned: true } } })
    await updateEntries(['Maths/B.md'], { pinned: true })
    await otherComputer('workspace.json', (f) => delete f.entries['Maths/A.md'])
    await until(async () => {
      const after = await readJson('workspace.json')
      expect(after.entries['Maths/A.md']).toBeUndefined()
      expect(after.entries['Maths/B.md'].pinned).toBe(true)
    })
  })

  it('a row Put back on the other computer stays gone; one binned there at the same time stays', async () => {
    await start({ trash: [binRow('aaaa1111', 'One.md'), binRow('bbbb2222', 'Two.md')] })
    await updateEntries(['Maths/A.md'], { pinned: true })
    await otherComputer('workspace.json', (f) => {
      f.trash = f.trash.filter((t: { id: string }) => t.id !== 'aaaa1111')
      f.trash.push(binRow('cccc3333', 'Three.md'))
    })
    await until(async () => {
      const after = await readJson('workspace.json')
      expect(ids(after).sort()).toEqual(['bbbb2222', 'cccc3333'])
      expect(after.entries['Maths/A.md'].pinned).toBe(true)
    })
  })

  it('a copy caught half-way through arriving is waited for, not written over unread', async () => {
    await start()
    const whole = JSON.stringify({ entries: {}, trash: [binRow('a1b2c3d4', 'Old.md')], recovery: [] }, null, 2)
    await fs.writeFile(mdnotes('workspace.json'), whole.slice(0, 25)) // OneDrive part-way through
    await updateEntries(['Maths/A.md'], { pinned: true })
    await new Promise((r) => setTimeout(r, 300))
    await fs.writeFile(mdnotes('workspace.json'), whole) // ...and done
    await until(async () => {
      const after = await readJson('workspace.json')
      expect(ids(after)).toEqual(['a1b2c3d4'])
      expect(after.entries['Maths/A.md']?.pinned).toBe(true)
    })
  })

  it('many quick changes here while the other computer keeps writing lose nothing from either', async () => {
    await start()
    for (let i = 0; i < 12; i++) {
      await updateEntries([`Maths/N${i}.md`], { pinned: true })
      if (i % 3 === 0) {
        await otherComputer('workspace.json', (f) => f.trash.push(binRow(`dddd000${i.toString(16)}`, `Gone${i}.md`)))
      }
      await new Promise((r) => setTimeout(r, 20 + (i % 4) * 60))
    }
    await until(async () => {
      const after = await readJson('workspace.json')
      for (let i = 0; i < 12; i++) expect(after.entries[`Maths/N${i}.md`]?.pinned).toBe(true)
      expect(ids(after).sort()).toEqual(['dddd0000', 'dddd0003', 'dddd0006', 'dddd0009'])
    })
  })
})

describe('settings.json — trying to break the merge', () => {
  it('both computers adding a space keeps both', async () => {
    const mine = await getSettingsForWindow()
    for (const d of ['History', 'Art']) await fs.mkdir(path.join(root, d))
    await otherComputer('settings.json', (f) => f.spaces.push({ folder: 'History', theme: 'black' }))
    await setSettings({ spaces: [...mine.spaces, { ...mine.spaces[1], folder: 'Art', num: 0, theme: 'light' }] })
    const after = await readJson('settings.json')
    expect(after.spaces.map((s: { folder: string }) => s.folder).sort()).toEqual(['Art', 'History', 'Maths', 'Physics'])
    expect(new Set(after.spaces.map((s: { num: number }) => s.num)).size).toBe(4) // no two share a number
  })

  it('a damaged file at launch, then the real one arriving: the next save keeps the real looks', async () => {
    await otherComputer('settings.json', (f) => (space(f, 'Physics').theme = 'slate'))
    const whole = await fs.readFile(mdnotes('settings.json'), 'utf8')
    await fs.writeFile(mdnotes('settings.json'), whole.slice(0, 20))
    await getSettingsForWindow() // stand-in looks: the file was cut off past every re-read
    await fs.writeFile(mdnotes('settings.json'), whole) // OneDrive finishes
    await setSettings({ dateFormat: 'ymd' })
    const after = await readJson('settings.json')
    expect(space(after, 'Physics').theme).toBe('slate')
    expect(after.dateFormat).toBe('ymd')
  })

  it('a newer version’s extra settings survive a merged save', async () => {
    const mine = await getSettingsForWindow()
    await otherComputer('settings.json', (f) => {
      f.futureThing = 7
      space(f, 'Maths').futureSpaceThing = 'kept'
      space(f, 'Maths').theme = 'slate'
    })
    await setSettings(withSpacePatch(mine, 'Physics', { theme: 'light' }))
    const after = await readJson('settings.json')
    expect(after.futureThing).toBe(7)
    expect(space(after, 'Maths').futureSpaceThing).toBe('kept')
    expect(space(after, 'Maths').theme).toBe('slate')
  })

  it('quick saves from a window that never re-reads, between outside changes, end with every change', async () => {
    let mine = await getSettingsForWindow()
    const looks = ['light', 'black', 'slate', 'dark'] as const
    for (let i = 0; i < 8; i++) {
      if (i % 2 === 0) await otherComputer('settings.json', (f) => (f.numberFormat = i % 4 === 0 ? 'comma' : 'dot'))
      // as App.tsx: each change is worked out from the answer to the last one
      mine = await setSettings(withSpacePatch(mine, i % 2 ? 'Maths' : 'Physics', { theme: looks[i % 4] }))
    }
    const after = await readJson('settings.json')
    expect(space(after, 'Physics').theme).toBe(looks[6 % 4])
    expect(space(after, 'Maths').theme).toBe(looks[7 % 4])
    expect(after.numberFormat).toBe('dot') // the other computer's last word (i = 6)
  })
})

// ---------------------------------------------------------------------------------------------
// The other computer on THIS version (2026-12-10, "make it perfect"): it keeps its own file in
// .mdnotes/sync/ that only it writes, and also writes its own whole settings.json / workspace.json
// over whatever is there. Nothing either computer changes may be lost — whatever the timing.
// ---------------------------------------------------------------------------------------------
const { fromSyncFile, leavesOf, mergeLeaves, stampChanges, toSyncFile, valueOf } = await import('../shared/stampedState')
const { withMark } = await import('./syncFiles')
const { settingsKeyOf } = await import('./settings')
const { workspaceKeyOf } = await import('./workspace')

const OTHER = 'bbbbbbbbbbbb'
/** The other computer: reads every computer's file, makes its change, writes its own file — then its
 *  own whole settings.json / workspace.json, landing over this one's (`clock`: how far its clock is off). */
async function otherOnThisVersion(name: 'settings' | 'workspace', change: (v: any) => void, clock = 0): Promise<void> {
  const keyOf = name === 'settings' ? settingsKeyOf : workspaceKeyOf
  const dir = path.join(root, '.mdnotes', 'sync')
  await fs.mkdir(dir, { recursive: true })
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(`.${name}.json`) && !f.startsWith(OTHER))
  const read = async (f: string): Promise<Map<string, any>> =>
    fromSyncFile(JSON.parse(await fs.readFile(path.join(dir, f), 'utf8').catch(() => '{}')))
  const ownFile = path.join(dir, `${OTHER}.${name}.json`)
  const mine = await fs.readFile(ownFile, 'utf8').then((t) => fromSyncFile(JSON.parse(t)), () => new Map())
  let all = mergeLeaves(...(await Promise.all(files.map(read))), mine)
  if (!all.size) {
    // first time: the shared file is where it starts from
    const { _sync, ...main } = await readJson(`${name}.json`)
    const t = Math.floor((await fs.stat(mdnotes(`${name}.json`))).mtimeMs)
    for (const [k, v] of leavesOf(main, keyOf)) mine.set(k, { t, d: '', v })
    all = mergeLeaves(mine)
  }
  const before = valueOf(all)
  const after = structuredClone(before)
  change(after)
  stampChanges(mine, all, before, after, keyOf, Date.now() + clock, OTHER)
  const tmp = `${ownFile}.tmp`
  await fs.writeFile(tmp, JSON.stringify(toSyncFile(OTHER, mine, Date.now())))
  // As the real app does (writeFileAtomic): on Windows a replace is refused for a moment while
  // the app here is reading the file, so it retries. A bare fs.rename made this stand-in crash
  // about one run in three on Windows (2026-12-10) — the stand-in failing, not a row lost.
  await renameWithRetry(tmp, ownFile)
  const tmp2 = mdnotes(`${name}.json.other.tmp`)
  await fs.writeFile(tmp2, JSON.stringify(withMark(valueOf(mergeLeaves(all, mine)) as Record<string, unknown>), null, 2))
  await renameWithRetry(tmp2, mdnotes(`${name}.json`))
}
const sp = (v: any, folder: string): any => v.spaces.find((s: { folder: string }) => s.folder === folder)

describe('the other computer on this version: nothing is lost, whatever the timing', () => {
  it('a look changed there and one changed here both stay, and its whole settings.json landing last changes nothing', async () => {
    const mine = await getSettingsForWindow()
    await otherOnThisVersion('settings', (v) => (sp(v, 'Maths').theme = 'slate'))
    await setSettings(withSpacePatch(mine, 'Physics', { theme: 'light' }))
    await otherOnThisVersion('settings', (v) => (v.dateFormat = 'ymd')) // its stale whole file over ours
    const s = await getSettingsForWindow()
    expect(s.spaces.find((x) => x.folder === 'Maths')?.theme).toBe('slate')
    expect(s.spaces.find((x) => x.folder === 'Physics')?.theme).toBe('light')
    expect(s.dateFormat).toBe('ymd')
  })

  it('a change worked out while the last save was still out doesn’t put back the other computer’s old look', async () => {
    // Two quick changes in the window (bug scan 2026-12-11, item 6): the second is worked out from the
    // window's copy before the first one's answer — which carries the other computer's change — is in.
    const mine = await getSettingsForWindow()
    await otherOnThisVersion('settings', (v) => (sp(v, 'Maths').theme = 'slate'))
    const first = await setSettings({ dateFormat: 'ymd' }, mine)
    expect(first.spaces.find((x) => x.folder === 'Maths')?.theme).toBe('slate')
    await setSettings(withSpacePatch(mine, 'Physics', { theme: 'light' }), mine) // the window sends the copy it built from
    const s = await getSettingsForWindow()
    expect(s.spaces.find((x) => x.folder === 'Maths')?.theme).toBe('slate')
    expect(s.spaces.find((x) => x.folder === 'Physics')?.theme).toBe('light')
    expect(s.dateFormat).toBe('ymd')
  })

  it('a space made on the other computer keeps its look when its folder arrives before its settings (bug scan 2026-12-11, item 18)', async () => {
    const mine = await getSettingsForWindow()
    // The other computer makes History, black, at this moment — its sync file is still on its way.
    const made = Date.now() - 5
    const history = [
      ['["k:spaces","i:History","x:"]', { t: made, d: OTHER, v: true }],
      ['["k:spaces","i:History","k:folder"]', { t: made, d: OTHER, v: 'History' }],
      ['["k:spaces","i:History","k:theme"]', { t: made, d: OTHER, v: 'black' }]
    ]
    // OneDrive brings the folder first; the tree reload here binds it (App.tsx syncSpaces).
    await fs.mkdir(path.join(root, 'History'))
    const bind = reconcileSpaces(mine, ['Maths', 'Physics', 'History'])!
    await setSettings(bind, mine)
    expect((await getSettingsForWindow()).spaces.find((x) => x.folder === 'History')?.theme).not.toBe('black')
    // ...then its sync file arrives
    await fs.mkdir(mdnotes('sync'), { recursive: true })
    await fs.writeFile(mdnotes(`sync/${OTHER}.settings.json`), JSON.stringify({ v: 1, device: OTHER, leaves: history }))
    const s = await getSettingsForWindow()
    expect(s.spaces.find((x) => x.folder === 'History')?.theme).toBe('black')
    expect(s.spaces.map((x) => x.folder)).toEqual(['Maths', 'Physics', 'History'])
  })

  it('a notes folder with no settings yet: the first change keeps the look the window shows (bug scan 2026-12-11, item 19)', async () => {
    await fs.rm(mdnotes('settings.json'))
    await fs.rm(path.join(root, 'Maths'), { recursive: true })
    await fs.rm(path.join(root, 'Physics'), { recursive: true })
    await fs.writeFile(path.join(userData, 'theme-cache.json'), JSON.stringify({ theme: 'black', density: 'compact' }))
    const shown = await getSettingsForWindow()
    expect(shown.spaces[0].theme).toBe('black')
    const next = await setSettings({ dateFormat: 'ymd' }, shown)
    expect(next.spaces[0].theme).toBe('black')
    expect(next.dateFormat).toBe('ymd')
  })

  it('a space removed here and made again later comes back', async () => {
    let mine = await getSettingsForWindow()
    mine = await setSettings({ spaces: mine.spaces.filter((x) => x.folder !== 'Physics') }, mine)
    expect(mine.spaces.map((x) => x.folder)).toEqual(['Maths'])
    const back = reconcileSpaces(mine, ['Maths', 'Physics'])!
    const s = await setSettings(back, mine)
    expect(s.spaces.map((x) => x.folder)).toEqual(['Maths', 'Physics'])
  })

  it('the same look changed on both: the later change wins, in either order', async () => {
    let mine = await getSettingsForWindow()
    await otherOnThisVersion('settings', (v) => (sp(v, 'Maths').theme = 'slate'))
    mine = await setSettings(withSpacePatch(mine, 'Maths', { theme: 'light' }))
    expect((await getSettingsForWindow()).spaces[0].theme).toBe('light')
    await otherOnThisVersion('settings', (v) => (sp(v, 'Maths').theme = 'black'))
    expect((await getSettingsForWindow()).spaces[0].theme).toBe('black')
  })

  it('the other computer switching space or opening notes doesn’t move this window; the file keeps the newest for next launch', async () => {
    const mine = await getSettingsForWindow()
    await otherOnThisVersion('settings', (v) => {
      v.activeSpaceFolder = 'Physics'
      v.session = { tabs: ['Physics/Waves.md'], panes: ['Physics/Waves.md'], focus: 0 }
    })
    const next = await setSettings(withSpacePatch(mine, 'Maths', { theme: 'light' }))
    expect(next.activeSpaceFolder).toBe('Maths')
    expect(next.session.tabs).toEqual(mine.session.tabs)
    expect((await readJson('settings.json')).activeSpaceFolder).toBe('Physics')
  })

  it('a computer whose clock is an hour behind still wins with a change made after it saw ours', async () => {
    const mine = await getSettingsForWindow()
    await setSettings(withSpacePatch(mine, 'Maths', { theme: 'light' }))
    await otherOnThisVersion('settings', (v) => (sp(v, 'Maths').theme = 'slate'), -3600_000)
    expect((await getSettingsForWindow()).spaces[0].theme).toBe('slate')
  })

  it('settings.json deleted or cut off: every look is still there, from the computers’ own files', async () => {
    const mine = await getSettingsForWindow()
    await otherOnThisVersion('settings', (v) => (sp(v, 'Maths').theme = 'slate'))
    await setSettings(withSpacePatch(mine, 'Physics', { theme: 'light' }))
    await fs.writeFile(mdnotes('settings.json'), '{"spa')
    const s = await getSettingsForWindow()
    expect(s.spaces.map((x) => x.theme)).toEqual(['slate', 'light'])
    await fs.rm(mdnotes('settings.json'))
    expect((await getSettingsForWindow()).spaces.map((x) => x.theme)).toEqual(['slate', 'light'])
  })

  it('a space removed here stays removed when the other computer changes its look at the same time', async () => {
    const mine = await getSettingsForWindow()
    await otherOnThisVersion('settings', (v) => (sp(v, 'Physics').theme = 'slate'))
    await setSettings({ spaces: mine.spaces.filter((x) => x.folder !== 'Physics') })
    expect((await getSettingsForWindow()).spaces.map((x) => x.folder)).toEqual(['Maths'])
  })

  it('both binning at any moment, 30 times over (0–9 ms apart): every row from both is kept', async () => {
    await fs.writeFile(mdnotes('workspace.json'), JSON.stringify({ entries: {}, trash: [], recovery: [] }))
    await getWorkspace()
    const want: string[] = []
    for (let i = 0; i < 30; i++) {
      await fs.writeFile(path.join(root, 'Maths', `Here${i}.md`), 'x')
      const binning = trashEntries([`Maths/Here${i}.md`])
      await new Promise((r) => setTimeout(r, i % 10))
      await otherOnThisVersion('workspace', (v) =>
        v.trash.unshift({ id: `ffff${String(i).padStart(4, '0')}`, from: `Maths/There${i}.md`, name: `There${i}.md`, type: 'file', deletedAt: 1 })
      )
      await binning
      want.push(`Maths/Here${i}.md`, `Maths/There${i}.md`)
    }
    // After the dust settles: what this computer works out, and what a fresh read of the files says.
    await updateEntries(['Maths/Poke.md'], { pinned: true }) // a change here, which reads everyone's files
    await until(async () => {
      const ws = await getWorkspace()
      expect(ws.trash.map((t) => t.from).sort()).toEqual([...want].sort())
    })
  }, 60000)

  it('a pin here and a Put back there at the same moment both hold', async () => {
    await fs.writeFile(
      mdnotes('workspace.json'),
      JSON.stringify({ entries: {}, trash: [{ id: 'aaaa1111', from: 'Maths/One.md', name: 'One.md', type: 'file', deletedAt: 1 }], recovery: [] })
    )
    await getWorkspace()
    await updateEntries(['Maths/A.md'], { pinned: true })
    await otherOnThisVersion('workspace', (v) => (v.trash = []))
    await updateEntries(['Maths/B.md'], { pinned: true }) // a change here, which reads everyone's files
    await until(async () => {
      const ws = await getWorkspace()
      expect(ws.trash).toEqual([])
      expect(ws.entries['Maths/A.md']?.pinned).toBe(true)
    })
  }, 15000)
})
