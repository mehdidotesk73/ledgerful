// App state: the stored files, and everything computed from them.
//
//   records/<YYYY-MM-DD>.json  one BalanceRecord per date (a same-day save is a new revision)
//   projections/<id>.json      one forecast (ProjectionFile): its name, start lines, days ahead and
//                              the ids of the projections it adds up (schema 5)
//   items/<id>.json            one projection of the library (lib/library.ts), picked by forecasts
//   template.json              TemplateFile: the rows every new record starts with
//
// Totals, averages and the projections' futures are computed in the app, never
// stored. Which projection is on screen is a per-device preference (localStorage).

import { computed, ref, shallowRef } from 'vue'
import {
  type BalanceRecord,
  type Every,
  type EveryUnit,
  type PastLink,
  type RateDirection,
  type RecordWindow,
  type ProjectionFile,
  type ProjectionItem,
  type RecordLine,
  type StartLines,
  type TemplateFile,
  type TemplateLine,
  LEFT_SOURCE,
  MAX_HORIZON_DAYS,
  PREVIOUS_DEFAULT_TEMPLATE_IDS,
  defaultProjection,
  defaultTemplate,
  monthlyStart,
  lineNames,
  byAt,
  makeRecord,
  newId,
  project,
  upsertRecord,
} from '../../lib/finance'
import { linkedAmount, resolveLinks } from '../../lib/analysis'
import { type ProjectionItemFile, resolveForecast, setMembership, splitForecasts, storedForecast } from '../../lib/library'
import { isFormula } from '../../lib/formula'
import { knownCategories, normalizeItems } from '../../lib/itemize'
import { type LegacyItem, type LegacyRecurring, type RateStart, type RecurringValue, everydayItem, freezeItems } from '../../lib/legacy'
import { atKey, isISODate, isLocalDateTime, localFromISO, roundMoney, today } from '../../lib/money'
import { type ImportResult, Store, getStore, init } from '../../lib/storage/store'
import { type IncomingFile, type SyncState, planMerge } from '../../lib/sync'
import { type Review, buildReview } from '../../lib/review'
import { logDebug } from '../../debug'

export const TEMPLATE_ID = 'template'
export const projectionId = (id: string) => `projections/${id}`
const PROJECTIONS_PREFIX = 'projections/'
/** The projection library: one file per projection, picked by forecasts. */
export const itemFileId = (id: string) => `items/${id}`
const ITEMS_PREFIX = 'items/'
/** v0.3–v0.5: one projection in a single file. */
const LEGACY_PROJECTION_ID = 'projection'
/** v0.2: projection items, template and horizon together. */
const LEGACY_SETTINGS_ID = 'settings'
/** records/2026-11-26T14-05-33: one file per balance sheet, so a day can have several. */
export const recordId = (at: string) => `records/${atKey(at)}`

/** The forecasts as stored (itemIds; items empty). */
const forecastFiles = shallowRef<ProjectionFile[]>([])
/** The projection library, in its order. */
const library = shallowRef<ProjectionItem[]>([])
/** The forecasts with their projections filled in from the library, A–Z. */
const projections = computed<ProjectionFile[]>(() =>
  forecastFiles.value.map((f) => resolveForecast(f, library.value)).sort((a, b) => a.name.localeCompare(b.name)),
)
const template = shallowRef<TemplateFile>(defaultTemplate())
const records = shallowRef<BalanceRecord[]>([])
const loaded = ref(false)
const loadError = ref('')

const SELECTED_KEY = 'pocket-master:projection'
function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const selectedId = ref<string>(readPref(SELECTED_KEY) ?? 'everything')
function selectProjection(id: string) {
  selectedId.value = id
  try {
    localStorage.setItem(SELECTED_KEY, id)
  } catch {
    /* private mode */
  }
}

// ---------------------------------------------------------------- normalizing (and migrating old shapes)

const num = (v: unknown, d = 0) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v
    : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))
      ? Number(v)
      : d
const clampShare = (v: unknown) => Math.min(100, Math.max(0, num(v, 100)))
const clampDay = (v: unknown) => Math.min(31, Math.max(1, Math.round(num(v, 1))))
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d)
const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((x) => x && typeof x === 'object') : [])
const safeId = (v: unknown) => (str(v).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || newId())

// Old records gave every line a kind and kept amounts positive; old projection
// items had dir 'in' | 'out' with a positive amount.
const LEGACY_POSITIVE = ['account', 'receiving']
const LEGACY_KINDS = ['account', 'receiving', 'card', 'bill', 'paying']

function legacySigned(l: Record<string, unknown>): number {
  const kind = String(l.kind)
  if (kind === 'card') return -roundMoney((Math.abs(num(l.total ?? l.amount)) * clampShare(l.share)) / 100)
  const v = Math.abs(num(l.amount))
  return LEGACY_POSITIVE.includes(kind) ? v : -v
}

/** Signed amount from either `{ amount: signed }` or the old `{ dir, amount: positive }`. */
const signedAmount = (x: Record<string, unknown>) =>
  x.dir === 'in' || x.dir === 'out' ? (x.dir === 'in' ? 1 : -1) * Math.abs(roundMoney(num(x.amount))) : roundMoney(num(x.amount))

