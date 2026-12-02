// Which recorded clip says a script: a hash of the voice settings and the text.
// scripts/tour-voice.mjs names each clip the same way; voice.test.ts checks the
// two agree for every clip in the manifest it writes.

/** Keep in step with VOICE_TAG in scripts/tour-voice.mjs. */
export const VOICE_TAG = 'kokoro-82m-q8:af_heart;pause=450;speed=1;mp3=48'

/** FNV-1a, 64-bit, as 16 hex digits, of the voice tag and the script. */
export function voiceKey(script: string, tag = VOICE_TAG): string {
  let h = 0xcbf29ce484222325n
  for (const b of new TextEncoder().encode(`${tag}\n${script.trim()}`)) {
    h ^= BigInt(b)
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return h.toString(16).padStart(16, '0')
}
