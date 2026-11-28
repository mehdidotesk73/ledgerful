<script setup lang="ts">
// A label you can tap to see more: a small pop-up above it (phones have no
// hover). Tap again, tap elsewhere or press Esc to close. `align` keeps the
// pop-up inside the screen for a label at the left or right edge.
import { onBeforeUnmount, onMounted, ref } from 'vue'

withDefaults(defineProps<{ align?: 'left' | 'right'; label: string }>(), { align: 'left' })
const open = ref(false)
const root = ref<HTMLElement>()

function onDoc(e: Event) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false
}
onMounted(() => {
  document.addEventListener('click', onDoc)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDoc)
  document.removeEventListener('keydown', onKey)
})
</script>

<template>
  <span ref="root" class="tap-tip" :class="align">
    <button type="button" class="tt-btn" :aria-label="label" :aria-expanded="open" @click="open = !open">
      <slot />
    </button>
    <span v-if="open" class="tt-pop" role="tooltip"><slot name="tip" /></span>
  </span>
</template>

<style scoped>
.tap-tip {
  position: relative;
  display: inline-flex;
  min-width: 0;
}

.tt-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-height: 30px;
  min-width: 0;
  padding: 0 0.2rem;
  border: none;
  border-radius: 0.35rem;
  background: none;
  color: inherit;
  font: inherit;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tt-btn:hover,
.tt-btn[aria-expanded='true'] {
  background: var(--panel-2);
}

.tt-pop {
  position: absolute;
  bottom: calc(100% + 6px);
  z-index: 50;
  display: grid;
  gap: 0.15rem;
  width: max-content;
  max-width: min(16rem, 80vw);
  padding: 0.45rem 0.6rem;
  border: 1px solid var(--line);
  border-radius: 0.5rem;
  background: var(--panel);
  color: var(--ink);
  font-size: 0.78rem;
  line-height: 1.4;
  white-space: normal;
  box-shadow: 0 6px 18px rgba(var(--shadow-rgb), 0.35);
}

.left .tt-pop {
  left: 0;
}

.right .tt-pop {
  right: 0;
}
</style>
