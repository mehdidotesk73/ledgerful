import { describe, expect, it } from 'vitest'
import { CODE_ALPHABET, keyFromCode, keyFromSecret, newSecret, normalizeCode, open, pairBox, randomCode, seal, sessionBox, showCode } from './crypto'
import { MAX_NOTES_PER_BOX, NOTE_TTL_MS, memoryNoteStore, postNote, readNotes } from './mailboxCore'
import { offerToAnswer, whatTheyNeed } from './protocol'

const T = (h: number) => new Date(Date.UTC(2026, 11, 1, h)).toISOString()

describe('pairing codes', () => {
  it('are 6 unambiguous characters, shown as ABC-DEF and read back however typed', () => {
    for (let i = 0; i < 50; i++) {
      const c = randomCode()
      expect(c).toMatch(/^[A-Z2-9]{6}$/)
      expect([...c].every((x) => CODE_ALPHABET.includes(x))).toBe(true)
      expect(normalizeCode(showCode(c).toLowerCase())).toBe(c)
    }
    expect(CODE_ALPHABET).not.toMatch(/[01OIL]/)
    expect(normalizeCode('k7m 4qp')).toBe('K7M4QP')
    expect(normalizeCode('K7M4Q')).toBeNull() // too short
    expect(normalizeCode('K7M4Q0')).toBeNull() // 0 isn't used
  })
})

describe('sealing', () => {
  it('round-trips with the same key; another key or a changed note gives null', async () => {
    const a = await keyFromCode('K7M4QP')
    const b = await keyFromCode('K7M4QP')
    const other = await keyFromCode('K7M4QR')
    const sealed = await seal(a, { t: 'join', id: 'x' })
    expect(await open(b, sealed)).toEqual({ t: 'join', id: 'x' })
    expect(await open(other, sealed)).toBeNull()
    const tampered = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA')
    expect(await open(a, tampered)).toBeNull()

    const secret = newSecret()
    const k = await keyFromSecret(secret)
    expect(await open(k, await seal(k, [1, 2]))).toEqual([1, 2])
  })

  it('mailbox names are hashes, different for pairing and sessions', async () => {
    const box = await pairBox('K7M4QP')
    expect(box).toMatch(/^[0-9a-f]{64}$/)
    expect(await pairBox('K7M4QP')).toBe(box)
    expect(await sessionBox('K7M4QP')).not.toBe(box)
  })
})

describe('mailbox', () => {
  const box = 'a'.repeat(64)

  it('keeps notes for others to read, never your own back', async () => {
    const s = memoryNoteStore()
    expect((await postNote(s, box, 'phone', 'hello', 1000)).status).toBe(200)
    expect((await postNote(s, box, 'laptop', 'hi', 2000)).status).toBe(200)
    const r = (await readNotes(s, box, 'phone', 3000)).body as { notes: { from: string; data: string }[] }
    expect(r.notes.map((n) => n.from)).toEqual(['laptop'])
  })

  it('drops notes after two minutes', async () => {
    const s = memoryNoteStore()
    await postNote(s, box, 'phone', 'old', 0)
    const r = (await readNotes(s, box, 'x', NOTE_TTL_MS + 1)).body as { notes: unknown[] }
    expect(r.notes).toEqual([])
    expect(await s.list(`${box}/`)).toEqual([])
  })

  it('refuses bad input and a full box', async () => {
    const s = memoryNoteStore()
    expect((await postNote(s, 'not-a-hash', 'phone', 'x')).status).toBe(400)
    expect((await postNote(s, box, 'bad sender!', 'x')).status).toBe(400)
    expect((await postNote(s, box, 'phone', '')).status).toBe(400)
    expect((await postNote(s, box, 'phone', 'x'.repeat(20_000))).status).toBe(400)
    for (let i = 0; i < MAX_NOTES_PER_BOX; i++) await postNote(s, box, 'phone', 'x', 1000 + i)
    expect((await postNote(s, box, 'phone', 'x', 2000)).status).toBe(429)
  })
})

describe('whatTheyNeed: what to send the other device', () => {
  it('newer and missing items, and newer deletes; nothing they have newer', () => {
    const mine = {
      files: { 'records/a': { updatedAt: T(5) }, 'records/b': { updatedAt: T(1) }, 'records/new': { updatedAt: T(2) } },
      deleted: { 'records/x': T(6), 'records/old': T(1) },
    }
    const theirs = {
      files: { 'records/a': { updatedAt: T(3) }, 'records/b': { updatedAt: T(4) }, 'records/x': { updatedAt: T(3) }, 'records/old': { updatedAt: T(2) } },
      deleted: {},
    }
    const need = whatTheyNeed(mine, theirs)
    expect(need.files.sort()).toEqual(['records/a', 'records/new'])
    expect(need.deleted).toEqual([{ id: 'records/x', deletedAt: T(6) }])
  })
})

describe('offerToAnswer', () => {
  const note = (attempt: string, at: number, now: number, t = 'offer') => ({ v: { t, attempt }, at, age: now - at })
  it('answers the newest fresh offer', () => {
    const now = 100_000
    expect(offerToAnswer([note('a', 90_000, now), note('b', 95_000, now)], new Set(), 0, 15_000)?.v.attempt).toBe('b')
  })
  it('skips stale offers and answers', () => {
    const now = 100_000
    expect(offerToAnswer([note('a', 80_000, now), note('x', 99_000, now, 'answer')], new Set(), 0, 15_000)).toBeUndefined()
  })
  it('never answers the same offer twice, nor one older than the last answered', () => {
    const now = 100_000
    // the loop seen on device: the old offer is still in the mailbox when the new one hasn't landed yet
    expect(offerToAnswer([note('a', 90_000, now)], new Set(['a']), 90_000, 15_000)).toBeUndefined()
    expect(offerToAnswer([note('a', 88_000, now), note('b', 92_000, now)], new Set(['b']), 92_000, 15_000)).toBeUndefined()
    expect(offerToAnswer([note('b', 92_000, now), note('c', 99_000, now)], new Set(['b']), 92_000, 15_000)?.v.attempt).toBe('c')
  })
  it('skips an offer its device retired (it connected, or gave up)', () => {
    const now = 100_000
    // a page that just reloaded: the offer that made the last connection is still in the mailbox
    expect(offerToAnswer([note('a', 99_000, now), note('a', 99_500, now, 'taken')], new Set(), 0, 15_000)).toBeUndefined()
    expect(offerToAnswer([note('a', 99_000, now), note('a', 99_500, now, 'closed')], new Set(), 0, 15_000)).toBeUndefined()
  })
})
