// Tour voice clips: one MP3 per spoken script in src/features/tutorial/tour-text.json,
// in public/tour-voice/<key>.mp3, where <key> is a hash of the voice settings and
// the script (src/lib/voice/key.ts computes the same one in the app). A changed
// script gets a new clip; clips no script uses any more are removed.
//
// Normally every clip is already committed and this does nothing. When one is
// missing it records it with Kokoro (an open-source text-to-speech model, Apache-2.0,
// run with kokoro-js at build time only, never shipped) in the "Heart" voice.
// kokoro-js and the model are installed into .voice-cache/ only then (git-ignored;
// Netlify keeps it in its build cache), so the app's own install stays light.
//
//   node scripts/tour-voice.mjs           make missing clips; on failure warn, exit 0
//   node scripts/tour-voice.mjs --strict  same, but fail (for a session, before a commit)
//   node scripts/tour-voice.mjs --check   only list what's missing
//   node scripts/tour-voice.mjs --sample "text" out.mp3   record one line to listen to (not saved as a clip)
//
// Pronunciation: Kokoro guesses how to say a word from the text, and gets some
// wrong (live as in "a live show", project as the noun). In a script, write
// [word](/IPA/) to say a word exactly that way, e.g. "Your records [live](/lˈɪv/)
// only here." The brackets aren't read out; the IPA is what Kokoro's phonemizer
// (espeak, en-us) would write, so copy its style.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TEXT = join(ROOT, 'src/features/tutorial/tour-text.json')
const OUT = join(ROOT, 'public/tour-voice')
const MANIFEST = join(ROOT, 'src/features/tutorial/voice-manifest.json')
const CACHE = join(ROOT, '.voice-cache')
const KOKORO = join(CACHE, 'kokoro')

// Keep in step with src/lib/voice/key.ts (VOICE_TAG): changing any of it re-records every clip.
const KOKORO_JS = 'kokoro-js@1.2.1'
const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX'
const MODEL_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx']
const VOICE = 'af_heart'
const PAUSE_MS = 450 // a | in a script
const SPEED = 1
const KBPS = 48
const VOICE_TAG = `kokoro-82m-q8:${VOICE};pause=${PAUSE_MS};speed=${SPEED};mp3=${KBPS}`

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

// ---- Kokoro (only when a clip is missing)
async function kokoro() {
  const pkg = join(KOKORO, 'node_modules', 'kokoro-js')
  if (!existsSync(pkg)) {
    console.log(`tour-voice: installing ${KOKORO_JS} into .voice-cache/kokoro …`)
    mkdirSync(KOKORO, { recursive: true })
    writeFileSync(join(KOKORO, 'package.json'), '{"private":true}\n')
    // The CPU build of onnxruntime is enough; skip its CUDA download.
    execFileSync('npm', ['install', '--no-audit', '--no-fund', '--prefix', KOKORO, KOKORO_JS, '--onnxruntime-node-install-cuda=skip'], { stdio: 'inherit' })
  }
  // The model, fetched with curl (it follows the proxy and redirects), then loaded from disk.
  for (const f of MODEL_FILES) {
    const file = join(KOKORO, 'models', MODEL, f)
    if (!existsSync(file)) {
      console.log(`tour-voice: downloading ${MODEL}/${f} …`)
      mkdirSync(dirname(file), { recursive: true })
      execFileSync('curl', ['-sSfL', '--retry', '3', '-o', file, `https://huggingface.co/${MODEL}/resolve/main/${f}`], { stdio: 'inherit' })
    }
  }
  const nm = join(KOKORO, 'node_modules')
  const { env } = await import(pathToFileURL(join(nm, '@huggingface/transformers/dist/transformers.node.mjs')).href)
  env.localModelPath = join(KOKORO, 'models') + '/'
  env.allowRemoteModels = false
  const { KokoroTTS } = await import(pathToFileURL(join(nm, 'kokoro-js/dist/kokoro.js')).href)
  return KokoroTTS.from_pretrained(MODEL, { dtype: 'q8', device: 'cpu' })
}

