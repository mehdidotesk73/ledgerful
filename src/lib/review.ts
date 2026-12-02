// The diff document: what a merge would change, before anything is written.
//
// Each item the merge touches (a record, a forecast, the template) is written
// out as plain JSON-like text, one entry per line (a record line, a projection,
// a template row), and the old and new texts are compared line by line with
// jsdiff (`diff`). Lines only in the old text are deletions, lines only in the
// new are additions; a changed value is its old line deleted and its new line
// added. Unchanged lines stay as context. MergeReview.vue draws the result in a
// short scrolling panel.
//
// Pure: it takes the parsed items and the merge plan (lib/sync.ts) and returns
// lines. The same document will show AI changesets.
import { diffArrays } from 'diff'
import type { MergePlan } from './sync'

export type ItemKind = 'record' | 'forecast' | 'projection' | 'template' | 'other'

/** One line of the document: added, deleted, unchanged context, or a note. */
export interface DiffLine {
  op: 'add' | 'del' | 'same' | 'note'
  text: string
}

export interface Review {
  lines: DiffLine[]
  counts: { add: number; edit: number; delete: number; kept: number; same: number }
}

export function kindOf(id: string): ItemKind {
  if (id.startsWith('records/')) return 'record'
  if (id.startsWith('projections/')) return 'forecast'
  if (id.startsWith('items/')) return 'projection'
  if (id === 'template') return 'template'
  return 'other'
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const q = (s: unknown) => JSON.stringify(String(s ?? ''))
/** Plain numbers, two decimals for money: -804.15, 2913.16. */
const num = (v: unknown) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toFixed(2) : JSON.stringify(v ?? null))

function every(v: unknown): string {
  return isObj(v) && typeof v.n === 'number' ? `every ${v.n} ${v.unit}${v.n === 1 ? '' : 's'}` : ''
}

/** One projection on one line: "Rent": "-2000.00 every 1 month from 2026-12-01". */
function projectionLine(p: Obj): string {
  const when = p.kind === 'recurring' ? `${every(p.every)} from ${p.start}${p.end ? ` until ${p.end}` : ''}` : `on ${p.date ?? p.start ?? ''}`
  const link = p.link ? ', linked to Past' : ''
  return `${q(p.name)}: "${num(p.amount)} ${when}${link}"`
}

/** How an item reads in the document: a header, one line per entry, a closing brace. */
export function itemLines(id: string, value: unknown): string[] {
  const kind = kindOf(id)
  const v = isObj(value) ? value : {}
  if (kind === 'record') {
    const at = typeof v.at === 'string' ? v.at.slice(0, 16).replace('T', ' ') : id
    const out = [`"record ${at}": {`]
    for (const l of Array.isArray(v.lines) ? v.lines : []) {
      if (!isObj(l)) continue
      const formula = typeof l.formula === 'string' ? `, "formula": ${q(l.formula)}` : ''
      out.push(`  ${q(l.name)}: ${num(l.amount)}${formula},`)
      // Its breakdown, one item per line, so a changed item shows as its own line.
      for (const i of Array.isArray(l.items) ? l.items : []) {
        if (isObj(i)) out.push(`    ${q(`· ${i.category}`)}: ${num(i.amount)},`)
      }
    }
    out.push(`  "net equity": ${num(v.left)}`, '}')
    return out
  }
  if (kind === 'forecast') {
    const start = isObj(v.start) ? (v.start.mode === 'all' ? 'all lines' : Array.isArray(v.start.names) ? v.start.names.join(', ') : '') : ''
    const out = [`"forecast ${v.name ?? id.slice('projections/'.length)}": {`, `  "starts from": ${q(start)},`, `  "days ahead": ${num(v.horizonDays).replace('.00', '')},`]
    // Older forecasts hold their projections; newer ones pick them from the library by id.
    for (const p of Array.isArray(v.items) ? v.items : []) if (isObj(p)) out.push(`  ${projectionLine(p)},`)
    if (Array.isArray(v.itemIds)) out.push(`  "projections picked": ${v.itemIds.length},`)
    out.push('}')
    return out
  }
  if (kind === 'projection') return [`"projection" ${projectionLine(v)}`]
  if (kind === 'template') {
    const out = ['"record template": {']
    for (const r of Array.isArray(v.rows) ? v.rows : []) if (isObj(r)) out.push(`  ${q(r.name)}: ${r.negative ? '"owed"' : '"owned"'},`)
    out.push('}')
    return out
  }
  return [`${q(id)}: ${JSON.stringify(value)}`]
}

/** Old and new texts of one item, compared line by line. */
export function diffItem(id: string, before: unknown, after: unknown): DiffLine[] {
  const a = before === undefined ? [] : itemLines(id, before)
  const b = after === undefined ? [] : itemLines(id, after)
  const out: DiffLine[] = []
  for (const part of diffArrays(a, b)) {
    const op = part.added ? 'add' : part.removed ? 'del' : 'same'
    for (const text of part.value) out.push({ op, text })
  }
  return out
}

const changed = (lines: DiffLine[]) => lines.some((l) => l.op !== 'same')

const SORT: Record<ItemKind, number> = { record: 0, forecast: 1, projection: 2, template: 3, other: 4 }
const byKind = (a: string, b: string) => SORT[kindOf(a)] - SORT[kindOf(b)] || a.localeCompare(b)

/**
 * The document for a merge: every item it adds, changes or deletes, as one
 * text with additions and deletions marked; then a note for each item kept
 * because this copy is newer. Identical items are only counted.
 * `local` and `incoming` are parsed items by id (missing = not there).
 */
export function buildReview(plan: MergePlan, local: Record<string, unknown>, incoming: Record<string, unknown>): Review {
  const counts = { add: 0, edit: 0, delete: 0, kept: 0, same: 0 }
  const blocks: { id: string; lines: DiffLine[] }[] = []

  for (const f of plan.write) {
    const lines = diffItem(f.id, local[f.id], incoming[f.id])
    if (local[f.id] === undefined) counts.add++
    else if (changed(lines)) counts.edit++
    else {
      counts.same++
      continue
    }
    blocks.push({ id: f.id, lines })
  }
  for (const r of plan.remove) {
    counts.delete++
    blocks.push({ id: r.id, lines: diffItem(r.id, local[r.id], undefined) })
  }
  blocks.sort((x, y) => byKind(x.id, y.id))

  const notes: DiffLine[] = []
  for (const id of [...plan.kept].sort(byKind)) {
    if (local[id] !== undefined && incoming[id] !== undefined && !changed(diffItem(id, local[id], incoming[id]))) {
      counts.same++
      continue
    }
    counts.kept++
    const head = itemLines(id, local[id] ?? incoming[id])[0].replace(/: \{$/, '')
    notes.push({ op: 'note', text: `// kept yours: ${head} (${local[id] === undefined ? 'you deleted it more recently' : 'yours changed more recently'})` })
  }

  const lines: DiffLine[] = []
  for (const b of blocks) {
    if (lines.length) lines.push({ op: 'same', text: '' })
    lines.push(...b.lines)
  }
  if (notes.length) {
    if (lines.length) lines.push({ op: 'same', text: '' })
    lines.push(...notes)
  }
  return { lines, counts }
}