/** A record window from the current shape, or the older `range` / `from`/`to` fields. */
function normalizeWindow(w: unknown, legacy: Record<string, unknown> = {}): RecordWindow {
  const r = (w ?? legacy.range ?? {}) as Record<string, unknown>
  if (r.mode === 'last') return { mode: 'last', days: Math.max(1, Math.round(num(r.days, 90))) }
  if (r.mode === 'lastRecords') return { mode: 'lastRecords', count: Math.max(1, Math.round(num(r.count, 6))) }
  if (r.mode === 'between' || (!w && !legacy.range && (isISODate(legacy.from) || isISODate(legacy.to)))) {
    const from = r.mode ? r.from : legacy.from
    const to = r.mode ? r.to : legacy.to
    const out: RecordWindow = { mode: 'between' }
    if (isISODate(from)) out.from = from
    if (isISODate(to)) out.to = to
    return out
  }
  return { mode: 'all' }
}

const UNITS: EveryUnit[] = ['day', 'week', 'month', 'year']
function normalizeEvery(v: unknown): Every {
  const e = (v ?? {}) as Record<string, unknown>
  return { n: Math.max(1, Math.min(999, Math.round(num(e.n, 1)))), unit: UNITS.includes(e.unit as EveryUnit) ? (e.unit as EveryUnit) : 'month' }
}

const monthlyFixed = (id: string, name: string, amount: number, day: number, inRecord = false): LegacyRecurring => ({
  kind: 'recurring',
  id,
  name,
  value: { mode: 'fixed', amount: roundMoney(amount) },
  every: { n: 1, unit: 'month' },
  start: monthlyStart(day),
  inRecord,
})

/**
 * One projection from any shape the app has written:
 *   v0.8+   recurring { value, every, start } / oneTime
 *   v0.6–7  recurring { amount, day } / oneTime / averaged { mode, range } / extrapolate
 *   v0.2–5  recurring/oneTime with dir in|out, averaged with from/to and "set it myself" (manual)
 * Extrapolate-to-month-end projections are dropped (that type was retired).
 */
/** `target` only when the file set one (absent = the default line; see targetOf). */
const target = (x: Record<string, unknown>): { target?: string } => (typeof x.target === 'string' ? { target: x.target.trim() } : {})

/** A rate's start point, only when it's a usable one (rates only). */
function rateStart(v: Record<string, unknown>): { from?: RateStart } {
  const f = v.from as Record<string, unknown> | undefined
  if (v.mode !== 'rate' || !f || typeof f !== 'object') return {}
  const amount = roundMoney(num(f.amount))
  if (isISODate(f.date)) return { from: { amount, date: f.date } }
  if (f.day != null) return { from: { amount, day: clampDay(f.day) } }
  return {}
}

const DIRECTIONS: RateDirection[] = ['both', 'rising', 'falling']
/** A projection's link to Past, or nothing if it isn't a usable one. */
function normalizeLink(v: unknown): { link?: PastLink } {
  const l = v as Record<string, unknown> | undefined
  if (!l || typeof l !== 'object') return {}
  const lines = Array.isArray(l.lines) ? l.lines.filter((n): n is string => typeof n === 'string') : typeof l.line === 'string' ? [l.line] : []
  if (!lines.length) return {}
  const window = normalizeWindow(l.window)
  if (l.measure === 'average') return { link: { measure: 'average', lines, window } }
  if (l.measure === 'rate') return { link: { measure: 'rate', lines, window, direction: DIRECTIONS.includes(l.direction as RateDirection) ? (l.direction as RateDirection) : 'both' } }
  return {}
}

/** One item of a current (schema 4) forecast: kept as it is, link included. */
function normalizeCurrentItem(x: Record<string, unknown>): ProjectionItem[] {
  const id = str(x.id) || newId()
  const name = str(x.name)
  const amount = roundMoney(num(x.amount))
  if (x.kind === 'oneTime') return isISODate(x.date) ? [{ kind: 'oneTime', id, name, amount, date: x.date }] : []
  if (x.kind !== 'recurring') return []
  const start = isISODate(x.start) ? x.start : monthlyStart(1)
  // An end date only counts if it's on or after the start.
  const end = isISODate(x.end) && x.end >= start ? { end: x.end } : {}
  return [{ kind: 'recurring', id, name, amount, every: normalizeEvery(x.every), start, ...end, ...normalizeLink(x.link) }]
}

/**
 * Read one item of any stored shape into the old (legacy) form; normalizeProjection
 * then freezes it into a plain amount (freezeItems).
 */