// [word](/IPA/): a word said exactly as written in IPA. Not global: a global regex
// keeps lastIndex between uses, and matchAll starts from it (that skipped every mark).
const SAY_AS = /\[([^\]]+)\]\(\/([^/]+)\/\)/

/**
 * A part with [word](/IPA/) in it: phonemize the plain text the way kokoro-js does
 * (espeak via its phonemizer, punctuation kept, the same clean-ups), with the given
 * IPA put in for the marked words.
 */
async function phonemes(text) {
  const { phonemize } = await import(pathToFileURL(join(KOKORO, 'node_modules/phonemizer/dist/phonemizer.js')).href)
  const PUNCT = /(\s*[;:,.!?¡¿—…"«»“”(){}[\]]+\s*)+/g
  const plain = async (t) => {
    const out = []
    let at = 0
    for (const m of t.matchAll(PUNCT)) {
      if (m.index > at) out.push((await phonemize(t.slice(at, m.index), 'en-us')).join(' '))
      out.push(m[0])
      at = m.index + m[0].length
    }
    if (at < t.length) out.push((await phonemize(t.slice(at), 'en-us')).join(' '))
    // phonemize drops the spaces at either end; keep them, or a marked word runs into its neighbours
    return (/^\s/.test(t) ? ' ' : '') + out.join('') + (/\s$/.test(t) ? ' ' : '')
  }
  let ph = ''
  let at = 0
  for (const m of text.matchAll(new RegExp(SAY_AS.source, 'g'))) {
    ph += await plain(text.slice(at, m.index))
    ph += m[2]
    at = m.index + m[0].length
  }
  ph += await plain(text.slice(at))
  if (/[[\]/]/.test(ph)) throw new Error(`a [word](/IPA/) mark wasn't read: ${text}`)
  return ph
    .replace(/ʲ/g, 'j')
    .replace(/r/g, 'ɹ')
    .replace(/x/g, 'k')
    .replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z')
    .replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Say each |-separated part, join them with silence, encode as mono MP3. */
async function record(tts, script) {
  const parts = script.split('|').map((p) => p.trim()).filter(Boolean)
  let rate = 24000
  const pieces = []
  for (const [n, part] of parts.entries()) {
    const audio = SAY_AS.test(part)
      ? await tts.generate_from_ids(tts.tokenizer(await phonemes(part), { truncation: true }).input_ids, { voice: VOICE, speed: SPEED })
      : await tts.generate(part, { voice: VOICE, speed: SPEED })
    rate = audio.sampling_rate
    pieces.push(audio.audio, new Float32Array(Math.round((rate * (n < parts.length - 1 ? PAUSE_MS : 250)) / 1000)))
  }
  pieces.unshift(new Float32Array(Math.round(rate * 0.15)))
  const samples = new Int16Array(pieces.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of pieces) for (const v of p) samples[at++] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)))
  const { Mp3Encoder } = await import('@breezystack/lamejs')
  const enc = new Mp3Encoder(1, rate, KBPS)
  const chunks = []
  for (let i = 0; i < samples.length; i += 1152) chunks.push(enc.encodeBuffer(samples.subarray(i, i + 1152)))
  chunks.push(enc.flush())
  return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)))
}

async function main() {
  if (args.has('--sample')) {
    const [text, out] = process.argv.slice(process.argv.indexOf('--sample') + 1)
    writeFileSync(out, await record(await kokoro(), text))
    console.log(`tour-voice: sample written to ${out}`)
    return
  }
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
      const tts = await kokoro()
      for (const c of toRecord) {
        const mp3 = await record(tts, c.script)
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
  console.warn(`tour-voice: couldn't make the voice clips (${String(e?.message ?? e).slice(0, 300)}). The tour still works; steps without a clip are silent.`)
  process.exit(strict ? 1 : 0)
})
