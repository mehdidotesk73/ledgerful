import { describe, expect, it } from 'vitest'
import { makeRecord } from './finance'
import { categoryTotals, itemsGap, itemsTotal, knownCategories, normalizeItems } from './itemize'

let n = 0
const id = () => `new${++n}`

describe('normalizeItems', () => {
  it('keeps valid items, rounds to cents, trims', () => {
    expect(normalizeItems([{ id: 'a', category: ' Groceries ', amount: -210.004, note: ' weekly ' }], id)).toEqual([
      { id: 'a', category: 'Groceries', amount: -210, note: 'weekly' },
    ])
  })
  it('drops malformed items and gives missing or repeated ids new ones', () => {
    const out = normalizeItems(
      [
        { category: 'Dining', amount: -95 },
        { id: 'x', category: '', amount: -1 },
        { id: 'y', category: 'Gas', amount: 'lots' },
        null,
        'text',
        { id: 'z', category: 'Travel', amount: -300 },
        { id: 'z', category: 'Travel again', amount: -5 },
      ],
      id,
    )!
    expect(out.map((i) => i.category)).toEqual(['Dining', 'Travel', 'Travel again'])
    expect(new Set(out.map((i) => i.id)).size).toBe(3)
  })
  it('is undefined when there is nothing (no items key on the line)', () => {
    expect(normalizeItems(undefined, id)).toBeUndefined()
    expect(normalizeItems([], id)).toBeUndefined()
    expect(normalizeItems([{ amount: 5 }], id)).toBeUndefined()
  })
})

describe('totals and the gap', () => {
  const items = [
    { id: '1', category: 'Groceries', amount: -210.1 },
    { id: '2', category: 'Dining', amount: -95.2 },
    { id: '3', category: 'groceries', amount: -40 },
    { id: '4', category: 'Refund', amount: 25.15 },
  ]
  it('adds items exactly in cents', () => {
    expect(itemsTotal(items)).toBe(-320.15)
    expect(itemsTotal([{ amount: 0.1 }, { amount: 0.2 }])).toBe(0.3)
    expect(itemsTotal(undefined)).toBe(0)
  })
  it('gap = line amount − items (refunds count the other way)', () => {
    expect(itemsGap({ amount: -804.15, items })).toBe(-484)
    expect(itemsGap({ amount: -320.15, items })).toBe(0)
    expect(itemsGap({ amount: -50 })).toBe(-50)
  })
  it('category totals merge the same category, biggest first', () => {
    expect(categoryTotals(items)).toEqual([
      { category: 'Groceries', amount: -250.1 },
      { category: 'Dining', amount: -95.2 },
      { category: 'Refund', amount: 25.15 },
    ])
  })
})

describe('knownCategories', () => {
  it('most used first, latest spelling wins', () => {
    const r1 = makeRecord('2026-10-01T09:00:00', [{ id: 'a', name: 'Amex', amount: -100, items: [{ id: '1', category: 'groceries', amount: -60 }, { id: '2', category: 'Gas', amount: -40 }] }])
    const r2 = makeRecord('2026-11-01T09:00:00', [{ id: 'a', name: 'Amex', amount: -100, items: [{ id: '1', category: 'Groceries', amount: -70 }, { id: '3', category: 'Dining', amount: -30 }] }])
    expect(knownCategories([r2, r1])).toEqual(['Groceries', 'Dining', 'Gas'])
    expect(knownCategories([])).toEqual([])
  })
})
