// Tour voice clips: one MP3 per spoken script in src/features/tutorial/tour-text.json,
// in public/tour-voice/<key>.mp3, where <key> is a hash of the voice settings and
// the script (src/lib/voice/key.ts computes the same one in the app). A changed
// script gets a new clip; clips no script uses any more are removed.
//
// Normally every clip is already committed and this does nothing. When one is
// missing it makes it with Piper (an open-source text-to-speech engine; run here
// at build time only, never shipped) and the LJSpeech voice (public domain),
// both kept in .voice-cache/ (git-ignored; Netlify keeps it in its build cache).
//
//   node scripts/tour-voice.mjs           make missing clips; on failure warn, exit 0
//   node scripts/tour-voice.mjs --strict  same, but fail (for a session, before a commit)
//   node scripts/tour-voice.mjs --check   only list what's missing
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TEXT = join(ROOT, 'src/features/tutorial/tour-text.json')
const OUT = join(ROOT, 'public/tour-voice')
const MANIFEST = join(ROOT, 'src/features/tutorial/voice-manifest.json')
const CACHE = join(ROOT, '.voice-cache')

// Keep in step with src/lib/voice/key.ts (VOICE_TAG): changing any of it re-records every clip.
const VOICE = 'en_US-ljspeech-high'
const MODEL_URL = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/high/en_US-ljspeech-high'
const PAUSE_MS = 450 // a | in a script
const LENGTH_SCALE = 1.08 // a little slower than Piper's default
const KBPS = 32
const VOICE_TAG = `${VOICE};pause=${PAUSE_MS};ls=${LENGTH_SCALE};mp3=${KBPS}`

const args = new Set(process.argv.slice(2))
const strict = args.has('--strict')

/** FNV-1a, 64-bit, as 16 hex digits. Same as voiceKey() in src/lib/voice/key.ts. */
export function voiceKey(script) {
  let h = 0xcbf29ce484222325n
  const bytes = new TextEncoder().encode(`${VOICE_TAG}\n${script}`)
  for (const b of bytes) {
    h ^= BigInt(b)
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return h.toString(16).padStart(16, '0')
}

function scripts() {
  const t = JSON.parse(readFileSync(TEXT, 'utf8'))
  const all = []
  for (const s of Object.values(t.steps)) {
    if (s.speech) all.push(s.speech)
    for (const h of Object.values(s.hints ?? {})) if (h.speech) all.push(h.speech)
  }
  for (const o of Object.values(t.openTab ?? {})) if (o.speech) all.push(o.speech)
  return [...new Set(all.map((x) => x.trim()).filter(Boolean))]
}

// ---- Piper (only when a clip is missing)
function piperBin() {
  if (process.env.PIPER_BIN) return process.env.PIPER_BIN
  const venv = join(CACHE, 'venv')
  const bin = join(venv, 'bin', 'piper')
  if (!existsSync(bin)) {
    console.log('tour-voice: installing Piper into .voice-cache/venv …')
    execFileSync('python3', ['-m', 'venv', venv], { stdio: 'inherit' })
    execFileSync(join(venv, 'bin', 'pip'), ['install', '-q', 'piper-tts==1.8.0'], { stdio: 'inherit' })
  }
  return bin
}
function model() {
  const onnx = join(CACHE, `${VOICE}.onnx`)
  for (const [file, ext] of [[onnx, '.onnx'], [`${onnx}.json`, '.onnx.json']]) {
    if (!existsSync(file)) {
      console.log(`tour-voice: downloading ${VOICE}${ext} …`)
      execFileSync('curl', ['-sSfL', '--retry', '3', '-o', file, `${MODEL_URL}${ext}`], { stdio: 'inherit' })
    }
  }
  return onnx
}

/** The 16-bit mono samples of a WAV file. */
function pcm(wav) {
  let i = 12
  while (i < wav.length - 8) {
    const id = wav.toString('ascii', i, i + 4)
    const size = wav.readUInt32LE(i + 4)
    if (id === 'data') return new Int16Array(wav.buffer.slice(wav.byteOffset + i + 8, wav.byteOffset + i + 8 + size))
    i += 8 + size + (size % 2)
  }
  throw new Error('no data chunk in WAV')
}

async function record(script, bin, onnx, rate) {
  const tmp = join(CACHE, 'part.wav')
  const silence = (ms) => new Int16Array(Math.round((rate * ms) / 1000))
  const pieces = [silence(150)]
  const parts = script.split('|').map((p) => p.trim()).filter(Boolean)
  parts.forEach((part, n) => {
    execFileSync(bin, ['-m', onnx, '--length-scale', String(LENGTH_SCALE), '-f', tmp], { input: part, stdio: ['pipe', 'ignore', 'pipe'] })
    pieces.push(pcm(readFileSync(tmp)))
    pieces.push(silence(n < parts.length - 1 ? PAUSE_MS : 250))
  })
  const samples = new Int16Array(pieces.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of pieces) {
    samples.set(p, at)
    at += p.length
  }
  const { Mp3Encoder } = await import('@breezystack/lamejs')
  const enc = new Mp3Encoder(1, rate, KBPS)
  const chunks = []
  for (let i = 0; i < samples.length; i += 1152) chunks.push(enc.encodeBuffer(samples.subarray(i, i + 1152)))
  chunks.push(enc.flush())
  return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)))
}

