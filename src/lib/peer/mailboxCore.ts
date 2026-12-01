// The handshake mailbox: where two paired devices leave short sealed notes
// ("here's how to reach me") so they can find each other. It's the only part
// of sync that touches a server (a Netlify Function on this site, storing in
// Netlify Blobs). It holds nothing it can read: mailbox names are hashes,
// notes are sealed with keys only the devices have, and notes expire after
// two minutes. Records never pass through it; they go device to device.
//
// This file is the logic with storage plugged in, so the function
// (netlify/functions/mailbox.mts) and the tests share it.

export interface Note {
  from: string
  data: string
  at: number
}

/** Storage the mailbox needs: Netlify Blobs in production, a Map in tests. */
export interface NoteStore {
  list(prefix: string): Promise<string[]>
  get(key: string): Promise<Note | null>
  set(key: string, note: Note): Promise<void>
  delete(key: string): Promise<void>
}

export const NOTE_TTL_MS = 2 * 60_000
export const MAX_NOTE_CHARS = 16_000
export const MAX_NOTES_PER_BOX = 24

const BOX_RE = /^[0-9a-f]{64}$/
const FROM_RE = /^[A-Za-z0-9_-]{1,40}$/

export type MailboxReply = { status: number; body: unknown }

/** Leave a note. */
export async function postNote(store: NoteStore, box: unknown, from: unknown, data: unknown, now = Date.now()): Promise<MailboxReply> {
  if (typeof box !== 'string' || !BOX_RE.test(box)) return { status: 400, body: { error: 'bad box' } }
  if (typeof from !== 'string' || !FROM_RE.test(from)) return { status: 400, body: { error: 'bad sender' } }
  if (typeof data !== 'string' || !data || data.length > MAX_NOTE_CHARS) return { status: 400, body: { error: 'bad note' } }
  const keys = await sweep(store, box, now)
  if (keys.length >= MAX_NOTES_PER_BOX) return { status: 429, body: { error: 'mailbox full' } }
  await store.set(`${box}/${now}-${Math.random().toString(36).slice(2, 10)}`, { from, data, at: now })
  return { status: 200, body: { ok: true } }
}

/** Read the notes in a box that someone else left, newest last. */
export async function readNotes(store: NoteStore, box: unknown, exclude: unknown, now = Date.now()): Promise<MailboxReply> {
  if (typeof box !== 'string' || !BOX_RE.test(box)) return { status: 400, body: { error: 'bad box' } }
  const notes: Note[] = []
  for (const key of await sweep(store, box, now)) {
    const n = await store.get(key)
    if (n && n.from !== exclude) notes.push(n)
  }
  notes.sort((a, b) => a.at - b.at)
  // `now` is the mailbox's clock, so a device can tell a note's age without trusting its own clock.
  return { status: 200, body: { notes, now } }
}

/** Drop expired notes; return the keys still there. */
async function sweep(store: NoteStore, box: string, now: number): Promise<string[]> {
  const live: string[] = []
  for (const key of await store.list(`${box}/`)) {
    const at = Number(key.slice(box.length + 1).split('-')[0])
    if (!Number.isFinite(at) || now - at > NOTE_TTL_MS) await store.delete(key)
    else live.push(key)
  }
  return live
}

/** An in-memory store, for tests and local development. */
export function memoryNoteStore(): NoteStore {
  const m = new Map<string, Note>()
  return {
    list: async (prefix) => [...m.keys()].filter((k) => k.startsWith(prefix)),
    get: async (k) => m.get(k) ?? null,
    set: async (k, n) => void m.set(k, n),
    delete: async (k) => void m.delete(k),
  }
}
