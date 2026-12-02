import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import manifest from '../../features/tutorial/voice-manifest.json'
import { VOICE_TAG, voiceKey } from './key'

describe('tour voice clips', () => {
  it('the app names each clip the way scripts/tour-voice.mjs did', () => {
    expect(manifest.voice).toBe(VOICE_TAG)
    for (const [key, script] of Object.entries(manifest.clips)) expect(voiceKey(script)).toBe(key)
  })

  it('every clip in the manifest is in public/tour-voice', () => {
    for (const key of Object.keys(manifest.clips)) expect(existsSync(`public/tour-voice/${key}.mp3`)).toBe(true)
  })

  it('a changed script gets a different clip', () => {
    expect(voiceKey('Tap Past.')).not.toBe(voiceKey('Tap Past!'))
    expect(voiceKey(' Tap Past. ')).toBe(voiceKey('Tap Past.'))
  })
})
