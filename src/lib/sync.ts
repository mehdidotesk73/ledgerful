// Merging two copies of the data, item by item: the foundation for importing
// with Merge now, and for syncing devices later.
//
// An item is one stored file (a record, a forecast, the template), known by its
// id. Each side knows, per item, when it last changed (`updatedAt`) and, for
// items it deleted, when (`deleted[id]`: a delete marker). The rule is the same
// for every item: the newest change wins, whether that change was an edit or a
// delete. A delete marker is kept after the file is gone, so a device that
// still has the old copy can't bring it back.
//
// Times are ISO strings (Date#toISOString). An incoming file with no time (an
// old backup, a hand-made import) counts as changed now, so it wins, as Merge
// always did. On an exact tie the local copy stays.

export interface SyncState {
  /** The items that exist, with when each last changed. */
  files: Record<string, { updatedAt: string }>
  /** Items deleted, with when. */
  deleted: Record<string, string>
}

export interface IncomingFile {
  id: string
  ext: string
  text: string
  updatedAt?: string
}

export interface Incoming {
  files: IncomingFile[]
  deleted?: Record<string, string>
}

export interface MergePlan {
  /** Write these (newer than what's here); each keeps its own change time. */
  write: (IncomingFile & { updatedAt: string })[]
  /** Delete these here: their incoming delete is newer than the local copy. */
  remove: { id: string; deletedAt: string }[]
  /** Delete markers to keep for items not here at all (so the delete travels on). */
  mark: { id: string; deletedAt: string }[]
  /** Items left alone because the local copy (or local delete) is as new or newer. */
  kept: string[]
}

const time = (iso: string | undefined): number => {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isFinite(t) ? t : -Infinity
}

/** Decide, item by item, what an incoming copy changes here. Pure: nothing is written. */
export function planMerge(local: SyncState, incoming: Incoming, now = new Date().toISOString()): MergePlan {
  const plan: MergePlan = { write: [], remove: [], mark: [], kept: [] }
  const seen = new Set<string>()

  for (const f of incoming.files) {
    seen.add(f.id)
    const at = f.updatedAt && Number.isFinite(Date.parse(f.updatedAt)) ? f.updatedAt : now
    const mine = local.files[f.id]?.updatedAt ?? local.deleted[f.id]
    if (mine == null || time(at) > time(mine)) plan.write.push({ ...f, updatedAt: at })
    else plan.kept.push(f.id)
  }

  for (const [id, deletedAt] of Object.entries(incoming.deleted ?? {})) {
    if (seen.has(id) || !Number.isFinite(Date.parse(deletedAt))) continue // the file itself came too: it's the newer state
    const file = local.files[id]
    if (file) {
      if (time(deletedAt) > time(file.updatedAt)) plan.remove.push({ id, deletedAt })
      else plan.kept.push(id)
    } else if (time(deletedAt) > time(local.deleted[id])) {
      plan.mark.push({ id, deletedAt })
    }
  }
  return plan
}