function normalizeItem(x: Record<string, unknown>, kindHint?: string): LegacyItem[] {
  const kind = (x.kind as string) ?? kindHint
  const id = str(x.id) || newId()
  const name = str(x.name)
  switch (kind) {
    case 'recurring': {
      if (x.value && typeof x.value === 'object') {
        const v = x.value as Record<string, unknown>
        const value: RecurringValue =
          v.mode === 'average' || v.mode === 'rate'
            ? { mode: v.mode, source: str(v.source, LEFT_SOURCE), window: normalizeWindow(v.window), ...rateStart(v) }
            : { mode: 'fixed', amount: roundMoney(num(v.amount)) }
        return [
          {
            kind,
            id,
            name,
            ...target(x),
            value,
            every: normalizeEvery(x.every),
            start: isISODate(x.start) ? x.start : monthlyStart(1),
            inRecord: value.mode === 'fixed' && Boolean(x.inRecord),
          },
        ]
      }
      // v0.15+: a plain amount with every / start
      if (x.every && typeof x.every === 'object') {
        return [{ kind, id, name, value: { mode: 'fixed', amount: roundMoney(num(x.amount)) }, every: normalizeEvery(x.every), start: isISODate(x.start) ? x.start : monthlyStart(1), inRecord: false }]
      }
      return [monthlyFixed(id, name, signedAmount(x), clampDay(x.day), Boolean(x.inRecord ?? x.covered))]
    }
    case 'oneTime':
      return isISODate(x.date) ? [{ kind, id, name, ...target(x), amount: signedAmount(x), date: x.date }] : []
    case 'averaged': {
      // "Set it myself" figures (v0.3–v0.5) became plain monthly amounts.
      if (x.manual != null && x.manual !== '') {
        return [monthlyFixed(id, name || 'Monthly amount', num(x.manual), x.mode === 'amount' ? clampDay(x.day) : 1)]
      }
      const window = normalizeWindow(null, x)
      const source = str(x.source, LEFT_SOURCE)
      if (x.mode === 'amount') {
        return [{ kind: 'recurring', id, name, value: { mode: 'average', source, window }, every: { n: 1, unit: 'month' }, start: monthlyStart(clampDay(x.day)), inRecord: false }]
      }
      return [{ ...everydayItem(), id, name, value: { mode: 'rate', source, window } }]
    }
    case 'extrapolate':
      logDebug(`Dropped “${name || 'month-end'}”: extrapolate-to-month-end projections were retired`, 'warn')
      return []
  }
  return []
}

function normalizeStart(v: unknown): StartLines {
  const s = (v ?? {}) as Record<string, unknown>
  if (s.mode === 'lines' && Array.isArray(s.names)) {
    return { mode: 'lines', names: (s.names as unknown[]).filter((n): n is string => typeof n === 'string') }
  }
  return { mode: 'all' }
}

/**
 * Accepts a current projection file, any older one (computed values, target
 * lines, the v0.3–v0.5 single projection file, the v0.2 combined settings
 * file, the prototype's settings) and returns a current ProjectionFile of plain
 * amounts. Values that were worked out from records are frozen at what they
 * come to with `recs` (by default the records loaded now); ones that come to
 * $0 are dropped. Both are logged.
 */
export function normalizeProjection(
  raw: unknown,
  fallback: { id?: string; name?: string; horizonDays?: number } = {},
  recs: BalanceRecord[] = records.value,
): ProjectionFile {
  const r = (raw ?? {}) as Record<string, unknown>
  // Picks projections from the library (`itemIds`). Stored as schema 4 with an empty `items` (see forecastFile).
  if (r.schema === 5 || Array.isArray(r.itemIds)) {
    const { items: _old, ...base } = readLegacyProjection({ ...r, items: [] }, fallback)
    const itemIds = Array.isArray(r.itemIds) ? [...new Set(r.itemIds.filter((x): x is string => typeof x === 'string' && !!x).map(safeId))] : []
    // Anything still held inside (shouldn't be) is split into the library on load, like an older forecast.
    return { ...base, schema: 5, itemIds, items: arr(r.items).flatMap(normalizeCurrentItem) }
  }
  // Schema ≤ 4 held its projections inside: they come back in `items`, and loading moves them to the library.
  if (r.schema === 4 && Array.isArray(r.items)) {
    const { items: _old, ...base } = readLegacyProjection({ ...r, items: [] }, fallback)
    return { ...base, schema: 5, itemIds: [], items: arr(r.items).flatMap(normalizeCurrentItem) }
  }
  const p = readLegacyProjection(r, fallback)
  const { items, frozen } = freezeItems(p.items, recs, p.start)
  const dropped = new Set(frozen.filter((f) => f.amount === 0).map((f) => f.id))
  const kept = items.filter((it) => !dropped.has(it.id))
  for (const f of frozen) {
    logDebug(f.amount ? `“${f.name}” is now a fixed ${f.amount} each time (it was worked out from records)` : `Dropped “${f.name}”: it was worked out from records and came to $0`, 'warn')
  }
  return { ...p, schema: 5, itemIds: [], items: kept }
}

/** A projection file of the library; null if it isn't one. */
export function normalizeLibraryItem(raw: unknown, id?: string): (ProjectionItem & { order: number }) | null {
  const r = (raw ?? {}) as Record<string, unknown>
  const [item] = normalizeCurrentItem({ ...r, id: id ?? r.id })
  return item ? { ...item, order: num(r.order, 0) } : null
}
/**
 * A forecast as written to its file: schema 4 with an empty `items`, plus `itemIds`. An older build
 * reads that as a forecast with no projections and leaves the file alone; it would rewrite a
 * schema it doesn't know (with a made-up default projection). This build tells the two apart by `itemIds`.
 */
const forecastFile = (f: ProjectionFile) => ({ ...storedForecast(f), schema: 4, items: [] })
const itemFile = (item: ProjectionItem, order: number): ProjectionItemFile => ({ ...stripOrder(item), schema: 1, order })
const stripOrder = (i: ProjectionItem & { order?: number }): ProjectionItem => {
  const { order: _o, ...rest } = i
  return rest as ProjectionItem
}

