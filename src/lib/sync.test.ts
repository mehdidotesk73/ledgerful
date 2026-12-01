import { describe, expect, it } from 'vitest'
import { planMerge } from './sync'

const T = (h: number) => new Date(Date.UTC(2026, 10, 30, h)).toISOString()
const file = (id: string, updatedAt?: string) => ({ id, ext: 'json', text: `{"id":"${id}"}`, ...(updatedAt ? { updatedAt } : {}) })

describe('planMerge: newest change wins, item by item', () => {
  it('takes newer files, keeps newer local ones, adds new ones', () => {
    const local = { files: { a: { updatedAt: T(5) }, b: { updatedAt: T(5) } }, deleted: {} }
    const plan = planMerge(local, { files: [file('a', T(6)), file('b', T(4)), file('c', T(1))] })
    expect(plan.write.map((f) => f.id)).toEqual(['a', 'c'])
    expect(plan.kept).toEqual(['b'])
    expect(plan.write[0].updatedAt).toBe(T(6)) // keeps its own change time
  })

  it('keeps the local copy on an exact tie', () => {
    const plan = planMerge({ files: { a: { updatedAt: T(5) } }, deleted: {} }, { files: [file('a', T(5))] })
    expect(plan.write).toEqual([])
    expect(plan.kept).toEqual(['a'])
  })

  it('treats a file with no change time as changed now (old backups still win, as Merge always did)', () => {
    const plan = planMerge({ files: { a: { updatedAt: T(5) } }, deleted: {} }, { files: [file('a')] }, T(9))
    expect(plan.write).toEqual([{ ...file('a'), updatedAt: T(9) }])
  })

  it('a later delete removes the local copy; an earlier one does not', () => {
    const local = { files: { a: { updatedAt: T(5) }, b: { updatedAt: T(5) } }, deleted: {} }
    const plan = planMerge(local, { files: [], deleted: { a: T(6), b: T(4) } })
    expect(plan.remove).toEqual([{ id: 'a', deletedAt: T(6) }])
    expect(plan.kept).toEqual(['b'])
  })

  it('a local delete stops an older copy coming back, but not a newer edit', () => {
    const local = { files: {}, deleted: { a: T(5), b: T(5) } }
    const plan = planMerge(local, { files: [file('a', T(4)), file('b', T(6))] })
    expect(plan.write.map((f) => f.id)).toEqual(['b'])
    expect(plan.kept).toEqual(['a'])
  })

  it('remembers deletes of items it never had, so they travel on', () => {
    const plan = planMerge({ files: {}, deleted: { z: T(1) } }, { files: [], deleted: { x: T(3), z: T(2), y: 'not a date' } })
    expect(plan.mark).toEqual([
      { id: 'x', deletedAt: T(3) },
      { id: 'z', deletedAt: T(2) },
    ])
  })
})
