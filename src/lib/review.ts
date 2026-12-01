// A readable review of what a merge would change, before anything is written:
// the diff document. Each item the merge touches (a record, a forecast, the
// template) is compared as JSON with jsondiffpatch, which matches list entries
// by id (record lines, projections, template rows), so a reordered or renamed
// entry reads as an edit, not a delete and an add. The raw delta is then walked
// into plain changes: "Amex: (750.33) → (812.10)", "+ Paycheck", "− Rent".
//
// Pure: it takes the parsed items and the merge plan (lib/sync.ts), returns
// data; MergeReview.vue draws it. The same document will show AI changesets.
import { create } from 'jsondiffpatch'
import type { MergePlan } from './sync'
import { fmtDateTime, fmtMoney } from './money'

export type ItemKind = 'record' | 'forecast' | 'template' | 'other'
export type ChangeKind = 'add' | 'edit' | 'delete' | 'kept'

/** One change inside an item: what, and old → new (already formatted for reading). */
export interface Detail {
  op: 'add' | 'remove' | 'edit'
  /** Where, in words: "Amex", "Paycheck · amount", "Name". */
  path: string
  from?: string
  to?: string
}

export interface ReviewEntry {
  id: string
  kind: ItemKind
  /** "Record · Mar 31, 2026, 11:59 PM", "Forecast · Everything", "Record template". */
  label: string
  change: ChangeKind
  details: Detail[]
  /** For kept entries: why this copy's version stays. */
  reason?: string
}

export interface Review {
  entries: ReviewEntry[]
  counts: { add: number; edit: number; delete: number; kept: number; same: number }
}

const differ = create({
  // Match list entries by id (lines, projections, rows), else by name.
  objectHash: (o: object, i?: number) => {
    const x = o as { id?: unknown; name?: unknown }
    return String(x.id ?? x.name ?? `#${i}`)
  },
  arrays: { detectMove: true, includeValueOnMove: false },
  // No text-diff engine is plugged in, so strings change as whole values, never character patches.
})

// Stored fields that aren't the user's content: totals are recomputed, these are bookkeeping.
const IGNORE: Record<ItemKind, string[]> = {
  record: ['schema', 'savedAt', 'date', 'assets', 'liabilities', 'left', 'at'],
  forecast: ['schema', 'id'],
  template: ['schema'],
  other: [],
}

const FIELD: Record<string, string> = {
  amount: 'amount',
  name: 'name',
  formula: 'formula',
  horizonDays: 'days ahead',
  start: 'starts from',
  every: 'every',
  date: 'date',
  negative: 'owed',
  rows: 'rows',
  items: 'projections',
  lines: 'lines',
  link: 'linked to Past',
  kind: 'type',
  category: 'category',
  note: 'note',
}

