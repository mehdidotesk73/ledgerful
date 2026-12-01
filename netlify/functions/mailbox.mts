// The device-sync handshake mailbox (see src/lib/peer/mailboxCore.ts): a tiny
// function on this site that holds sealed, expiring notes in Netlify Blobs.
//   POST /api/mailbox  { box, from, data }   leave a note
//   GET  /api/mailbox?box=…&not=…             read others' notes
import { getStore } from '@netlify/blobs'
import type { Config } from '@netlify/functions'
import { type Note, type NoteStore, postNote, readNotes } from '../../src/lib/peer/mailboxCore'

function blobsStore(): NoteStore {
  const store = getStore({ name: 'ledgerful-mailbox', consistency: 'strong' })
  return {
    list: async (prefix) => (await store.list({ prefix })).blobs.map((b) => b.key),
    get: async (key) => ((await store.get(key, { type: 'json' })) as Note | null) ?? null,
    set: async (key, note) => void (await store.setJSON(key, note)),
    delete: async (key) => void (await store.delete(key)),
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export default async (req: Request): Promise<Response> => {
  const store = blobsStore()
  if (req.method === 'POST') {
    let body: Record<string, unknown>
    try {
      body = (await req.json()) as Record<string, unknown>
    } catch {
      return json(400, { error: 'bad json' })
    }
    const r = await postNote(store, body.box, body.from, body.data)
    return json(r.status, r.body)
  }
  if (req.method === 'GET') {
    const url = new URL(req.url)
    const r = await readNotes(store, url.searchParams.get('box'), url.searchParams.get('not'))
    return json(r.status, r.body)
  }
  return json(405, { error: 'method not allowed' })
}

export const config: Config = { path: '/api/mailbox' }
