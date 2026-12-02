import { describe, expect, it } from 'vitest'
import { defaultProjection, defaultTemplate, makeRecord } from '../../lib/finance'
import { storedForecast } from '../../lib/library'
import { CLIPBOARD_LIMIT_BYTES, buildTransferJSON, describeBundle, parseImportText, recordId } from './useTracker'

const records = [
  makeRecord('2026-10-01', [{ id: 'c', name: 'Checking', amount: 5000 }, { id: 'a', name: 'Amex', amount: -300 }]),
  makeRecord('2026-11-26', [{ id: 'c', name: 'Checking', amount: 7718.6 }, { id: 'a', name: 'Amex', amount: -730.48 }]),
]
const paycheck = {
  kind: 'recurring' as const,
  id: 'p',
  name: 'Paycheck',
  amount: 3000,
  every: { n: 1, unit: 'month' as const },
  start: '2026-01-15',
}
const library = [paycheck]
const projection = { ...defaultProjection(), itemIds: ['p'], items: [paycheck] }
const checking = { ...defaultProjection('checking'), name: 'Checking', start: { mode: 'lines' as const, names: ['Checking'] } }

describe('clipboard export / paste import', () => {
  it('format 3 carries when each item changed and what was deleted, for Merge', () => {
    const recId = recordId(records[1].at)
    const sync = {
      files: { [recId]: { updatedAt: '2026-11-27T10:00:00.000Z' } },
      deleted: { 'records/2026-09-01T12-00-00': '2026-11-28T09:00:00.000Z' },
    }
    const text = buildTransferJSON([projection], defaultTemplate(), records, sync, library)
    const doc = JSON.parse(text)
    expect(doc.format).toBe(4)
    expect(doc.updated[recId]).toBe('2026-11-27T10:00:00.000Z')

    const b = parseImportText(text)
    expect(b.deleted).toEqual(sync.deleted)
    expect(describeBundle(b)).toBe('2 records, 1 forecast with 1 projection, 1 deleted record and a template')
    expect(b.files.filter((f) => f.updatedAt).map((f) => [f.id, f.updatedAt])).toEqual([[recId, '2026-11-27T10:00:00.000Z']])
  })

  it('round-trips every projection, the template and every record', () => {
    const text = buildTransferJSON([projection, checking], defaultTemplate(), records, undefined, library)
    const doc = JSON.parse(text)
    expect(doc.app).toBe('ledgerful')
    expect(doc.records.map((r: { date: string }) => r.date)).toEqual(['2026-11-26', '2026-10-01']) // newest first

    const b = parseImportText(text)
    expect(b.kind).toBe('json')
    expect(b.recordCount).toBe(2)
    expect(b.forecastCount).toBe(2)
    expect(b.projectionCount).toBe(1) // the paycheck; the checking forecast is empty
    expect(describeBundle(b)).toBe('2 records, 2 forecasts with 1 projection and a template')
    const byId = Object.fromEntries(b.files.map((f) => [f.id, JSON.parse(f.text)]))
    expect(Object.keys(byId).sort()).toEqual([
      'items/p',
      'projections/checking',
      'projections/everything',
      'records/2026-10-01T12-00-00',
      'records/2026-11-26T12-00-00',
      'template',
    ])
    // forecasts list the projections they pick; the projections are library files
    // forecast files: schema 4 with no items, so an older build reads them as empty and leaves them alone
    expect(byId['projections/everything']).toEqual({ ...storedForecast(projection), schema: 4, items: [] })
    expect(byId['projections/checking']).toEqual({ ...storedForecast(checking), schema: 4, items: [] })
    expect(byId['items/p']).toEqual({ ...paycheck, schema: 1, order: 0 })
    expect(byId.template).toEqual(defaultTemplate())
    expect(byId['records/2026-11-26T12-00-00'].left).toBe(6988.12)
  })

  it('still imports format 3: a forecast holding its projections goes in as schema 4, to be split on load', () => {
    const doc = { app: 'ledgerful', format: 3, projections: [{ schema: 4, id: 'everything', name: 'Everything', start: { mode: 'all' }, horizonDays: 90, items: [paycheck] }], records: [] }
    const b = parseImportText(JSON.stringify(doc))
    expect(b.projectionCount).toBe(1)
    const f = JSON.parse(b.files.find((x) => x.id === 'projections/everything')!.text)
    expect(f.schema).toBe(4)
    expect(f.items).toEqual([paycheck])
  })

  it('tolerates whitespace around a paste and recomputes totals', () => {
    const doc = { app: 'pocket-master', format: 1, records: [{ date: '2026-01-01', left: 999, lines: [{ id: 'x', name: 'X', amount: -5 }] }] }
    const b = parseImportText(`\n  ${JSON.stringify(doc)}  \n`)
    expect(JSON.parse(b.files[0].text).left).toBe(-5)
  })

  it('accepts the earlier format 1 (one projection)', () => {
    const b = parseImportText(JSON.stringify({ app: 'pocket-master', format: 1, projection: { recurring: [], oneTime: [], averaged: [] }, records: [] }))
    expect(b.files.map((f) => f.id)).toEqual(['projections/everything'])
  })

  it('still accepts the prototype’s { settings, records }', () => {
    const b = parseImportText(JSON.stringify({ settings: { variable: { mode: 'manual', monthly: 100 } }, records: [] }))
    expect(b.kind).toBe('prototype')
    expect(b.files.map((f) => f.id).sort()).toEqual(['projections/everything', 'template'])
  })

  it('explains what’s wrong with text that isn’t an export', () => {
    expect(() => parseImportText('hello')).toThrow(/valid JSON/)
    expect(() => parseImportText('{"foo":1}')).toThrow(/isn’t an export/)
    expect(() => parseImportText('{"app":"pocket-master","format":99}')).toThrow(/newer version/)
    expect(() => parseImportText('{"app":"pocket-master","format":1,"records":[]}')).toThrow(/empty/)
  })

  it('a few years of weekly records fits well under the clipboard limit', () => {
    const many = Array.from({ length: 156 }, (_, i) => {
      const d = new Date(Date.UTC(2024, 0, 1 + i * 7)).toISOString().slice(0, 10)
      return makeRecord(d, Array.from({ length: 12 }, (_, j) => ({ id: `l${j}`, name: `Line number ${j}`, amount: -1234.56 })))
    })
    const bytes = new TextEncoder().encode(buildTransferJSON([projection], defaultTemplate(), many)).byteLength
    expect(bytes).toBeLessThan(CLIPBOARD_LIMIT_BYTES)
  })
})
