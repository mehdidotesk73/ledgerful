<script setup lang="ts">
// The install banner, shown whenever the app runs in a browser tab (never in
// the installed app). It starts as one thin line, a warning that a browser
// tab's data can be erased; a tap opens it to what installing means here and
// how (InstallBody). What it says depends on whether the installed app would
// keep its own files (lib/install.ts):
// - Chrome / Edge: tab and app share the files; "Not now" hides it for this visit.
// - Safari, and any browser on iPhone / iPad: the app keeps its own files, so
//   what's saved in this tab stays here. With records already in this tab it
//   can't be dismissed, and says how to move them (Export, then Import).
// ☰ → App → Install app runs the install dialog, or opens this banner with
// the steps when there's no dialog (showSteps).
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronDown, TriangleAlert } from '@lucide/vue'
import { browser, inApp, showSteps } from '../lib/install'
import InstallBody from './InstallBody.vue'

const props = defineProps<{ hasData: boolean }>()

const dismissed = ref(false)
const open = ref(false)
const strong = computed(() => browser.separateData && props.hasData)
const show = computed(() => !inApp.value && (strong.value || showSteps.value || !dismissed.value))
const title = computed(() => (strong.value ? 'Records in this tab can be erased' : 'Data in a browser tab can be erased'))

const root = ref<HTMLElement>()
watch(showSteps, async (on) => {
  if (!on) return
  dismissed.value = false
  open.value = true
  await nextTick()
  root.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
})

function notNow() {
  dismissed.value = true
  open.value = false
  showSteps.value = false
}
</script>

<template>
  <aside v-if="show" ref="root" class="install" :class="{ strong, open }" role="note">
    <button class="head" :aria-expanded="open" aria-controls="install-body" @click="open = !open">
      <TriangleAlert class="ic" aria-hidden="true" />
      <span class="title">{{ title }}</span>
      <ChevronDown class="chev" aria-hidden="true" />
    </button>
    <InstallBody v-if="open" id="install-body" class="inner" :strong="strong">
      <button v-if="!strong" class="btn btn-ghost" @click="notNow">Not now</button>
    </InstallBody>
  </aside>
</template>

<style scoped>
.install {
  --tone: var(--accent);
  margin-bottom: 1rem;
  border: 1px solid color-mix(in srgb, var(--tone) 55%, transparent);
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--tone) 9%, var(--panel));
  font-size: 0.9rem;
}

.install.strong {
  --tone: var(--projection);
}

.head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  min-height: 36px;
  padding: 0.3rem 0.75rem;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.ic {
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--tone);
}

.title {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chev {
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--mute);
  transition: transform 0.2s;
}

.open .chev {
  transform: rotate(180deg);
}

.inner {
  padding: 0 0.9rem 0.75rem;
}

@media (prefers-reduced-motion: reduce) {
  .chev {
    transition: none;
  }
}
</style>
