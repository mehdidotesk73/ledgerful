<script setup lang="ts">
// A card section's header, the same everywhere: the title, an ⓘ just right of it
// that shows / hides the section's explanation (slot `info`, a muted line under
// the header), and the section's action on the right (slot `action`, e.g. + Add).
// A muted line under the title (slot `sub`, e.g. a record's date) stays under it.
import { ref, useSlots } from 'vue'
import { Info } from '@lucide/vue'

defineProps<{ title: string; infoLabel?: string }>()
const slots = useSlots()
const open = ref(false)
</script>

<template>
  <header class="section-head">
    <div class="row">
      <h2 class="title">{{ title }}</h2>
      <button
        v-if="slots.info"
        type="button"
        class="info-btn"
        :class="{ on: open }"
        :aria-label="infoLabel ?? `About ${title}`"
        :aria-expanded="open"
        @click="open = !open"
      >
        <Info class="info-ic" aria-hidden="true" />
      </button>
      <div v-if="slots.action" class="action"><slot name="action" /></div>
    </div>
    <p v-if="slots.sub" class="sub muted small"><slot name="sub" /></p>
    <!-- the explanation: put each paragraph in its own <p> -->
    <div v-if="open && slots.info" class="info-text muted small"><slot name="info" /></div>
  </header>
</template>

<style scoped>
.section-head {
  margin-bottom: 0.4rem;
}

.row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
}

.title {
  margin: 0 !important;
  min-width: 0;
}

.info-btn {
  display: inline-grid;
  flex-shrink: 0;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: none;
  color: var(--mute);
  cursor: pointer;
}

.info-btn:hover,
.info-btn.on {
  color: var(--ink);
  background: var(--panel-2);
}

.info-ic {
  width: 17px;
  height: 17px;
  stroke-width: 1.75;
}

.action {
  display: flex;
  flex-shrink: 0;
  gap: 0.4rem;
  margin-left: auto;
}

.sub {
  margin: 0;
}

.info-text {
  margin: 0.3rem 0 0.6rem;
  line-height: 1.45;
}

.info-text :deep(p) {
  margin: 0 0 0.6rem;
}

.info-text :deep(p:last-child) {
  margin-bottom: 0;
}
</style>
