// Record amounts can be typed as a formula: "=(1000+500)/2". The line keeps the
// formula text (so it can be edited again) and stores its result as the amount.
//
// Only arithmetic is understood: numbers (with optional $ and thousands commas),
// + − × ÷ (also - * /), brackets and unary minus. Anything else makes the whole
// formula invalid: nothing is ever passed to eval or Function.
import { roundMoney } from './money'

/** True when the text is a formula (starts with "="). */
export const isFormula = (text: string | null | undefined): boolean => typeof text === 'string' && /^\s*=/.test(text)

type Tok = { t: 'num'; v: number } | { t: 'op'; v: string }

function tokenize(src: string): Tok[] | null {
  const out: Tok[] = []
  const s = src.replace(/[−–]/g, '-').replace(/[×xX]/g, '*').replace(/÷/g, '/')
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (/\s|\$/.test(c)) {
      i++
    } else if ('+-*/()'.includes(c)) {
      out.push({ t: 'op', v: c })
      i++
    } else if (/[\d.]/.test(c)) {
      const m = /^(?:\d{1,3}(?:,\d{3})+|\d*)(?:\.\d*)?/.exec(s.slice(i))
      const raw = m?.[0] ?? ''
      const n = Number(raw.replace(/,/g, ''))
      if (raw === '' || raw === '.' || !Number.isFinite(n)) return null
      out.push({ t: 'num', v: n })
      i += raw.length
    } else {
      return null
    }
  }
  return out
}

/**
 * The value of a formula ("=" first, or just the expression), rounded to cents,
 * or null if it isn't valid arithmetic or divides by zero.
 */
export function evalFormula(text: string): number | null {
  const parsed = tokenize(text.replace(/^\s*=/, ''))
  if (!parsed || !parsed.length) return null
  const toks: Tok[] = parsed
  let p = 0
  const peek = () => toks[p]
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v

  // expr := term (("+"|"-") term)* ; term := factor (("*"|"/") factor)* ;
  // factor := "-" factor | "+" factor | number | "(" expr ")"
  function expr(): number | null {
    let a = term()
    while (a != null && (isOp('+') || isOp('-'))) {
      const op = toks[p++].v
      const b = term()
      if (b == null) return null
      a = op === '+' ? a + b : a - b
    }
    return a
  }
  function term(): number | null {
    let a = factor()
    while (a != null && (isOp('*') || isOp('/'))) {
      const op = toks[p++].v
      const b = factor()
      if (b == null) return null
      if (op === '/' && b === 0) return null
      a = op === '*' ? a * b : a / b
    }
    return a
  }
  function factor(): number | null {
    const tok = peek()
    if (!tok) return null
    if (tok.t === 'num') {
      p++
      return tok.v
    }
    if (tok.v === '-' || tok.v === '+') {
      p++
      const v = factor()
      return v == null ? null : tok.v === '-' ? -v : v
    }
    if (tok.v === '(') {
      p++
      const v = expr()
      if (v == null || !isOp(')')) return null
      p++
      return v
    }
    return null
  }

  const v = expr()
  if (v == null || p !== toks.length || !Number.isFinite(v)) return null
  return roundMoney(v)
}
