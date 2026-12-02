import { describe, expect, it } from 'vitest'
import { type ProjectionFile, type ProjectionItem, defaultProjection } from './finance'
import { itemKey, resolveForecast, setMembership, splitForecasts, storedForecast, usedBy } from './library'

const rent: ProjectionItem = { kind: 'recurring', id: 'rent', name: 'Rent', amount: -2000, every: { n: 1, unit: 'month' }, start: '2026-12-01' }
const pay: ProjectionItem = { kind: 'recurring', id: 'pay', name: 'Paycheck', amount: 3000, every: { n: 2, unit: 'week' }, start: '2026-12-04' }
const trip: ProjectionItem = { kind: 'oneTime', id: 'trip', name: 'Trip', amount: -800, date: '2027-02-01' }
const forecast = (id: string, items: ProjectionItem[] = [], itemIds: string[] = []): ProjectionFile => ({ ...defaultProjection(id), name: id, items, itemIds })
let n = 0
const newId = () => `new${++n}`

describe('splitForecasts (older forecasts → the library)', () => {
  it('moves each forecast’s projections into the library and keeps their ids', () => {
    const { added, forecasts } = splitForecasts([forecast('a', [rent, pay])], [], newId)
    expect(added).toEqual([rent, pay])
    expect(forecasts[0].itemIds).toEqual(['rent', 'pay'])
    expect(forecasts[0].items).toEqual([])
  })

  it('makes identical projections in different forecasts one (case and spacing of the name aside)', () => {
    const rent2 = { ...rent, id: 'rent-copy', name: ' rent ' }
    const { added, forecasts } = splitForecasts([forecast('a', [rent, pay]), forecast('b', [rent2, trip])], [], newId)
    expect(added.map((i) => i.id)).toEqual(['rent', 'pay', 'trip'])
    expect(forecasts[1].itemIds).toEqual(['rent', 'trip'])
  })

  it('reuses an identical projection already in the library, and gives a clashing id a new one', () => {
    const otherRent = { ...rent, amount: -2100 } // same id, different projection
    const { added, forecasts } = splitForecasts([forecast('a', [pay, otherRent])], [{ ...pay, id: 'lib-pay' }, rent], newId)
    expect(forecasts[0].itemIds[0]).toBe('lib-pay')
    expect(added).toHaveLength(1)
    expect(added[0].id).not.toBe('rent')
    expect(added[0].amount).toBe(-2100)
  })
})

describe('forecasts picking from the library', () => {
  const library = [pay, rent, trip]

  it('fills a forecast’s projections in library order, skipping ids not there', () => {
    const f = resolveForecast(forecast('a', [], ['trip', 'gone', 'pay']), library)
    expect(f.items.map((i) => i.id)).toEqual(['pay', 'trip'])
  })

  it('stores a forecast without its filled-in projections, ids once each', () => {
    const s = storedForecast({ ...forecast('a', [pay], ['pay', 'pay']) })
    expect(s).not.toHaveProperty('items')
    expect(s.itemIds).toEqual(['pay'])
  })

  it('puts a projection in exactly the forecasts picked, returning only those that changed', () => {
    const fs = [forecast('a', [], ['pay']), forecast('b', [], []), forecast('c', [], ['rent'])]
    const changed = setMembership('pay', ['b', 'c'], fs)
    expect(changed.map((f) => [f.id, f.itemIds])).toEqual([
      ['a', []],
      ['b', ['pay']],
      ['c', ['rent', 'pay']],
    ])
    expect(usedBy('rent', fs).map((f) => f.id)).toEqual(['c'])
  })

  it('treats two projections as the same only when everything but the id matches', () => {
    expect(itemKey(rent)).toBe(itemKey({ ...rent, id: 'x' }))
    expect(itemKey(rent)).not.toBe(itemKey({ ...rent, amount: -1 }))
  })
})
