import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_UNIT, fmtAxis, fmtMoney, fmtPlain, normalizeUnit, parseMoney, setUnit } from './money'

describe('money display', () => {
  it('shows negatives in parentheses', () => {
    expect(fmtMoney(-730.48)).toBe('($730.48)')
    expect(fmtMoney(-1234.5, { sign: true })).toBe('($1,234.50)')
    expect(fmtMoney(1234.5, { sign: true })).toBe('+$1,234.50')
    expect(fmtMoney(-0.001)).toBe('$0.00')
    expect(fmtMoney(-2008.4, { whole: true })).toBe('($2,008)')
    expect(fmtPlain(-730.48)).toBe('(730.48)')
    expect(fmtPlain(7718.6)).toBe('7718.60')
  })

  it('reads the accounting form back as negative', () => {
    expect(parseMoney('(730.48)')).toBe(-730.48)
    expect(parseMoney('($1,234.50)')).toBe(-1234.5)
    expect(parseMoney('-12')).toBe(-12)
    expect(parseMoney('1,234.5')).toBe(1234.5)
    expect(parseMoney('()')).toBeNull()
    expect(parseMoney('')).toBeNull()
  })
})

describe('money unit', () => {
  afterEach(() => setUnit(DEFAULT_UNIT))

  it('defaults to dollars before the number', () => {
    expect(fmtMoney(1234.56)).toBe('$1,234.56')
    expect(fmtMoney(-5)).toBe('($5.00)')
    expect(fmtAxis(12_400)).toBe('$12k')
  })

  it('formats euro, multi-letter and after-the-number units', () => {
    setUnit({ symbol: '€', after: false })
    expect(fmtMoney(1234.56)).toBe('€1,234.56')
    expect(fmtMoney(10, { sign: true })).toBe('+€10.00')
    setUnit({ symbol: 'CHF', after: false })
    expect(fmtMoney(-1)).toBe('(CHF 1.00)')
    setUnit({ symbol: 'kr', after: true })
    expect(fmtMoney(1500, { whole: true })).toBe('1,500 kr')
    expect(fmtAxis(-3000)).toBe('(3k kr)')
  })

  it('normalizes: trimmed, at most 8 characters, empty falls back to $', () => {
    expect(normalizeUnit({ symbol: '  £ ' })).toEqual({ symbol: '£', after: false })
    expect(normalizeUnit({ symbol: '   ' })).toEqual(DEFAULT_UNIT)
    expect(normalizeUnit(null)).toEqual(DEFAULT_UNIT)
    expect(normalizeUnit({ symbol: 'abcdefghij', after: true })).toEqual({ symbol: 'abcdefgh', after: true })
  })

  it('parses typed amounts that include the unit', () => {
    setUnit({ symbol: '€', after: false })
    expect(parseMoney('€1,200.50')).toBe(1200.5)
    setUnit({ symbol: 'kr', after: true })
    expect(parseMoney('300 kr')).toBe(300)
    expect(parseMoney('(12.5 kr)')).toBe(-12.5)
    setUnit({ symbol: '.', after: true }) // a unit that's part of a number is never stripped
    expect(parseMoney('1.5')).toBe(1.5)
  })
})
