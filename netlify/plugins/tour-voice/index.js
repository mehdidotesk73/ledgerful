// Netlify build plugin: before the build, make any tour voice clip that isn't
// committed yet (a spoken script changed without its clip). Normally every clip
// is in the repo and this only checks. Kokoro and its voice model are kept in
// Netlify's build cache (.voice-cache), so they're downloaded once, not per build.
// It never fails the deploy: a step without a clip is just silent.
import { execFileSync } from 'node:child_process'

export const onPreBuild = async ({ utils }) => {
  try {
    execFileSync('node', ['scripts/tour-voice.mjs', '--check'], { stdio: 'inherit' })
    return // every clip is committed
  } catch {
    /* some are missing: make them */
  }
  await utils.cache.restore('.voice-cache')
  try {
    execFileSync('node', ['scripts/tour-voice.mjs'], { stdio: 'inherit' })
  } finally {
    await utils.cache.save('.voice-cache')
  }
}
