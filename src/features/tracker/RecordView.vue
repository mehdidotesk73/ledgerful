<script setup lang="ts">
// A past record, read only: its balance sheet (with the donuts), the way
// Present shows the latest one. Edit record opens the editor (RecordModal),
// where it can be changed, itemized or deleted.
import { onBeforeUnmount, onMounted } from 'vue'
import type { BalanceRecord } from '../../lib/finance'
import { fmtDateTime } from '../../lib/money'
import BalanceSheet from './BalanceSheet.vue'

defineProps<{ record: BalanceRecord }>()
const emit = defineEmits<{ (e: 'edit'): void; (e: 'close'): void }>()

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => {
  document.addEventListener('keydown', onKey)
  // The page scrolls on <html> (it has overflow-x: hidden), so lock both, or the page behind scrolls.
  document.documentElement.style.overflow = 'hidden'
  document.body.style.overflow = 'hidden'
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey)
  document.documentElement.style.overflow = ''
  document.body.style.overflow = ''
})
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <div class="panel" role="dialog" aria-modal="true" :aria-label="`Record of ${fmtDateTime(record.at)}`">
      <header class="head">
        <h2>Record</h2>
        <button class="x" aria-label="Close" @click="emit('close')">✕</button>
      </header>
      <div class="body">
        <BalanceSheet :record="record" />
      </div>
      <footer class="foot">
        <button class="btn ghost" @click="emit('close')">Close</button>
        <button class="btn primary" @click="emit('edit')">Edit record</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
/* Not ".sheet": scoped styles reach a child component's root, and BalanceSheet's root is .sheet. */
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: var(--backdrop);
  display: flex;
  align-items: center;
  justify-content: center;
}

.panel {
  background: var(--bg);
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

@media (min-width: 40rem) {
  .panel {
    width: min(34rem, calc(100vw - 2rem));
    height: auto;
    max-height: calc(100dvh - 3rem);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    box-shadow: var(--shadow);
  }
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: max(0.6rem, env(safe-area-inset-top)) 0.5rem 0.4rem 1rem;
  border-bottom: 1px solid var(--line);
  background: var(--panel);
}

@media (min-width: 40rem) {
  .head {
    padding-top: 0.6rem;
  }
}

.head h2 {
  margin: 0;
  font-size: 1.2rem;
}

.x {
  width: var(--tap);
  height: var(--tap);
  border: none;
  background: none;
  color: var(--mute);
  font-size: 1.3rem;
}

.body {
  flex: 1;
  min-height: 0; /* lets it shrink to the sheet and scroll, instead of growing past it */
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 0.75rem;
}

.foot {
  display: flex;
  gap: 0.5rem;
  justify-content: flex-end;
  border-top: 1px solid var(--line);
  background: var(--panel-2);
  padding: 0.6rem 1rem max(0.75rem, env(safe-area-inset-bottom));
}

.foot .btn {
  flex: 1;
  max-width: 12rem;
}
</style>
