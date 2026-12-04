<script setup lang="ts">
// What installing means in this browser, its steps, and the Install button.
// Shared by the install banner (InstallHint, opened) and the welcome's
// Install step. Whether the installed app keeps its own files decides the
// wording (lib/install.ts):
// - Chrome / Edge: tab and app share the files.
// - Safari, and any browser on iPhone / iPad: the app keeps its own files, so
//   what's saved in a tab stays in that tab (`strong`: there's some already).
// Install runs the browser's own dialog where there is one; otherwise it shows
// the steps for this browser.
import { computed, ref } from 'vue'
import { browser, installMethod, runInstall, showSteps } from '../lib/install'

defineProps<{ strong?: boolean }>()
const emit = defineEmits<{ (e: 'prompted'): void }>()

const separate = browser.separateData
const asked = ref(false)
// On iPhone / iPad the steps are the only way, so they're always shown.
const stepsOpen = computed(() => asked.value || showSteps.value || installMethod.value === 'ios-share')

async function install() {
  if ((await runInstall()) === 'steps') asked.value = true
  else emit('prompted')
}
</script>

<template>
  <div class="body">
    <p class="text">
      <template v-if="strong">
        <b>You’re in a {{ browser.name }} tab.</b> The installed app keeps its own files, so what you save here
        stays in this tab, and a browser can clear a tab’s data. Install the app and use that: Export here, then Import in the app.
      </template>
      <template v-else-if="separate">
        <b>Install Ledgerful</b> and use it from your Home Screen: the installed app keeps your records safe on
        their own, apart from this tab, which a browser can clear.
      </template>
      <template v-else>
        <b>Install Ledgerful</b> for its own window. Your records carry over: the app and this tab share them.
      </template>
    </p>

    <p v-if="stepsOpen" class="steps">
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
    </p>

    <div class="btns">
      <button v-if="installMethod !== 'ios-share' && installMethod !== 'none' && !stepsOpen" class="btn btn-prominent" @click="install">
        Install
      </button>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.body {
  display: grid;
  gap: 0.5rem;
}

.text,
.steps {
  margin: 0;
}

.share {
  width: 1.1em;
  height: 1.1em;
  vertical-align: -0.2em;
}

.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.btns:empty {
  display: none;
}
</style>