async function main() {
  const list = scripts().map((s) => ({ script: s, key: voiceKey(s) }))
  mkdirSync(OUT, { recursive: true })
  const missing = list.filter((c) => !existsSync(join(OUT, `${c.key}.mp3`)))
  if (args.has('--check')) {
    console.log(missing.length ? `tour-voice: ${missing.length} clip(s) missing:\n${missing.map((m) => `  ${m.key}  ${m.script}`).join('\n')}` : 'tour-voice: all clips present')
    process.exit(missing.length ? 1 : 0)
  }

  if (missing.length) {
    mkdirSync(join(CACHE, 'clips'), { recursive: true })
    const toRecord = []
    for (const c of missing) {
      const cached = join(CACHE, 'clips', `${c.key}.mp3`)
      if (existsSync(cached)) copyFileSync(cached, join(OUT, `${c.key}.mp3`))
      else toRecord.push(c)
    }
    if (toRecord.length) {
      console.log(`tour-voice: recording ${toRecord.length} clip(s)`)
      const bin = piperBin()
      const onnx = model()
      const rate = JSON.parse(readFileSync(`${onnx}.json`, 'utf8')).audio.sample_rate
      for (const c of toRecord) {
        const mp3 = await record(c.script, bin, onnx, rate)
        writeFileSync(join(OUT, `${c.key}.mp3`), mp3)
        writeFileSync(join(CACHE, 'clips', `${c.key}.mp3`), mp3)
        console.log(`  ${c.key}  ${(mp3.length / 1024).toFixed(0)} KB  ${c.script.slice(0, 60)}`)
      }
    }
  }

  // Clips no script uses any more go.
  const keep = new Set(list.map((c) => `${c.key}.mp3`))
  for (const f of readdirSync(OUT)) if (f.endsWith('.mp3') && !keep.has(f)) rmSync(join(OUT, f))
  // What each clip says, for the test that checks the app finds them (not shipped).
  writeFileSync(MANIFEST, `${JSON.stringify({ voice: VOICE_TAG, clips: Object.fromEntries(list.map((c) => [c.key, c.script])) }, null, 2)}\n`)
  console.log(`tour-voice: ${list.length} clips ready`)
}

main().catch((e) => {
  console.warn(`tour-voice: couldn't make the voice clips (${e.message}). The tour still works; steps without a clip are silent.`)
  process.exit(strict ? 1 : 0)
})