function readLegacyProjection(r: Record<string, unknown>, fallback: { id?: string; name?: string; horizonDays?: number }) {
  const horizonDays = Math.min(MAX_HORIZON_DAYS, Math.max(1, Math.round(num(r.horizonDays ?? r.horizon, fallback.horizonDays ?? 90))))
  const base = {
    id: r.id ? safeId(r.id) : (fallback.id ?? newId()),
    name: str(r.name) || fallback.name || 'Everything',
    start: normalizeStart(r.start),
    horizonDays,
    ...(r.onPresent === true ? { onPresent: true } : {}),
  }
  if (Array.isArray(r.items)) return { ...base, items: arr(r.items).flatMap((x) => normalizeItem(x)) }

  // Older shapes: separate lists.
  const items: LegacyItem[] = [
    ...arr(r.recurring).flatMap((x) => normalizeItem(x, 'recurring')),
    ...arr(r.oneTime).flatMap((x) => normalizeItem(x, 'oneTime')),
  ]
  if (Array.isArray(r.averaged)) {
    items.push(...arr(r.averaged).flatMap((x) => normalizeItem(x, 'averaged')))
  } else {
    // v0.2 `everyday` (or the prototype's `variable`): auto → an averaged item; a fixed figure → a monthly item.
    const ev = (r.everyday ?? r.variable) as Record<string, unknown> | undefined
    if (ev?.mode === 'manual') {
      items.push(monthlyFixed('everyday', 'Everyday spending', -Math.abs(num(ev.monthly)), 1))
    } else {
      items.push(everydayItem())
    }
  }
  return { ...base, items }
}

export function normalizeTemplate(raw: unknown): TemplateFile {
  const r = (raw ?? {}) as Record<string, unknown>
  let rows: TemplateLine[]
  if (Array.isArray(r.rows) || Array.isArray(r.template)) {
    rows = arr(r.rows ?? r.template).map((t) => {
      const amount = t.amount == null || t.amount === '' ? undefined : roundMoney(num(t.amount))
      const row: TemplateLine = {
        id: str(t.id) || newId(),
        name: str(t.name),
        negative: amount != null && amount !== 0 ? amount < 0 : Boolean(t.negative),
      }
      if (amount != null) row.amount = amount
      return row
    })
  } else if (Array.isArray(r.lines)) {
    // first app version: Setup lines with kinds
    rows = arr(r.lines)
      .filter((l) => LEGACY_KINDS.includes(String(l.kind)))
      .map((l) => ({ id: str(l.id) || newId(), name: str(l.name, 'Unnamed'), negative: !LEGACY_POSITIVE.includes(String(l.kind)) }))
  } else {
    rows = defaultTemplate().rows
  }
  return { schema: 1, rows }
}

/** True for a template that is still exactly the pre-v0.6.2 default (same rows, no amounts). */
export function isPreviousDefault(t: TemplateFile): boolean {
  return (
    t.rows.length === PREVIOUS_DEFAULT_TEMPLATE_IDS.length &&
    t.rows.every((r, i) => r.id === PREVIOUS_DEFAULT_TEMPLATE_IDS[i] && r.amount == null)
  )
}

/**
 * A record's moment. Records from before v0.7 have only a date: they take the
 * local time they were saved at when that falls on the same day, else noon.
 */
function recordAt(r: Record<string, unknown>): string | null {
  if (isLocalDateTime(r.at)) return r.at
  if (!isISODate(r.date)) return null
  const saved = typeof r.savedAt === 'string' ? localFromISO(r.savedAt) : null
  return saved && saved.startsWith(r.date) ? saved : `${r.date}T12:00:00`
}

export function normalizeRecord(raw: unknown): BalanceRecord | null {
  const r = (raw ?? {}) as Record<string, unknown>
  const at = recordAt(r)
  if (!at || !Array.isArray(r.lines)) return null
  const lines: RecordLine[] = arr(r.lines).map((l) => {
    const line: RecordLine = {
      id: str(l.id) || newId(),
      name: str(l.name, 'Unnamed'),
      amount: 'kind' in l ? legacySigned(l) : roundMoney(num(l.amount)),
    }
    // A formula is kept as typed; the stored amount stays the truth for totals.
    if (typeof l.formula === 'string' && isFormula(l.formula)) line.formula = l.formula.trim()
    // A breakdown by category: optional, so no schema bump (older builds just ignore it).
    const items = normalizeItems(l.items, newId)
    if (items) line.items = items
    return line
  })
  // Totals are recomputed rather than trusted.
  return makeRecord(at, lines, str(r.savedAt) || new Date().toISOString())
}

// ---------------------------------------------------------------- load

/**
 * The change time given to anything the app creates by itself (the starting
 * forecast, the default template): the oldest possible, so a merge or a sync
 * never lets a fresh device's defaults replace real data from another.
 */
export const DEFAULT_TIME = '1970-01-01T00:00:00.000Z'

