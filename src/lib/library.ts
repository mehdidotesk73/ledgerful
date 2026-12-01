// The projection library: projections are their own objects (stored as
// items/<id>.json), and each forecast picks the ones it adds up, by id
// (`itemIds`), one by one. In memory a forecast also carries `items`: its
// projections filled in from the library, in the library's order, so the
// forecast maths (finance.ts project) and the charts work on it as before.
//
// Older forecasts (schema ≤ 4) held their projections inside them; they're
// split into the library once, with identical projections from different
// forecasts becoming one (splitForecasts).
import type { ProjectionFile, ProjectionItem } from './finance'

/** A projection's file: the projection plus its place in the library. */
export type ProjectionItemFile = ProjectionItem & { schema: 1; order: number }

/** What a forecast's file holds: no `items` (they live in the library). */
export type StoredForecast = Omit<ProjectionFile, 'items'>

/** Two projections are the same if everything but the id matches. */
export function itemKey(i: ProjectionItem): string {
  const { id: _id, ...rest } = i
  const sorted = (v: unknown): unknown =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])]))
      : Array.isArray(v)
        ? v.map(sorted)
        : v
  return JSON.stringify(sorted({ ...rest, name: rest.name.trim().toLowerCase() }))
}

/** A forecast with its projections filled in from the library, in library order; ids not (yet) in the library are skipped. */
export function resolveForecast(f: ProjectionFile, library: readonly ProjectionItem[]): ProjectionFile {
  const want = new Set(f.itemIds)
  return { ...f, items: library.filter((i) => want.has(i.id)) }
}

/** The forecast as stored: everything but the filled-in projections. */
export function storedForecast(f: ProjectionFile): StoredForecast {
  const { items: _items, ...rest } = f
  return { ...rest, itemIds: [...new Set(rest.itemIds)] }
}

/**
 * Move the projections held inside older forecasts into the library. Each
 * projection reuses an identical one already in the library (or met earlier);
 * otherwise it keeps its id unless another projection has it, then gets a new
 * one. Returns the projections to add to the library (in order) and each
 * forecast with `itemIds` set and no embedded items.
 */
export function splitForecasts(
  forecasts: readonly ProjectionFile[],
  library: readonly ProjectionItem[],
  newId: () => string,
): { added: ProjectionItem[]; forecasts: ProjectionFile[] } {
  const byKey = new Map(library.map((i) => [itemKey(i), i.id]))
  const usedIds = new Set(library.map((i) => i.id))
  const added: ProjectionItem[] = []
  const out = forecasts.map((f) => {
    const ids: string[] = []
    for (const item of f.items) {
      const key = itemKey(item)
      let id = byKey.get(key)
      if (!id) {
        id = usedIds.has(item.id) ? newId() : item.id
        usedIds.add(id)
        byKey.set(key, id)
        added.push({ ...item, id })
      }
      if (!ids.includes(id)) ids.push(id)
    }
    return { ...f, itemIds: [...f.itemIds.filter((x) => !ids.includes(x)), ...ids], items: [] }
  })
  return { added, forecasts: out }
}

/** Which forecasts use a projection. */
export function usedBy(itemId: string, forecasts: readonly ProjectionFile[]): ProjectionFile[] {
  return forecasts.filter((f) => f.itemIds.includes(itemId))
}

/**
 * Put a projection in exactly these forecasts (adding it to the end of ones
 * that didn't have it, taking it out of the rest). Returns only the forecasts
 * that changed.
 */
export function setMembership(itemId: string, forecastIds: readonly string[], forecasts: readonly ProjectionFile[]): ProjectionFile[] {
  const want = new Set(forecastIds)
  const changed: ProjectionFile[] = []
  for (const f of forecasts) {
    const has = f.itemIds.includes(itemId)
    if (want.has(f.id) && !has) changed.push({ ...f, itemIds: [...f.itemIds, itemId] })
    else if (!want.has(f.id) && has) changed.push({ ...f, itemIds: f.itemIds.filter((x) => x !== itemId) })
  }
  return changed
}
