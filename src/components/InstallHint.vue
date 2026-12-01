<script setup lang="ts">
// The install banner, shown whenever the app runs in a browser tab (never in
// the installed app). What it says depends on one thing, whether the installed
// app would keep its own files (lib/install.ts):
// - Chrome / Edge: tab and app share the files, so it's a small suggestion
//   with "Not now" (hidden for this visit).
// - Safari, and any browser on iPhone / iPad: the app keeps its own files, so
//   what's saved in this tab stays here. With records already in this tab it
//   can't be dismissed, and says how to move them (Export, then Import).
// Install runs the browser's own dialog where there is one; otherwise it shows
// the steps for this browser. ☰ → App → Install app does the same, and opens
// this banner with the steps when there's no dialog (showSteps).
import { computed, nextTick, ref, watch } from 'vue'
import { browser, inApp, installMethod, runInstall, showSteps } from '../lib/install'

const props = defineProps<{ hasData: boolean }>()

const dismissed = ref(false)
const separate = browser.separateData
const strong = computed(() => separate && props.hasData)
const show = computed(() => !inApp.value && (strong.value || showSteps.value || !dismissed.value))
// On iPhone / iPad the steps are the only way, so they're always shown.
const stepsOpen = computed(() => showSteps.value || installMethod.value === 'ios-share')

const root = ref<HTMLElement>()
watch(showSteps, async (on) => {
  if (!on) return
  dismissed.value = false
  await nextTick()
  root.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
})

async function install() {
  if ((await runInstall()) === 'steps') showSteps.value = true
}
function notNow() {
  dismissed.value = true
  showSteps.value = false
}
</script>

<template>
  <aside
    v-if="show"
    ref="root"
    class="install"
    :class="{ strong }"
    role="note"
  >
    <div class="text">
      <template v-if="strong">
        <b>You’re in a {{ browser.name }} tab.</b> The installed app keeps its own files, so what you save here
        stays in this tab. Install the app and use that: Export here, then Import in the app.
      </template>
      <template v-else-if="separate">
        <b>Install Ledgerful</b> and use it from your Home Screen: the installed app keeps your records safe on
        their own, apart from this tab.
      </template>
      <template v-else>
        <b>Install Ledgerful</b> for its own window. Your records carry over: the app and this tab share them.
      </template>

      <span v-if="stepsOpen" class="steps">
        <template v-if="installMethod === 'ios-share'">
          Tap <b>Share</b>
          <svg class="share" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3v12M7 8l5-5 5 5M5 12v8h14v-8" fill="none" stroke="currentColor" stroke-width="2" />
          </svg>
          (on newer iPhones it’s under <b>⋯</b>), then <b>Add to Home Screen</b>. Leave <b>Open as Web App</b> on.
        </template>
        <template v-else-if="installMethod === 'mac-dock'">In Safari’s menu bar: <b>File → Add to Dock</b>.</template>
        <template v-else-if="installMethod === 'chromium-menu'">
          Use the install icon at the right of the address bar, or the {{ browser.name }} menu (<b>⋮</b> or <b>⋯</b>):
          <b>Install Ledgerful</b>, or <b>Open in Ledgerful</b> if it’s already installed.
        </template>
        <template v-else>{{ browser.name === 'this browser' ? 'This browser' : browser.name }} can’t install web apps. Open Ledgerful in Chrome, Edge or Safari to install it.</template>
      </span>
    </div>
    <div class="btns">
      <button v-if="installMethod !== 'ios-share' && installMethod !== 'none' && !stepsOpen" class="btn btn-prominent" @click="install">
        Install
      </button>
      <button v-if="!strong" class="btn btn-ghost" @click="notNow">Not now</button>
    </div>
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

.steps {
  display: block;
  margin-top: 0.3rem;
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

</style>