async function loadFrom(store: Store) {
  const readSafe = (id: string) =>
    store.readJSON<unknown>(id).catch((e) => {
      logDebug(`${id} unreadable: ${(e as Error).message}`, 'error')
      return null
    })
  const legacyHorizon = num(readPref('horizonDays'), 90)
  const hasProjections = () => store.list(PROJECTIONS_PREFIX).length > 0

  // Records first: converting old projections freezes their values against them.
  const recs: BalanceRecord[] = []
  for (const m of store.list('records/')) {
    try {
      const rec = normalizeRecord(await store.readJSON(m.id))
      if (!rec) {
        logDebug(`Skipped malformed record ${m.id}`, 'warn')
        continue
      }
      // Pre-v0.7 files are named by date only: rename to the date-time name.
      if (m.id !== recordId(rec.at)) {
        if (!store.has(recordId(rec.at))) await store.writeJSON(recordId(rec.at), rec, { updatedAt: m.updatedAt })
        await store.remove(m.id, { marker: false })
      }
      recs.push(rec)
    } catch (e) {
      logDebug(`Couldn’t read ${m.id}: ${(e as Error).message}`, 'error')
    }
  }
  records.value = recs.sort(byAt)

  // v0.2 → split the combined settings file.
  if (store.has(LEGACY_SETTINGS_ID)) {
    const legacy = await readSafe(LEGACY_SETTINGS_ID)
    if (legacy) {
      if (!hasProjections() && !store.has(LEGACY_PROJECTION_ID)) {
        const p = normalizeProjection(legacy, { id: 'everything', horizonDays: legacyHorizon })
        await store.writeJSON(projectionId(p.id), { ...p, schema: 4 }) // split into the library below
      }
      if (!store.has(TEMPLATE_ID)) await store.writeJSON(TEMPLATE_ID, normalizeTemplate(legacy))
      await store.remove(LEGACY_SETTINGS_ID, { marker: false })
      logDebug('Split settings into projections/ and template.json')
    }
  }
  // v0.3–v0.5 → the single projection file becomes the first of the projections.
  if (store.has(LEGACY_PROJECTION_ID)) {
    const legacy = await readSafe(LEGACY_PROJECTION_ID)
    if (legacy && !hasProjections()) {
      const p = normalizeProjection(legacy, { id: 'everything', horizonDays: legacyHorizon })
      await store.writeJSON(projectionId(p.id), { ...p, schema: 4 }) // split into the library below
    }
    await store.remove(LEGACY_PROJECTION_ID, { marker: false })
    logDebug('Moved projection.json into projections/')
  }

  // The projection library.
  const lib: (ProjectionItem & { order: number })[] = []
  for (const m of store.list(ITEMS_PREFIX)) {
    const item = normalizeLibraryItem(await readSafe(m.id), m.id.slice(ITEMS_PREFIX.length))
    if (item) lib.push(item)
  }
  lib.sort((a, b) => a.order - b.order)
  const libItems = lib.map(stripOrder)

  // Forecasts. Older ones (schema ≤ 4) hold their projections inside: those move to the library,
  // identical ones across forecasts becoming one, and the forecast keeps their ids.
  const list: ProjectionFile[] = []
  const old: { f: ProjectionFile; updatedAt: string }[] = []
  for (const m of store.list(PROJECTIONS_PREFIX)) {
    const raw = await readSafe(m.id)
    if (!raw) continue
    const p = normalizeProjection(raw, { id: m.id.slice(PROJECTIONS_PREFIX.length) })
    // Older forecasts (no itemIds) hold their projections: split them into the library.
    if (p.items.length || !Array.isArray((raw as { itemIds?: unknown }).itemIds)) old.push({ f: p, updatedAt: m.updatedAt })
    else list.push(p)
  }
  if (old.length) {
    const { added, forecasts } = splitForecasts(old.map((o) => o.f), libItems, newId)
    for (const [i, item] of added.entries()) {
      const at = old.find((o) => o.f.items.some((x) => x.id === item.id))?.updatedAt ?? old[0].updatedAt
      await store.writeJSON(itemFileId(item.id), itemFile(item, libItems.length + i), { updatedAt: at })
    }
    libItems.push(...added)
    for (const [i, f] of forecasts.entries()) {
      await store.writeJSON(projectionId(f.id), forecastFile(f), { updatedAt: old[i].updatedAt })
      list.push(f)
    }
    logDebug(`Moved ${added.length} projection(s) from ${old.length} forecast(s) into the projection library`)
  }
  // No forecast is fine: the app runs on records alone (Future offers New; Present shows the records).
  library.value = libItems
  forecastFiles.value = list
  if (list.length && !list.some((p) => p.id === selectedId.value)) selectProjection([...list].sort((a, b) => a.name.localeCompare(b.name))[0].id)

  const rawTemplate = await readSafe(TEMPLATE_ID)
  template.value = rawTemplate == null ? defaultTemplate() : normalizeTemplate(rawTemplate)
  if (isPreviousDefault(template.value)) {
    // Never customised: move it to the current default rows.
    template.value = defaultTemplate()
    await store.writeJSON(TEMPLATE_ID, template.value, { updatedAt: DEFAULT_TIME })
    logDebug('Updated the record template to the new default rows')
  }
  if (!store.has(TEMPLATE_ID)) await store.writeJSON(TEMPLATE_ID, template.value, { updatedAt: DEFAULT_TIME })

}

/** Re-read everything from the store (after device sync wrote changes). */
export async function reloadTracker(): Promise<void> {
  await loadFrom(getStore())
}

let loading: Promise<void> | null = null
export function loadTracker(): Promise<void> {
  if (loading) return loading
  loading = (async () => {
    try {
      await loadFrom(await init())
    } catch (e) {
      loadError.value = (e as Error).message
      logDebug(`Load failed: ${(e as Error).message}`, 'error')
    } finally {
      loaded.value = true
    }
  })()
  return loading
}

// ---------------------------------------------------------------- writes

/**
 * Save a balance sheet taken at `at`. When editing, `replacing` is the record's
 * original moment: if the time was changed, the old file goes.
 */
