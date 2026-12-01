// Device sync over the same Wi-Fi: pairing, finding the other device, the
// direct connection, and exchanging changes.
//
// - Pairing (once): one device shows a 6-character code, the other types it.
//   They meet in a mailbox named after the code (sealed with a key from it),
//   and the showing device hands over a strong random secret. Each keeps the
//   other's id, name and the secret in localStorage (per device, never in
//   backups or exports).
// - Finding each other (each session): while the app is open and on screen,
//   both check the session mailbox. The device with the lower id offers a
//   WebRTC connection, sealed with the paired secret; the other answers. No
//   STUN or TURN servers: only local network addresses, so the connection is
//   only possible on the same network and the data never leaves it.
// - Syncing: over the data channel, each sends its state and gets back what it
//   is missing (lib/peer/protocol.ts, newest change wins); afterwards every
//   local save is pushed within a second, while both stay open.
import { reactive } from 'vue'
import { logDebug } from '../../debug'
import { browser } from '../install'
import { getStore } from '../storage/store'
import type { IncomingFile } from '../sync'
import { keyFromCode, keyFromSecret, newSecret, open, pairBox, randomCode, seal, sessionBox } from './crypto'
import type { Note } from './mailboxCore'
import { type PeerMessage, isPeerMessage, offerToAnswer, whatTheyNeed } from './protocol'

const KEY = 'pocket-master:sync'
const MAILBOX_URL = '/api/mailbox'
const POLL_MS = 2000
const PAIR_WINDOW_MS = 3 * 60_000
const LOOK_WINDOW_MS = 3 * 60_000
/** How long the offering device waits for an answer before posting a fresh offer. */
const ATTEMPT_MS = 14_000
/** Only answer an offer younger than this, so the answer lands while its device is still waiting (ATTEMPT_MS). */
const OFFER_FRESH_MS = 9_000
/** After answering, how long to wait for the connection to open (it takes ~1–3 s on Wi-Fi). */
const ANSWER_WAIT_MS = 10_000
/** "disconnected" this long (Wi-Fi off, out of range) counts as dropped. */
const DISCONNECTED_MS = 6_000
const PUSH_DELAY_MS = 800

export interface Peer {
  id: string
  name: string
  secret: string
}

interface Saved {
  deviceId: string
  deviceName: string
  peer: Peer | null
  lastSyncAt: string | null
}

export type SyncStatus = 'unpaired' | 'idle' | 'looking' | 'connected'

// ---------------------------------------------------------------- saved settings

function guessName(): string {
  const ua = navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)) return 'iPad'
  if (/Android/.test(ua)) return 'Android'
  if (/Macintosh/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows PC'
  return 'This device'
}

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Saved> | null
    if (s && typeof s.deviceId === 'string') {
      return { deviceId: s.deviceId, deviceName: s.deviceName || guessName(), peer: s.peer ?? null, lastSyncAt: s.lastSyncAt ?? null }
    }
  } catch {
    /* storage blocked or bad JSON */
  }
  return { deviceId: crypto.randomUUID().replace(/-/g, '').slice(0, 20), deviceName: guessName(), peer: null, lastSyncAt: null }
}

const saved = reactive<Saved>(load())
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    /* private mode: pairing lasts this visit only */
  }
}

/** Everything the screens show. */
export const syncState = reactive({
  status: (saved.peer ? 'idle' : 'unpaired') as SyncStatus,
  /** Plain words for the side menu and footer pop-up. */
  note: '',
  /** Things received in the last sync, e.g. "3 updated, 1 deleted". */
  lastResult: '',
})

/** This device's name, the paired device and the last sync time (reactive). */
export function syncInfo(): Readonly<Saved> {
  return saved
}

export function setDeviceName(name: string) {
  saved.deviceName = name.trim().slice(0, 40) || guessName()
  persist()
}

// ---------------------------------------------------------------- mailbox

async function post(box: string, data: string, keepalive = false) {
  const r = await fetch(MAILBOX_URL, {
    method: 'POST',
    keepalive, // lets a note sent while the page is closing still go out
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ box, from: saved.deviceId, data }),
  })
  if (!r.ok) throw new Error(`mailbox ${r.status}`)
}