export function kindOf(id: string): ItemKind {
  if (id.startsWith('records/')) return 'record'
  if (id.startsWith('projections/')) return 'forecast'
  if (id === 'template') return 'template'
  return 'other'
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

function labelOf(id: string, kind: ItemKind, value: unknown): string {
  const v = isObj(value) ? value : {}
  if (kind === 'record' && typeof v.at === 'string') return `Record · ${fmtDateTime(v.at)}`
  if (kind === 'forecast') return `Forecast · ${typeof v.name === 'string' && v.name ? v.name : id.slice('projections/'.length)}`
  if (kind === 'template') return 'Record template'
  return id
}

/** A value as it reads in the app: money for amounts, short text for the rest. */
function show(v: unknown, key?: string): string {
  if (typeof v === 'number' && (key === 'amount' || key === 'left')) return fmtMoney(v)
  if (v == null) return '—'
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (isObj(v) && typeof v.name === 'string') {
    const amount = typeof v.amount === 'number' ? ` ${fmtMoney(v.amount)}` : ''
    return `${v.name}${amount}`
  }
  if (isObj(v) && 'n' in v && 'unit' in v) return `${v.n} ${v.unit}${v.n === 1 ? '' : 's'}`
  if (isObj(v) && v.mode === 'all') return 'all lines'
  if (isObj(v) && Array.isArray(v.names)) return (v.names as unknown[]).join(', ')
  return JSON.stringify(v)
}

/** "Amex" for a line, "Paycheck" for a projection: the name a person knows an entry by. */
const entryName = (v: unknown, fallback: string): string =>
  isObj(v) ? String(v.name ?? v.category ?? v.id ?? fallback) : fallback

const strip = (kind: ItemKind, value: unknown): unknown => {
  if (!isObj(value)) return value
  const out: Obj = { ...value }
  for (const k of IGNORE[kind]) delete out[k]
  return out
}

/** Walk a jsondiffpatch delta into readable details. */
function walk(delta: unknown, left: unknown, right: unknown, path: string[], out: Detail[]) {
  if (Array.isArray(delta)) {
    const key = path[path.length - 1]
    const where = path.map((p) => FIELD[p] ?? p).join(' · ') || 'value'
    if (delta.length === 1) out.push({ op: 'add', path: where, to: show(delta[0], key) })
    else if (delta.length === 2) out.push({ op: 'edit', path: where, from: show(delta[0], key), to: show(delta[1], key) })
    else if (delta.length === 3 && delta[2] === 0) out.push({ op: 'remove', path: where, from: show(delta[0], key) })
    return
  }
  if (!isObj(delta)) return
  if (delta._t === 'a') {
    // An array: "n" keys are new indexes, "_n" keys old indexes.
    const l = Array.isArray(left) ? left : []
    const r = Array.isArray(right) ? right : []
    const listName = FIELD[path[path.length - 1]] ?? path[path.length - 1] ?? ''
    for (const [k, d] of Object.entries(delta)) {
      if (k === '_t') continue
      if (k.startsWith('_')) {
        if (Array.isArray(d) && d[2] === 3) continue // a move: order only, not shown
        if (Array.isArray(d) && d[2] === 0) out.push({ op: 'remove', path: listName, from: show(d[0] ?? l[Number(k.slice(1))]) })
        continue
      }
      const now = r[Number(k)]
      if (Array.isArray(d) && d.length === 1) out.push({ op: 'add', path: listName, to: show(d[0]) })
      else {
        const before = l.find((x) => isObj(x) && isObj(now) && (x.id ?? x.name) === (now.id ?? now.name))
        walk(d, before, now, [...path.slice(0, -1), entryName(now, k)], out)
      }
    }
    return
  }
  for (const [k, d] of Object.entries(delta)) {
    walk(d, isObj(left) ? left[k] : undefined, isObj(right) ? right[k] : undefined, [...path, k], out)
  }
}

/** The changes inside one item, old → new. */
export function diffItem(kind: ItemKind, before: unknown, after: unknown): Detail[] {
  const out: Detail[] = []
  const a = strip(kind, before)
  const b = strip(kind, after)
  const delta = differ.diff(a, b)
  if (delta) walk(delta, a, b, [], out)
  // A record's net equity, as the balance sheet shows it.
  if (kind === 'record' && isObj(before) && isObj(after) && before.left !== after.left) {
    out.push({ op: 'edit', path: 'Net equity', from: show(before.left, 'left'), to: show(after.left, 'left') })
  }
  return out
}

/** Summary lines for a whole new or deleted item. */
function wholeItem(kind: ItemKind, value: unknown, op: 'add' | 'remove'): Detail[] {
  if (!isObj(value)) return []
  const side = op === 'add' ? 'to' : 'from'
  if (kind === 'record' && Array.isArray(value.lines)) {
    return [
      { op, path: 'lines', [side]: (value.lines as unknown[]).map((l) => show(l)).join(', ') },
      { op, path: 'Net equity', [side]: show(value.left, 'left') },
    ]
  }
  if (kind === 'forecast' && Array.isArray(value.items)) {
    return [{ op, path: 'projections', [side]: (value.items as unknown[]).map((p) => entryName(p, '?')).join(', ') || 'none' }]
  }
  return []
}

/**
 * The review of a merge: for each item the plan writes or removes, what changes;
 * for each item kept, whether it differs at all (identical ones only count as same).
 * `local` and `incoming` are parsed items by id (missing = not there).
 */
export function buildReview(plan: MergePlan, local: Record<string, unknown>, incoming: Record<string, unknown>): Review {
  const entries: ReviewEntry[] = []
  const counts = { add: 0, edit: 0, delete: 0, kept: 0, same: 0 }

  for (const f of plan.write) {
    const kind = kindOf(f.id)
    const mine = local[f.id]
    const theirs = incoming[f.id]
    if (mine === undefined) {
      counts.add++
      entries.push({ id: f.id, kind, label: labelOf(f.id, kind, theirs), change: 'add', details: wholeItem(kind, theirs, 'add') })
    } else {
      const details = diffItem(kind, mine, theirs)
      if (!details.length) {
        counts.same++
        continue
      }
      counts.edit++
      entries.push({ id: f.id, kind, label: labelOf(f.id, kind, theirs), change: 'edit', details })
    }
  }
  for (const r of plan.remove) {
    const kind = kindOf(r.id)
    counts.delete++
    entries.push({ id: r.id, kind, label: labelOf(r.id, kind, local[r.id]), change: 'delete', details: wholeItem(kind, local[r.id], 'remove') })
  }
  for (const id of plan.kept) {
    const kind = kindOf(id)
    const mine = local[id]
    const theirs = incoming[id]
    if (mine !== undefined && theirs !== undefined && !diffItem(kind, theirs, mine).length) {
      counts.same++
      continue
    }
    counts.kept++
    entries.push({
      id,
      kind,
      label: labelOf(id, kind, mine ?? theirs),
      change: 'kept',
      details: mine !== undefined && theirs !== undefined ? diffItem(kind, theirs, mine) : [],
      reason: mine === undefined ? 'You deleted it here more recently' : 'Yours changed more recently',
    })
  }
  // Records by date, then forecasts, then the template.
  const order: Record<ItemKind, number> = { record: 0, forecast: 1, template: 2, other: 3 }
  entries.sort((a, b) => order[a.kind] - order[b.kind] || a.id.localeCompare(b.id))
  return { entries, counts }
}
