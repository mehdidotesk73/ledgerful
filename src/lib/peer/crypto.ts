// Keys and sealing for device sync (WebCrypto only).
//
// Pairing: one device shows a short code (6 characters, e.g. "K7M-4QP"); the
// other types it. Both derive the same key from it (PBKDF2) and meet in a
// mailbox named after it. The code is only used for that two-minute handshake:
// through it the devices exchange a strong random secret (32 bytes), and every
// later session uses that secret: its key seals the handshake notes, its hash
// names the mailbox. The mailbox never sees a key or a record.

/** No 0/O, 1/I/L: nothing that reads two ways. 31 characters. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 6

const enc = new TextEncoder()
const dec = new TextDecoder()

export function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  // 256 % 31 = 8: reject the top 8 values so every character is equally likely.
  let out = ''
  for (let i = 0; out.length < CODE_LENGTH; i++) {
    const b = i < bytes.length ? bytes[i] : crypto.getRandomValues(new Uint8Array(1))[0]
    if (b < 248) out += CODE_ALPHABET[b % CODE_ALPHABET.length]
  }
  return out
}

/** "k7m 4qp" → "K7M4QP"; null unless it's 6 code characters. */
export function normalizeCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (s.length !== CODE_LENGTH || [...s].some((c) => !CODE_ALPHABET.includes(c))) return null
  return s
}

/** "K7M4QP" → "K7M-4QP", for reading aloud and typing. */
export const showCode = (code: string) => `${code.slice(0, 3)}-${code.slice(3)}`

export const toB64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))
export const fromB64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export async function sha256Hex(text: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The key both sides derive from a pairing code. Slow on purpose (PBKDF2). */
export async function keyFromCode(code: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('ledgerful-pair-v1'), iterations: 200_000 },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** The session key from the paired secret (32 random bytes, base64). */
export async function keyFromSecret(secretB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromB64(secretB64), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export const newSecret = (): string => toB64(crypto.getRandomValues(new Uint8Array(32)))

/** Mailbox names: a hash, so the site can't tell who's meeting. */
export const pairBox = (code: string) => sha256Hex(`ledgerful-pair:${code}`)
export const sessionBox = (secretB64: string) => sha256Hex(`ledgerful-sync:${secretB64}`)

/** Encrypt and authenticate a JSON value: base64(iv ‖ ciphertext). */
export async function seal(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value))))
  const out = new Uint8Array(iv.length + ct.length)
  out.set(iv)
  out.set(ct, iv.length)
  return toB64(out)
}

/** The value inside, or null if it wasn't sealed with this key (or was altered). */
export async function open<T = unknown>(key: CryptoKey, sealed: string): Promise<T | null> {
  try {
    const bytes = fromB64(sealed)
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12))
    return JSON.parse(dec.decode(pt)) as T
  } catch {
    return null
  }
}
