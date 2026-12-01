// Itemizations: a record line broken down into categories ("Amex −804.15 =
// Groceries −210 + Dining −95 + Travel −300 …"). The line keeps its own amount;
// the items explain it, and whatever they don't cover shows as the gap
// ("Not itemized"). Items are signed like the line, so a refund on a card is
// the opposite sign. They live inside the record, so they merge and sync with it.
// See docs/plans/ai-tools-and-itemization.md (phase 1).
import type { BalanceRecord, RecordLine } from './finance'
import { fromCents, roundMoney, toCents } from './money'

export interface LineItem {
  id: string
  category: string
  amount: number
  note?: string
}

export const MAX_CATEGORY_CHARS = 60
export const MAX_NOTE_CHARS = 200

/**
 * Keep the valid items from stored data, drop malformed ones. A category is
 * required; a 0 amount is kept (it may be filled in later). Returns undefined
 * when nothing is left, so a line without items has no `items` key at all.
 */
export function normalizeItems(raw: unknown, newId: () => string): LineItem[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: LineItem[] = []
  const seen = new Set<string>()
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const category = typeof o.category === 'string' ? o.category.trim().slice(0, MAX_CATEGORY_CHARS) : ''
    const amount = typeof o.amount === 'number' && Number.isFinite(o.amount) ? roundMoney(o.amount) : null
    if (!category || amount == null) continue
    let id = typeof o.id === 'string' && o.id ? o.id : newId()
    if (seen.has(id)) id = newId()
    seen.add(id)
    const item: LineItem = { id, category, amount }
    if (typeof o.note === 'string' && o.note.trim()) item.note = o.note.trim().slice(0, MAX_NOTE_CHARS)
    out.push(item)
  }
  return out.length ? out : undefined
}

/** Σ items, in cents so it's exact. */
export function itemsTotal(items: readonly Pick<LineItem, 'amount'>[] | undefined): number {
  return fromCents((items ?? []).reduce((s, i) => s + toCents(i.amount), 0))
}

/** What the items don't explain: line amount − Σ items (0 when they add up). */
export function itemsGap(line: Pick<RecordLine, 'amount' | 'items'>): number {
  return fromCents(toCents(line.amount) - toCents(itemsTotal(line.items)))
}

/** The items added up by category (same category twice → one total), biggest magnitude first. */
export function categoryTotals(items: readonly LineItem[] | undefined): { category: string; amount: number }[] {
  const by = new Map<string, { category: string; cents: number }>()
  for (const i of items ?? []) {
    const key = i.category.toLowerCase()
    const t = by.get(key) ?? { category: i.category, cents: 0 }
    t.cents += toCents(i.amount)
    by.set(key, t)
  }
  return [...by.values()]
    .map((t) => ({ category: t.category, amount: fromCents(t.cents) }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.category.localeCompare(b.category))
}

/**
 * Categories used anywhere so far, for suggestions while typing: the most used
 * first, then A–Z. Case-insensitive; the spelling used most recently wins.
 */
export function knownCategories(records: readonly BalanceRecord[]): string[] {
  const by = new Map<string, { name: string; count: number; at: string }>()
  for (const r of records) {
    for (const l of r.lines) {
      for (const i of l.items ?? []) {
        const key = i.category.toLowerCase()
        const e = by.get(key)
        if (!e) by.set(key, { name: i.category, count: 1, at: r.at })
        else {
          e.count++
          if (r.at >= e.at) Object.assign(e, { name: i.category, at: r.at })
        }
      }
    }
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).map((e) => e.name)
}
