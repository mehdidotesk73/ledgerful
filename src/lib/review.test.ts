import { describe, expect, it } from 'vitest'
import { makeRecord } from './finance'
import { buildReview, diffItem } from './review'
import { planMerge } from './sync'

const T = (h: number) => new Date(Date.UTC(2026, 10, 30, h)).toISOString()
const rec = (amex: number, extra: { id: string; name: string; amount: number }[] = []) =>
  makeRecord('2026-03-31T23:59:00', [{ id: 'c', name: 'Checking', amount: 1000 }, { id: 'a', name: 'Amex', amount: amex }, ...extra])
const forecast = (items: object[], name = 'Everything') => ({ schema: 4, id: 'everything', name, start: { mode: 'all' }, horizonDays: 90, items })
const pay = { kind: 'recurring', id: 'p', name: 'Paycheck', amount: 3180, every: { n: 2, unit: 'week' }, start: '2026-12-01' }
const rent = { kind: 'recurring', id: 'r', name: 'Rent', amount: -2000, every: { n: 1, unit: 'month' }, start: '2026-12-01' }

const text = (lines: { op: string; text: string }[], op: string) => lines.filter((l) => l.op === op).map((l) => l.text.trim())

describe('diffItem: one entry per line, changes as delete + add', () => {
  it('a record: a changed amount is its old line deleted and the new one added; removed lines are deleted', () => {
    const d = diffItem('records/x', rec(-750.33, [{ id: 'm', name: "Macy's", amount: -20 }]), rec(-812.1))
    expect(text(d, 'del')).toEqual(['"Amex": -750.33,', '"Macy\'s": -20.00,', '"net equity": 229.67'])
    expect(text(d, 'add')).toEqual(['"Amex": -812.10,', '"net equity": 187.90'])
    expect(text(d, 'same')).toEqual(['"record 2026-03-31 23:59": {', '"Checking": 1000.00,', '}'])
  })

  it('a forecast: one line per projection', () => {
    const d = diffItem('projections/everything', forecast([pay, rent]), forecast([pay]))
    expect(text(d, 'del')).toEqual(['"Rent": "-2000.00 every 1 month from 2026-12-01",'])
    expect(text(d, 'add')).toEqual([])
    expect(text(d, 'same')).toContain('"Paycheck": "3180.00 every 2 weeks from 2026-12-01",')
  })
})

describe('buildReview: what Merge would do', () => {
  it('adds, changes, deletes; notes kept items; identical ones only count', () => {
    const local = { 'records/a': rec(-100), 'records/gone': rec(-300), 'records/same': rec(-400), 'records/mine': rec(-500) }
    const incoming = { 'records/a': rec(-150), 'records/new': rec(-50), 'records/same': rec(-400), 'records/mine': rec(-999) }
    const state = {
      files: { 'records/a': { updatedAt: T(1) }, 'records/gone': { updatedAt: T(1) }, 'records/same': { updatedAt: T(1) }, 'records/mine': { updatedAt: T(9) } },
      deleted: {},
    }
    const files = Object.entries(incoming).map(([id, v]) => ({ id, ext: 'json', text: JSON.stringify(v), updatedAt: T(5) }))
    const r = buildReview(planMerge(state, { files, deleted: { 'records/gone': T(5) } }), local, incoming)
    expect(r.counts).toEqual({ add: 1, edit: 1, delete: 1, kept: 1, same: 1 })
    expect(text(r.lines, 'add')).toContain('"Amex": -150.00,')
    expect(text(r.lines, 'del')).toContain('"Amex": -300.00,') // the deleted record, every line
    expect(text(r.lines, 'note')).toEqual(['// kept yours: "record 2026-03-31 23:59" (yours changed more recently)'])
  })
})

describe('itemized lines in the review', () => {
  it('shows each item on its own line under its line', () => {
    const before = makeRecord('2026-11-30T23:59:00', [{ id: 'a', name: 'Amex', amount: -100, items: [{ id: '1', category: 'Groceries', amount: -60 }] }])
    const after = makeRecord('2026-11-30T23:59:00', [{ id: 'a', name: 'Amex', amount: -100, items: [{ id: '1', category: 'Groceries', amount: -70 }] }])
    const lines = diffItem('records/x', before, after)
    expect(lines).toContainEqual({ op: 'del', text: '    "· Groceries": -60.00,' })
    expect(lines).toContainEqual({ op: 'add', text: '    "· Groceries": -70.00,' })
  })
})
