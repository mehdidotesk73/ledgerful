// The app's voice: say(script) plays the recorded clip for that script (public/
// tour-voice/<key>.mp3), stop() stops it. One <audio> element is reused, so once
// a tap has started it (iPhones only let a tap start sound), later lines can play
// on their own. A script without a clip is simply not spoken.
//
// Built to grow: a live engine (speaking any text on the device) can be added as a
// second source behind say(), and listening (speech to text) beside it, without
// the tour changing.
import { ref } from 'vue'
import { voiceKey } from './key'

/** Text (the note, silent) or voice (read aloud; the tour's note folds away). */
export type VoiceMode = 'text' | 'voice'
export const VOICE_MODES: VoiceMode[] = ['text', 'voice']

const KEY = 'pocket-master:voice'
function readMode(): VoiceMode {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'both') return 'voice' // the old "text and voice" mode
    return VOICE_MODES.includes(v as VoiceMode) ? (v as VoiceMode) : 'text'
  } catch {
    return 'text'
  }
}

export const voiceMode = ref<VoiceMode>(readMode())
/** Is a line being spoken right now? */
export const speaking = ref(false)

export function setVoiceMode(m: VoiceMode) {
  voiceMode.value = m
  try {
    localStorage.setItem(KEY, m)
  } catch {
    /* private mode: just this time */
  }
  if (m === 'text') stop()
}

let audio: HTMLAudioElement | null = null
/** Swapping one line for the next: the old clip's pause isn't "finished speaking". */
let replacing = false
function player(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio()
    audio.preload = 'auto'
    audio.addEventListener('playing', () => (speaking.value = true))
    audio.addEventListener('pause', () => {
      if (!replacing) speaking.value = false
    })
    for (const e of ['ended', 'error']) audio.addEventListener(e, () => (speaking.value = false))
  }
  return audio
}

/** The clip's address for a script. */
export const clipUrl = (script: string) => `${import.meta.env.BASE_URL}tour-voice/${voiceKey(script)}.mp3`

/** Speak a script (stopping whatever was playing). Resolves false when it couldn't play. */
export async function say(script: string): Promise<boolean> {
  const text = script.trim()
  if (!text) return false
  const a = player()
  replacing = speaking.value
  a.pause()
  a.src = clipUrl(text)
  try {
    await a.play()
    return true
  } catch {
    speaking.value = false
    return false
  } finally {
    replacing = false
  }
}

export function stop() {
  if (audio && !audio.paused) audio.pause()
  speaking.value = false
}
