import { describe, expect, it } from 'vitest'
import { makeRecord } from './finance'
import { buildReview, diffItem } from './review'
import { planMerge } from './sync'

const T = (h: number) => new Date(Date.UTC(2026, 10, 30, h)).toISOString()
const rec = (amexAmount: number, extra: { id: string; name: string; amount: number }[] = []) =>
  makeRecord('2026-03-31T23:59:00', [{ id: 'c', name: 'Checking', amount: 1000 }, { id: 'a', name: 'Amex', amount: amexAmount }, ...extra])
const forecast = (items: { id: string; name: string; amount: number }[], name = 'Everything') => ({ schema: 4, id: 'everything', name, items })

describe('diffItem: readable changes inside one item', () => {
  it('a record: amount edits by line name, removed lines, and net equity', () => {
    const d = diffItem('record', rec(-750.33, [{ id: 'm', name: "Macy's", amount: -20 }]), rec(-812.1))
    expect(d).toContainEqual({ op: 'edit', path: 'Amex · amount', from: '($750.33)', to: '($812.10)' })
    expect(d).toContainEqual({ op: 'remove', path: 'lines', from: "Macy's ($20.00)" })
    expect(d).toContainEqual({ op: 'edit', path: 'Net equity', from: '$229.67', to: '$187.90' })
    expect(d.some((x) => x.path.includes('savedAt'))).toBe(false) // bookkeeping isn't shown
  })

  it('a forecast: projections added and removed by name, a rename, nothing for a reorder', () => {
    const before = forecast([{ id: 'p', name: 'Paycheck', amount: 3000 }, { id: 'r', name: 'Rent', amount: -2000 }])
    const after = forecast([{ id: 'r', name: 'Rent', amount: -2000 }, { id: 'g', name: 'Groceries', amount: -400 }], 'Main')
    const d = diffItem('forecast', before, after)
    expect(d).toContainEqual({ op: 'remove', path: 'projections', from: 'Paycheck $3,000.00' })
    expect(d).toContainEqual({ op: 'add', path: 'projections', to: 'Groceries ($400.00)' })
    expect(d).toContainEqual({ op: 'edit', path: 'name', from: 'Everything', to: 'Main' })
    expect(diffItem('forecast', before, forecast([...before.items].reverse()))).toEqual([])
  })
})

describe('buildReview: what Merge would do', () => {
  it('lists additions, edits, deletes and kept items; identical ones only count', () => {
    const local = {
      'records/a': rec(-100),
      'records/b': rec(-200),
      'records/gone': rec(-300),
      'records/same': rec(-400),
      'records/mine': rec(-500),
    }
    const incoming = {
      'records/a': rec(-150),
      'records/new': rec(-50),
      'records/same': rec(-400),
      'records/mine': rec(-999),
    }
    const state = {
      files: { 'records/a': { updatedAt: T(1) }, 'records/b': { updatedAt: T(1) }, 'records/gone': { updatedAt: T(1) }, 'records/same': { updatedAt: T(1) }, 'records/mine': { updatedAt: T(9) } },
      deleted: {},
    }
    const files = Object.entries(incoming).map(([id, v]) => ({ id, ext: 'json', text: JSON.stringify(v), updatedAt: T(5) }))
    const plan = planMerge(state, { files, deleted: { 'records/gone': T(5) } })
    const r = buildReview(plan, local, incoming)
    expect(r.counts).toEqual({ add: 1, edit: 1, delete: 1, kept: 1, same: 1 })
    const by = Object.fromEntries(r.entries.map((e) => [e.id, e]))
    expect(by['records/new'].change).toBe('add')
    expect(by['records/a'].details).toContainEqual({ op: 'edit', path: 'Amex · amount', from: '($100.00)', to: '($150.00)' })
    expect(by['records/gone'].change).toBe('delete')
    expect(by['records/mine']).toMatchObject({ change: 'kept', reason: 'Yours changed more recently' })
    expect(by['records/same']).toBeUndefined()
    expect(by['records/a'].label).toMatch(/^Record · Mar 31, 2026/)
  })
})
