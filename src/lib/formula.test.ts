import { describe, expect, it } from 'vitest'
import { evalFormula, isFormula } from './formula'

describe('formula', () => {
  it('spots formulas by the leading =', () => {
    expect(isFormula('=1+1')).toBe(true)
    expect(isFormula('  = 2')).toBe(true)
    expect(isFormula('12.50')).toBe(false)
    expect(isFormula(undefined)).toBe(false)
  })

  it('does arithmetic with precedence and brackets', () => {
    expect(evalFormula('=(1000+500)/2')).toBe(750)
    expect(evalFormula('=1000+500/2')).toBe(1250)
    expect(evalFormula('=2*(3+4)-1')).toBe(13)
    expect(evalFormula('=10-2-3')).toBe(5)
    expect(evalFormula('=100/4/5')).toBe(5)
  })

  it('takes unary minus, decimals, $, thousands commas and typographic operators', () => {
    expect(evalFormula('=-5+3')).toBe(-2)
    expect(evalFormula('=-(2+3)')).toBe(-5)
    expect(evalFormula('=.5+1.25')).toBe(1.75)
    expect(evalFormula('=$1,200.50 + 99.50')).toBe(1300)
    expect(evalFormula('=10 × 3 ÷ 2 − 1')).toBe(14)
  })

  it('rounds the result to cents', () => {
    expect(evalFormula('=10/3')).toBe(3.33)
    expect(evalFormula('=0.1+0.2')).toBe(0.3)
  })

  it('rejects anything that is not plain arithmetic', () => {
    for (const bad of ['=', '=1+', '=(1+2', '=1+2)', '=2**3', '=alert(1)', '=1/0', '=1..2', '=1 2', '=Math.PI', '=1e3', '=1,2'])
      expect(evalFormula(bad), bad).toBeNull()
  })
})