async function read(box: string): Promise<{ notes: Note[]; now: number }> {
  const r = await fetch(`${MAILBOX_URL}?box=${box}&not=${saved.deviceId}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`mailbox ${r.status}`)
  const body = (await r.json()) as { notes: Note[]; now?: number }
  return { notes: body.notes, now: body.now ?? Date.now() }
}

/** The notes sealed with this key, each with its age by the mailbox's clock. */
async function notesWithAge<T>(box: string, key: CryptoKey): Promise<{ v: T; at: number; age: number }[]> {
  const { notes, now } = await read(box)
  const out: { v: T; at: number; age: number }[] = []
  for (const n of notes) {
    const v = await open<T>(key, n.data)
    if (v) out.push({ v, at: n.at, age: now - n.at })
  }
  return out
}

async function notesFrom<T>(box: string, key: CryptoKey): Promise<T[]> {
  return (await notesWithAge<T>(box, key)).map((n) => n.v)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------- pairing

type PairNote = { t: 'join'; id: string; name: string } | { t: 'welcome'; id: string; name: string; secret: string; to: string }

let pairing: { cancelled: boolean } | null = null

export function cancelPairing() {
  if (pairing) pairing.cancelled = true
  pairing = null
}

function finishPairing(peer: Peer) {
  saved.peer = peer
  saved.lastSyncAt = null
  persist()
  syncState.status = 'idle'
  syncState.note = `Paired with ${peer.name}.`
  pairing = null
  startLooking()
}

/** Show a code: returns it at once; `done` resolves with the device that typed it. */
export function hostPairing(): { code: string; done: Promise<Peer> } {
  cancelPairing()
  const me = { cancelled: false }
  pairing = me
  const code = randomCode()
  const done = (async () => {
    const key = await keyFromCode(code)
    const box = await pairBox(code)
    const until = Date.now() + PAIR_WINDOW_MS
    while (!me.cancelled && Date.now() < until) {
      const join = (await notesFrom<PairNote>(box, key).catch(() => [])).find((n) => n.t === 'join')
      if (join && join.t === 'join') {
        const secret = newSecret()
        await post(box, await seal(key, { t: 'welcome', id: saved.deviceId, name: saved.deviceName, secret, to: join.id }))
        const peer = { id: join.id, name: join.name, secret }
        finishPairing(peer)
        return peer
      }
      await sleep(POLL_MS)
    }
    throw new Error(me.cancelled ? 'cancelled' : 'No device typed the code in time. Try again.')
  })()
  return { code, done }
}

/** Type a code shown on the other device. */
export async function joinPairing(code: string): Promise<Peer> {
  cancelPairing()
  const me = { cancelled: false }
  pairing = me
  const key = await keyFromCode(code)
  const box = await pairBox(code)
  const until = Date.now() + PAIR_WINDOW_MS
  let lastJoin = 0
  while (!me.cancelled && Date.now() < until) {
    if (Date.now() - lastJoin > 10_000) {
      await post(box, await seal(key, { t: 'join', id: saved.deviceId, name: saved.deviceName }))
      lastJoin = Date.now()
    }
    const welcome = (await notesFrom<PairNote>(box, key).catch(() => [])).find((n) => n.t === 'welcome' && n.to === saved.deviceId)
    if (welcome && welcome.t === 'welcome') {
      const peer = { id: welcome.id, name: welcome.name, secret: welcome.secret }
      finishPairing(peer)
      return peer
    }
    await sleep(POLL_MS)
  }
  throw new Error(me.cancelled ? 'cancelled' : 'Couldn’t find the other device. Check the code and that it’s still showing.')
}

export function unpair() {
  stopLooking()
  closeChannel()
  saved.peer = null
  saved.lastSyncAt = null
  persist()
  syncState.status = 'unpaired'
  syncState.note = ''
  syncState.lastResult = ''
}

// ---------------------------------------------------------------- finding each other

/** offer / answer carry the connection details; taken (it connected) and closed (given up) retire an offer. */
type SignalNote = { t: 'offer' | 'answer' | 'taken' | 'closed'; attempt: string; sdp: string }

let looking: { stop: boolean } | null = null
let pc: RTCPeerConnection | null = null
let channel: RTCDataChannel | null = null
/** Offers this device already answered, and the newest one's time (mailbox clock): never answer one twice or go back to an older one. */
const answered = new Set<string>()
let lastAnsweredAt = 0
/** The offer this device has out right now, so it can be withdrawn when the search stops or the page closes. */
let openOffer: { key: CryptoKey; box: string; attempt: string } | null = null
function retireOffer(t: 'taken' | 'closed') {
  const o = openOffer
  openOffer = null
  if (o) void seal(o.key, { t, attempt: o.attempt, sdp: '' }).then((d) => post(o.box, d, true)).catch(() => {})
}
/** Phones pause pages in the background, so there sync stops when hidden; a computer keeps going behind other windows. */
const pausesWhenHidden = browser.family === 'ios' || (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent))
const mayLook = () => !pausesWhenHidden || document.visibilityState === 'visible'

/** One line per step in View logs, so a failed search shows where it stopped. */
const trace = (msg: string) => logDebug(`Sync: ${msg}`)
/** How many network addresses an SDP offers, by kind ("2 host"): 0 means nothing to connect to. */
function candidates(sdp: string | undefined): string {
  const kinds: Record<string, number> = {}
  for (const m of (sdp ?? '').matchAll(/a=candidate:\S+ \d+ (\w+) .*? typ (\w+)/g)) kinds[`${m[2]}/${m[1].toLowerCase()}`] = (kinds[`${m[2]}/${m[1].toLowerCase()}`] ?? 0) + 1
  const parts = Object.entries(kinds).map(([k, n]) => `${n} ${k}`)
  return parts.length ? parts.join(', ') : 'none'
}

function newPeerConnection(): RTCPeerConnection {
  // No ICE servers: local network addresses only (same Wi-Fi), nothing relayed.
  const c = new RTCPeerConnection({ iceServers: [] })
  let lost: ReturnType<typeof setTimeout> | undefined
  c.addEventListener('iceconnectionstatechange', () => {
    const s = c.iceConnectionState
    trace(`connection ${s}`)
    clearTimeout(lost)
    if (c !== pc) return // only the live connection counts
    if (s === 'failed' || s === 'closed') dropped()
    // Wi-Fi off or out of range shows as "disconnected" first; it can recover, so wait a moment.
    else if (s === 'disconnected') lost = setTimeout(() => c === pc && c.iceConnectionState !== 'connected' && dropped(), DISCONNECTED_MS)
  })
  return c
}

function iceGathered(c: RTCPeerConnection): Promise<void> {
  if (c.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 3000)
    c.addEventListener('icegatheringstatechange', () => {
      if (c.iceGatheringState === 'complete') {
        clearTimeout(t)
        resolve()
      }
    })
  })
}

function closeChannel() {
  try {
    channel?.close()
    pc?.close()
  } catch {
    /* already closed */
  }
  channel = null
  pc = null
  if (syncState.status === 'connected') syncState.status = saved.peer ? 'idle' : 'unpaired'
}

export function stopLooking() {
  retireOffer('closed')
  if (looking) looking.stop = true
  looking = null
  if (syncState.status === 'looking') syncState.status = saved.peer ? 'idle' : 'unpaired'
}

/** Look for the paired device for a few minutes (both apps open, same Wi-Fi). */
export function startLooking() {
  const peer = saved.peer
  if (!peer || looking || channel || typeof RTCPeerConnection === 'undefined') return
  const me = { stop: false }
  looking = me
  trace(`looking for ${peer.name} (${saved.deviceId < peer.id ? 'offering' : 'answering'})`)
  syncState.status = 'looking'
  syncState.note = `Looking for ${peer.name} on this Wi-Fi…`
  void (async () => {
    try {
      const key = await keyFromSecret(peer.secret)
      const box = await sessionBox(peer.secret)
      const caller = saved.deviceId < peer.id
      const until = Date.now() + LOOK_WINDOW_MS
      while (!me.stop && !channel && Date.now() < until) {
        if (caller) await offerOnce(key, box, me)
        else await answerPending(key, box)
        if (!channel && !me.stop) await sleep(POLL_MS)
      }
      if (!channel && !me.stop) {
        trace('gave up after 3 minutes')
        syncState.status = 'idle'
        syncState.note = `${peer.name} wasn’t found. Open Ledgerful on it, on the same Wi-Fi, then tap Sync now.`
      }
    } catch (e) {
      logDebug(`Sync: ${(e as Error).message}`, 'warn')
      syncState.status = 'idle'
      syncState.note = 'Couldn’t reach Ledgerful’s site to find your other device. Check your connection.'
    } finally {
      if (looking === me) looking = null
    }
  })()
}

async function offerOnce(key: CryptoKey, box: string, me: { stop: boolean }) {
  const attempt = crypto.randomUUID()
  const c = newPeerConnection()
  const dc = c.createDataChannel('ledgerful', { ordered: true })
  await c.setLocalDescription(await c.createOffer())
  await iceGathered(c)
  if (me.stop) return void c.close()
  await post(box, await seal(key, { t: 'offer', attempt, sdp: c.localDescription!.sdp }))
  openOffer = { key, box, attempt }
  trace(`offer sent (${candidates(c.localDescription?.sdp)})`)
  const until = Date.now() + ATTEMPT_MS
  while (!me.stop && Date.now() < until) {
    const answer = (await notesFrom<SignalNote>(box, key)).find((n) => n.t === 'answer' && n.attempt === attempt)
    if (answer) {
      trace(`answer received (${candidates(answer.sdp)})`)
      await c.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
      if (await opened(dc)) {
        retireOffer('taken')
        pc = c
        attach(dc)
        return
      }
      trace('the connection didn’t open')
      retireOffer('closed')
      break
    }
    await sleep(POLL_MS)
  }
  if (!me.stop) trace(`no answer within ${ATTEMPT_MS / 1000} s; trying again`)
  if (openOffer?.attempt === attempt) openOffer = null // it ages out by itself (OFFER_FRESH_MS)
  c.close()
}

async function answerPending(key: CryptoKey, box: string) {
  // Only fresh offers newer than the last one answered: an older one was given up on (the other
  // device went on to a new offer, was hidden, or dropped) and has no connection behind it any more.
  const newest = offerToAnswer(await notesWithAge<SignalNote>(box, key), answered, lastAnsweredAt, OFFER_FRESH_MS)
  if (!newest) return
  const offer = newest.v
  answered.add(offer.attempt)
  lastAnsweredAt = newest.at
  trace(`offer received (${candidates(offer.sdp)})`)
  const c = newPeerConnection()
  const gotChannel = new Promise<RTCDataChannel>((resolve) => c.addEventListener('datachannel', (e) => resolve(e.channel)))
  await c.setRemoteDescription({ type: 'offer', sdp: offer.sdp })
  await c.setLocalDescription(await c.createAnswer())
  await iceGathered(c)
  await post(box, await seal(key, { t: 'answer', attempt: offer.attempt, sdp: c.localDescription!.sdp }))
  trace(`answer sent (${candidates(c.localDescription?.sdp)})`)
  // Wait for it to open, but stop early if the other device has moved on (withdrew this offer or
  // posted a newer one): then a fresh offer is waiting and this one never will open.
  let settled = false
  const opens = gotChannel.then(async (dc) => ((await opened(dc, ANSWER_WAIT_MS)) ? dc : null))
  const movedOn = (async () => {
    const end = Date.now() + ANSWER_WAIT_MS
    while (!settled && Date.now() < end) {
      await sleep(POLL_MS)
      if (settled) break
      const notes = await notesWithAge<SignalNote>(box, key).catch(() => [])
      if (notes.some((n) => (n.v.t === 'closed' && n.v.attempt === offer.attempt) || (n.v.t === 'offer' && n.at > newest.at))) {
        trace('they moved on to a newer offer')
        return null
      }
    }
    return null
  })()
  const dc = await Promise.race([opens, movedOn])
  settled = true
  if (dc) {
    pc = c
    attach(dc)
  } else {
    trace('the connection didn’t open')
    c.close()
  }
}

function opened(dc: RTCDataChannel, ms = ATTEMPT_MS): Promise<boolean> {
  if (dc.readyState === 'open') return Promise.resolve(true)
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), ms)
    dc.addEventListener('open', () => (clearTimeout(t), resolve(true)))
    dc.addEventListener('close', () => (clearTimeout(t), resolve(false)))
  })
}

// ---------------------------------------------------------------- syncing over the channel

let reloadApp: () => Promise<void> = async () => {}
/** App.vue hands in how to reload the screens after changes arrive. */
export function onSyncApplied(fn: () => Promise<void>) {
  reloadApp = fn
}

let applying = false
let incoming: { files: IncomingFile[]; deleted: Record<string, string> } = { files: [], deleted: {} }
let pushTimer: ReturnType<typeof setTimeout> | undefined

function send(m: PeerMessage) {
  if (channel?.readyState === 'open') channel.send(JSON.stringify(m))
}

function attach(dc: RTCDataChannel) {
  trace('connected')
  channel = dc
  stopLooking()
  syncState.status = 'connected'
  syncState.note = `Connected to ${saved.peer?.name ?? 'your other device'}.`
  dc.addEventListener('message', (e) => void onMessage(e.data))
  dc.addEventListener('close', () => {
    if (channel === dc) dropped()
  })
  send({ t: 'state', state: getStore().syncState() })
}

async function onMessage(raw: unknown) {
  let m: unknown
  try {
    m = JSON.parse(String(raw))
  } catch {
    return
  }
  if (!isPeerMessage(m)) return
  const store = getStore()
  if (m.t === 'state') {
    // Send what they're missing, newest change wins.
    const need = whatTheyNeed(store.syncState(), m.state)
    for (const id of need.files) {
      const text = await store.read(id)
      const meta = store.list().find((f) => f.id === id)
      if (text != null && meta) send({ t: 'file', id, ext: meta.ext, text, updatedAt: meta.updatedAt })
    }
    for (const d of need.deleted) send({ t: 'del', id: d.id, deletedAt: d.deletedAt })
    send({ t: 'done' })
    if (m.reply) send({ t: 'state', state: store.syncState() })
  } else if (m.t === 'file') {
    incoming.files.push({ id: m.id, ext: m.ext || 'json', text: m.text, updatedAt: m.updatedAt })
  } else if (m.t === 'del') {
    incoming.deleted[m.id] = m.deletedAt
  } else if (m.t === 'done') {
    const batch = incoming
    incoming = { files: [], deleted: {} }
    saved.lastSyncAt = new Date().toISOString()
    persist()
    if (!batch.files.length && !Object.keys(batch.deleted).length) return
    applying = true
    try {
      const r = await store.importFiles(batch.files, 'merge', batch.deleted)
      const parts = [r.written && `${r.written} updated`, r.removed && `${r.removed} deleted`].filter(Boolean)
      if (parts.length) {
        syncState.lastResult = `${parts.join(', ')} from ${saved.peer?.name ?? 'your other device'}`
        await reloadApp()
      }
    } catch (e) {
      logDebug(`Sync apply failed: ${(e as Error).message}`, 'error')
    } finally {
      applying = false
    }
  }
}

/** The live connection went away: tidy up and look again in 2 s (on a phone, only while on screen). */
function dropped() {
  trace('disconnected')
  const c = pc
  channel = null
  pc = null
  try {
    c?.close()
  } catch {
    /* already closed */
  }
  if (!saved.peer) return
  syncState.status = 'idle'
  syncState.note = `${saved.peer.name} disconnected. Looking again…`
  setTimeout(() => {
    if (mayLook()) startLooking()
  }, 2000)
}

/** A local save: push it to the other device shortly (one round trip). */
function onLocalChange() {
  if (applying || !channel) return
  clearTimeout(pushTimer)
  pushTimer = setTimeout(() => send({ t: 'state', state: getStore().syncState(), reply: true }), PUSH_DELAY_MS)
}

// ---------------------------------------------------------------- lifecycle

let started = false
/** Call once the store is ready: looks for the paired device whenever the app is on screen. */
export function startSync() {
  if (started) return
  started = true
  getStore().onChange(onLocalChange)
  const onVisible = () => {
    if (document.visibilityState === 'visible') startLooking()
    else if (pausesWhenHidden) {
      if (looking || channel) trace('app hidden: stopped')
      stopLooking()
      closeChannel()
    }
  }
  document.addEventListener('visibilitychange', onVisible)
  // Page closing or reloading: withdraw an open offer so the other device doesn't answer it.
  window.addEventListener('pagehide', () => retireOffer('closed'))
  // Back online (Wi-Fi on again): look right away.
  window.addEventListener('online', () => {
    trace('back online')
    if (mayLook()) startLooking()
  })
  if (saved.peer) startLooking()
}

/** "Sync now": look again right away. */
export function syncNow() {
  if (channel) send({ t: 'state', state: getStore().syncState(), reply: true })
  else {
    stopLooking()
    startLooking()
  }
}