async function saveRecord(at: string, lines: RecordLine[], replacing?: string) {
  const rec = makeRecord(at, lines)
  let list = upsertRecord(records.value, rec)
  if (replacing && replacing !== at) list = list.filter((r) => r.at !== replacing)
  records.value = list
  await getStore().writeJSON(recordId(at), rec)
  if (replacing && replacing !== at) await getStore().remove(recordId(replacing))
}

async function deleteRecord(at: string) {
  records.value = records.value.filter((r) => r.at !== at)
  await getStore().remove(recordId(at))
}

/** Create or replace a forecast (its name, start lines, days ahead and which projections it picks). */
async function saveProjection(next: ProjectionFile) {
  const p = normalizeProjection(storedForecast(next), { id: next.id })
  forecastFiles.value = [...forecastFiles.value.filter((x) => x.id !== p.id), p]
  await getStore().writeJSON(projectionId(p.id), forecastFile(p))
  // Only one forecast is on Present: picking this one takes it off the others.
  if (p.onPresent) {
    for (const other of forecastFiles.value.filter((x) => x.id !== p.id && x.onPresent)) {
      const { onPresent: _off, ...rest } = other
      await saveProjection(rest as ProjectionFile)
    }
  }
}

/** A new forecast, empty or picking the same projections as another; selected straight away. */
async function createProjection(name: string, copyOf?: ProjectionFile): Promise<ProjectionFile> {
  const base = copyOf ? (JSON.parse(JSON.stringify(copyOf)) as ProjectionFile) : defaultProjection()
  const p: ProjectionFile = { ...base, id: newId(), name: name.trim() || 'New forecast' }
  await saveProjection(p)
  selectProjection(p.id)
  return p
}

async function deleteProjection(id: string) {
  forecastFiles.value = forecastFiles.value.filter((p) => p.id !== id)
  if (selectedId.value === id) selectProjection(projections.value[0]?.id ?? '')
  await getStore().remove(projectionId(id))
}

// ---- the projection library

/**
 * Create or change a projection of the library. With `forecastIds`, it's put in
 * exactly those forecasts (and taken out of the others).
 */
async function saveItem(item: ProjectionItem, forecastIds?: readonly string[]) {
  const store = getStore()
  // A linked projection is stored with its amount as it is now (worked out again whenever it's shown).
  const it = item.kind === 'recurring' && item.link ? { ...item, amount: linkedAmount(item, records.value) } : item
  const at = library.value.findIndex((x) => x.id === it.id)
  const next = [...library.value]
  if (at >= 0) next[at] = it
  else next.push(it)
  library.value = next
  await store.writeJSON(itemFileId(it.id), itemFile(it, at >= 0 ? at : next.length - 1))
  if (forecastIds) for (const f of setMembership(it.id, forecastIds, forecastFiles.value)) await saveProjection(f)
}

/** Delete a projection from the library and from every forecast that picks it. */
async function deleteItem(id: string) {
  for (const f of setMembership(id, [], forecastFiles.value)) await saveProjection(f)
  library.value = library.value.filter((x) => x.id !== id)
  await getStore().remove(itemFileId(id))
}

/** The library in a new order (also the order in each forecast's chart and list). */
async function reorderItems(ids: readonly string[]) {
  const byId = new Map(library.value.map((i) => [i.id, i]))
  const next = ids.map((id) => byId.get(id)).filter((i): i is ProjectionItem => !!i)
  for (const i of library.value) if (!ids.includes(i.id)) next.push(i)
  const before = library.value.map((i) => i.id)
  library.value = next
  for (const [n, item] of next.entries()) if (before[n] !== item.id) await getStore().writeJSON(itemFileId(item.id), itemFile(item, n))
}

/** Save rows as the template every new record starts from. */
async function saveTemplate(rows: TemplateLine[]) {
  template.value = normalizeTemplate({ rows })
  await getStore().writeJSON(TEMPLATE_ID, template.value)
}

// ---------------------------------------------------------------- import / export

