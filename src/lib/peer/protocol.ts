// What paired devices say to each other over the direct connection.
//
// Each side sends its `state` (per item: when it last changed; delete
// markers). The other works out, with the same rule as Merge (lib/sync.ts:
// the newest change wins), what the sender is missing, and sends just that:
// newer files and newer deletes, then `done`. A state sent with `reply: true`
// also asks for the receiver's own state back, so a local change on one side
// is pushed to the other with one round trip. Records travel only here,
// device to device, never through the mailbox.
import { type SyncState, planMerge } from '../sync'

export type PeerMessage =
  | { t: 'state'; state: SyncState; reply?: boolean }
  | { t: 'file'; id: string; ext: string; text: string; updatedAt: string }
  | { t: 'del'; id: string; deletedAt: string }
  | { t: 'done' }

/**
 * Of my items, which the other side should get: ids of files to send (theirs
 * is older or missing, and not deleted there later) and deletes to send.
 */
export function whatTheyNeed(mine: SyncState, theirs: SyncState): { files: string[]; deleted: { id: string; deletedAt: string }[] } {
  const plan = planMerge(theirs, {
    files: Object.entries(mine.files).map(([id, f]) => ({ id, ext: 'json', text: '', updatedAt: f.updatedAt })),
    deleted: mine.deleted,
  })
  return { files: plan.write.map((f) => f.id), deleted: [...plan.remove, ...plan.mark] }
}

export function isPeerMessage(v: unknown): v is PeerMessage {
  if (!v || typeof v !== 'object') return false
  const m = v as Record<string, unknown>
  switch (m.t) {
    case 'state':
      return !!m.state && typeof m.state === 'object'
    case 'file':
      return typeof m.id === 'string' && typeof m.text === 'string' && typeof m.updatedAt === 'string'
    case 'del':
      return typeof m.id === 'string' && typeof m.deletedAt === 'string'
    case 'done':
      return true
    default:
      return false
  }
}
