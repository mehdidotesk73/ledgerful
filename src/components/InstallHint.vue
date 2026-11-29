<script setup lang="ts">
// The install banner. It shows whenever the data is at risk: in a browser tab
// whose storage the browser hasn't agreed to keep (the same test as the
// footer's "not persistent"), and never in the installed app. Its Install
// button is the menu's ☰ → Install app (lib/installPrompt.ts), shown when the
// browser has offered to install; iOS has no such offer, so it gets the Add to
// Home Screen steps, and any other browser is pointed to its own Install option.
import { computed, ref } from 'vue'
import { storeState } from '../lib/storage/store'
import { canInstall, promptInstall } from '../lib/installPrompt'

const props = defineProps<{ hasData: boolean }>()

const ua = navigator.userAgent
const isIOS =
  /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)
const isIPad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)

// "Not now" hides it for this visit only: it comes back while the data is at risk.
const dismissed = ref(false)

const atRisk = computed(
  () => storeState.ready && !storeState.health.installed && storeState.health.persisted !== true,
)
// A tab that already holds data is the risky case: its storage is separate from
// the installed app's. That version can't be dismissed.
const strong = computed(() => atRisk.value && props.hasData)
const show = computed(() => atRisk.value && (strong.value || !dismissed.value))
</script>

<template>
  <aside v-if="show" class="install" :class="{ strong, ipad: isIPad, iphone: isIOS && !isIPad }" role="note">
    <div class="text">
      <template v-if="strong">
        <b>You’re in a browser tab, and the browser may clear what you save here.</b> It’s also kept separately
        from the installed app. Install the app and use that instead (back up first, then import there).
      </template>
      <template v-else>
        <b>Install this app to keep your data safe.</b> In a browser tab, the browser may clear your files.
      </template>
      <span v-if="isIOS">
        Tap <b>Share</b>
        <svg class="share" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3v12M7 8l5-5 5 5M5 12v8h14v-8" fill="none" stroke="currentColor" stroke-width="2" />
        </svg>
        (on newer iPhones it’s under <b>⋯</b>), then <b>Add to Home Screen</b>. Leave <b>Open as Web App</b> on.
      </span>
      <span v-else-if="canInstall"> You can also install any time from <b>☰ → Install app</b>.</span>
      <span v-else> Use your browser’s <b>Install</b> option, in the address bar or the browser’s menu.</span>
    </div>
    <div class="btns">
      <button v-if="canInstall" class="btn primary" @click="promptInstall">Install</button>
      <button v-if="!strong" class="btn ghost" @click="dismissed = true">Not now</button>
    </div>
    <span v-if="isIOS && !isIPad" class="arrow down" aria-hidden="true">↓</span>
  </aside>
</template>

<style scoped>
.install {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.75rem;
  margin-bottom: 1rem;
  padding: 0.75rem 0.9rem;
  border: 1px solid var(--accent);
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--accent) 10%, var(--panel));
  font-size: 0.9rem;
}

.install.strong {
  border-color: var(--projection);
  background: color-mix(in srgb, var(--projection) 10%, var(--panel));
}

.text {
  flex: 1 1 16rem;
}

.share {
  width: 1.1em;
  height: 1.1em;
  vertical-align: -0.2em;
}

.btns {
  display: flex;
  gap: 0.4rem;
}

/* On iPhone Safari the Share control lives in the bottom bar, so point there. */
.install.iphone:not(.strong) {
  position: fixed;
  z-index: 60;
  left: 0.75rem;
  right: 0.75rem;
  bottom: calc(0.75rem + env(safe-area-inset-bottom));
  margin: 0;
  box-shadow: var(--shadow);
}

.arrow {
  display: none;
}

.install.iphone:not(.strong) .arrow {
  display: block;
  position: absolute;
  left: 50%;
  bottom: -1.6rem;
  transform: translateX(-50%);
  color: var(--accent);
  font-size: 1.4rem;
  font-weight: 600;
  animation: bob 1.4s ease-in-out infinite;
}

@keyframes bob {
  50% {
    transform: translate(-50%, 4px);
  }
}
</style>