export type ImportBundle = {
  kind: 'zip' | 'json' | 'prototype'
  /** Each file may carry when it last changed (format 3 / zip); without one it counts as changed now. */
  files: IncomingFile[]
  /** Delete markers: id → when it was deleted (format 3 / zip). */
  deleted: Record<string, string>
  /** Records deleted in the copy this came from. */
  deletedCount: number
  recordCount: number
  /** Forecast files (projections/<id>.json). */
  forecastCount: number
  /** Projections inside those forecasts. */
  projectionCount: number
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "33 records, 1 forecast with 6 projections and a template" — what an import holds. */
export function describeBundle(b: ImportBundle): string {
  const parts = [plural(b.recordCount, 'record')]
  if (b.forecastCount) parts.push(`${plural(b.forecastCount, 'forecast')} with ${plural(b.projectionCount, 'projection')}`)
  if (b.deletedCount) parts.push(`${plural(b.deletedCount, 'deleted record')}`)
  const tail = b.files.some((f) => f.id === TEMPLATE_ID) ? ' and a template' : ''
  return parts.join(', ') + tail
}

/** Identifies the clipboard / JSON export format. Bump `format` if its shape changes. */
/** Written into clipboard / JSON exports. Older exports say 'pocket-master' (the app's first name); both import. */
export const TRANSFER_APP = 'ledgerful'
export const TRANSFER_APPS = [TRANSFER_APP, 'pocket-master']
/**
 * 3 adds `updated` (id → last change) and `deleted` (id → when), for merging item by item.
 * 4: projections are a library (`items`), and each forecast in `projections` lists the ones it picks (`itemIds`).
 */
export const TRANSFER_FORMAT = 4
/** Clipboard copies above this size are refused (use the zip): big pastes stall phones. */
export const CLIPBOARD_LIMIT_BYTES = 500 * 1024

/**
 * Everything as one readable JSON document: the same data as the files,
 * `records` newest first. This is what Copy to clipboard puts on the clipboard.
 */
export function buildTransferJSON(
  ps: ProjectionFile[],
  t: TemplateFile,
  recs: BalanceRecord[],
  sync: SyncState = { files: {}, deleted: {} },
  lib: ProjectionItem[] = [],
): string {
  const updated: Record<string, string> = {}
  for (const [id, f] of Object.entries(sync.files)) updated[id] = f.updatedAt
  const doc = {
    app: TRANSFER_APP,
    format: TRANSFER_FORMAT,
    exportedAt: new Date().toISOString(),
    /** The forecasts: each lists the projections it picks (`itemIds`). */
    projections: ps.map(storedForecast),
    /** The projection library, in its order. */
    items: lib.map((i, n) => itemFile(i, n)),
    template: t,
    records: [...recs].sort((a, b) => byAt(b, a)),
    /** When each item (by file id) last changed, and what was deleted when: Merge keeps the newest. */
    updated,
    deleted: sync.deleted,
  }
  return JSON.stringify(doc, null, 1)
}

const bundle = (kind: ImportBundle['kind'], files: ImportBundle['files'], deleted: Record<string, string> = {}): ImportBundle => ({
  kind,
  files,
  deleted,
  deletedCount: Object.keys(deleted).filter((id) => id.startsWith('records/')).length,
  recordCount: files.filter((f) => f.id.startsWith('records/')).length,
  forecastCount: files.filter((f) => f.id.startsWith(PROJECTIONS_PREFIX)).length,
  // Library files, plus projections still held inside older forecasts.
  projectionCount: files.filter((f) => f.id.startsWith(ITEMS_PREFIX)).length + files
    .filter((f) => f.id.startsWith(PROJECTIONS_PREFIX))
    .reduce((n, f) => {
      try {
        const items = (JSON.parse(f.text) as { items?: unknown }).items
        return n + (Array.isArray(items) ? items.length : 0)
      } catch {
        return n
      }
    }, 0),
})

/**
 * Parse pasted or uploaded JSON: this app's export (format 1 or 2) or the
 * prototype's `{ settings, records }`. Validates and normalizes without writing.
 */
export function parseImportText(text: string): ImportBundle {
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(text.trim())
  } catch {
    throw new Error('That isn’t valid JSON. Copy the whole export (it starts with { and ends with }) and try again.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('That JSON isn’t an export from this app.')

  const files: ImportBundle['files'] = []
  const add = (id: string, value: unknown) => files.push({ id, ext: 'json', text: JSON.stringify(value) })
  // The import's own records, so old computed projections freeze against them.
  const importedRecs = (Array.isArray(parsed.records) ? parsed.records : []).map((x: unknown) => normalizeRecord(x)).filter((x: BalanceRecord | null): x is BalanceRecord => !!x)
  const freezeWith = importedRecs.length ? importedRecs : records.value
  // A forecast that still holds its projections goes in as schema 4: loading moves them to the library.
  const addProjection = (p: ProjectionFile) =>
    add(projectionId(p.id), p.items.length ? { ...storedForecast(p), schema: 4, items: p.items, itemIds: undefined } : forecastFile(p))
  let kind: ImportBundle['kind']

  if (TRANSFER_APPS.includes(String(parsed.app))) {
    if (num(parsed.format, 0) > TRANSFER_FORMAT) {
      throw new Error('That export was made by a newer version of the app. Tap “Reload latest” first.')
    }
    kind = 'json'
    for (const raw of arr(parsed.projections)) addProjection(normalizeProjection(raw, {}, freezeWith))
    for (const raw of arr(parsed.items)) {
      const item = normalizeLibraryItem(raw)
      if (item) add(itemFileId(item.id), itemFile(item, item.order))
    }
    if (parsed.projection) addProjection(normalizeProjection(parsed.projection, { id: 'everything' }, freezeWith)) // format 1
    if (parsed.template) add(TEMPLATE_ID, normalizeTemplate(parsed.template))
  } else if (parsed.settings || Array.isArray(parsed.records)) {
    kind = 'prototype'
    if (parsed.settings) {
      addProjection(normalizeProjection(parsed.settings, { id: 'everything' }, freezeWith))
      add(TEMPLATE_ID, normalizeTemplate(parsed.settings))
    }
  } else {
    throw new Error('That JSON isn’t an export from this app (no projections, template or records in it).')
  }
  let skipped = 0
  for (const raw of Array.isArray(parsed.records) ? parsed.records : []) {
    const rec = normalizeRecord(raw)
    if (rec) add(recordId(rec.at), rec)
    else skipped++
  }
  if (skipped) logDebug(`Import skipped ${skipped} record(s) without a valid date`, 'warn')
  // Format 3: when each item last changed, and deletes, so Merge keeps the newest.
  const updated = isStringMap(parsed.updated) ? parsed.updated : {}
  const deleted = isStringMap(parsed.deleted) ? parsed.deleted : {}
  for (const f of files) if (updated[f.id]) f.updatedAt = updated[f.id]
  if (!files.length && !Object.keys(deleted).length) throw new Error('That export is empty: no records, projections or template.')
  return bundle(kind, files, deleted)
}

/** Read a .zip backup or a .json export (this app's or the prototype's); validates without writing. */
const isStringMap = (v: unknown): v is Record<string, string> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string')

async function readImport(file: File): Promise<ImportBundle> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b
  if (!isZip) return parseImportText(new TextDecoder().decode(bytes))

  const out: ImportBundle['files'] = []
  const zip = Store.readZip(bytes)
  for (const f of zip.files) {
    // Older backups: the combined settings file, or the single projection file.
    if (f.id === LEGACY_SETTINGS_ID) {
      const parsed = JSON.parse(f.text)
      const p = normalizeProjection(parsed, { id: 'everything' })
      out.push({ id: projectionId(p.id), ext: 'json', text: JSON.stringify({ ...storedForecast(p), schema: 4, items: p.items }) })
      out.push({ id: TEMPLATE_ID, ext: 'json', text: JSON.stringify(normalizeTemplate(parsed)) })
    } else if (f.id === LEGACY_PROJECTION_ID) {
      const p = normalizeProjection(JSON.parse(f.text), { id: 'everything' })
      out.push({ id: projectionId(p.id), ext: 'json', text: JSON.stringify({ ...storedForecast(p), schema: 4, items: p.items }) })
    } else {
      out.push(f)
    }
  }
  // If both a legacy settings and template were present, keep the last template only.
  const dedup = new Map(out.map((f) => [f.id, f]))
  return bundle('zip', [...dedup.values()], zip.deleted)
}

/**
 * What Merge would do with an import, item by item, as a readable diff document
 * (lib/review.ts). Reads only; nothing is written.
 */
async function reviewImport(b: ImportBundle): Promise<Review> {
  const store = getStore()
  const plan = planMerge(store.syncState(), { files: b.files, deleted: b.deleted })
  const parse = (t: string | null) => {
    try {
      return t == null ? undefined : (JSON.parse(t) as unknown)
    } catch {
      return undefined
    }
  }
  const incoming: Record<string, unknown> = {}
  for (const f of b.files) incoming[f.id] = parse(f.text)
  const local: Record<string, unknown> = {}
  const ids = [...plan.write.map((f) => f.id), ...plan.remove.map((r) => r.id), ...plan.kept]
  for (const id of ids) if (store.has(id)) local[id] = parse(await store.read(id))
  return buildReview(plan, local, incoming)
}

/** Write an import (Merge: newest change wins, item by item) and reload; says what changed. */
async function applyImport(b: ImportBundle, mode: 'merge' | 'replace'): Promise<ImportResult> {
  const store = getStore()
  const result = await store.importFiles(b.files, mode, b.deleted)
  await loadFrom(store)
  return result
}

/**
 * Erase everything this device holds: records, forecasts, projections and the
 * record template. No delete markers are left, so a backup imported later (or a
 * device paired again) brings its data back rather than having it erased too.
 * Settings (unit, look) stay.
 */
async function eraseAll(): Promise<void> {
  const store = getStore()
  for (const m of store.list()) await store.remove(m.id, { marker: false })
  await store.flush()
  await loadFrom(store)
}

/** The current data as clipboard JSON, with its size in bytes. */
function exportText(): { text: string; bytes: number } {
  const text = buildTransferJSON(projections.value, template.value, records.value, getStore().syncState(), library.value)
  return { text, bytes: new TextEncoder().encode(text).byteLength }
}

// ---------------------------------------------------------------- derived

const latest = computed(() => records.value[records.value.length - 1] ?? null)
const previous = computed(() => records.value[records.value.length - 2] ?? null)
const recordTimes = computed(() => new Set(records.value.map((r) => r.at)))
/** Categories used in itemizations so far, most used first (suggestions while itemizing). */
const categories = computed(() => knownCategories(records.value))
const knownLines = computed(() => lineNames(records.value))
const selected = computed<ProjectionFile | null>(() => projections.value.find((p) => p.id === selectedId.value) ?? projections.value[0] ?? null)
/** The forecast Present shows: the one marked Show on Present, else "Everything", else the first A–Z; none if there are no forecasts. */
const presentForecast = computed<ProjectionFile | null>(
  () => projections.value.find((p) => p.onPresent) ?? projections.value.find((p) => p.id === 'everything') ?? projections.value[0] ?? null,
)

function projectFor(p: ProjectionFile) {
  return project(resolveLinks(p, records.value), records.value)
}
/** The forecast with its linked projections' amounts worked out from the records now. */
const resolve = (p: ProjectionFile) => resolveLinks(p, records.value)
const currentProjection = computed(() => (selected.value ? projectFor(selected.value) : null))

export function useTracker() {
  return {
    projections,
    library,
    selected,
    presentForecast,
    selectedId,
    template,
    records,
    loaded,
    loadError,
    latest,
    previous,
    recordTimes,
    categories,
    knownLines,
    currentProjection,
    projectFor,
    resolve,
    saveRecord,
    deleteRecord,
    saveProjection,
    createProjection,
    deleteProjection,
    eraseAll,
    selectProjection,
    saveItem,
    deleteItem,
    reorderItems,
    saveTemplate,
    readImport,
    applyImport,
    reviewImport,
    exportText,
  }
}
