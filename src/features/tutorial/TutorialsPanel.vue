<script setup lang="ts">
// Help → Tutorials: the guided tours to pick from. Tapping one closes this and
// starts it from its first step. Ones not written yet show as coming.
import { onBeforeUnmount, onMounted } from 'vue'
import { ChevronRight } from '@lucide/vue'
import { TUTORIALS, type Tutorial } from './useTutorial'

const emit = defineEmits<{ (e: 'close'): void; (e: 'start', id: string): void }>()

/** Steps a person goes through (the welcome page and the endings don't count). */
const stepsIn = (t: Tutorial) => t.run.filter((e) => !['welcome', 'end', 'module-end'].includes(typeof e === 'string' ? e : e.id)).length

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <section class="panel" role="dialog" aria-modal="true" aria-label="Tutorials">
      <header class="head">
        <h2>Tutorials</h2>
        <button class="btn btn-plain btn-icon x" aria-label="Close" @click="emit('close')">✕</button>
      </header>
      <ul class="list">
        <li v-for="t in TUTORIALS" :key="t.id">
          <button class="item" :disabled="!t.run.length" @click="emit('start', t.id)">
            <span class="name">{{ t.title }}</span>
            <span class="about muted small">{{ t.about }}</span>
            <span class="meta small">{{ t.run.length ? `${stepsIn(t)} steps` : 'Coming soon' }}</span>
            <ChevronRight v-if="t.run.length" class="go" aria-hidden="true" />
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: var(--backdrop);
}

@media (min-width: 40rem) {
  .overlay {
    align-items: center;
  }
}

.panel {
  width: min(34rem, 100%);
  max-height: min(85dvh, 40rem);
  display: flex;
  flex-direction: column;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: var(--radius) var(--radius) 0 0;
  box-shadow: var(--shadow);
  padding-bottom: env(safe-area-inset-bottom, 0px);
}

@media (min-width: 40rem) {
  .panel {
    border-radius: var(--radius);
  }
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.8rem 0.5rem 0.5rem 1rem;
  border-bottom: 1px solid var(--line);
}

.head h2 {
  margin: 0;
  font-size: 1.2rem;
}

.x {
  color: var(--mute);
}

.list {
  list-style: none;
  margin: 0;
  padding: 0.4rem 0.6rem 0.8rem;
  overflow-y: auto;
}

.item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    'name go'
    'about go'
    'meta go';
  gap: 0.1rem 0.6rem;
  align-items: center;
  width: 100%;
  padding: 0.75rem 0.5rem;
  border: none;
  border-bottom: 1px solid var(--line);
  background: none;
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.item:hover:not(:disabled) {
  background: var(--panel-2);
}

.item:disabled {
  cursor: default;
  opacity: 0.55;
}

.name {
  grid-area: name;
  font-weight: 650;
}

.about {
  grid-area: about;
}

.meta {
  grid-area: meta;
  color: var(--accent);
  font-weight: 600;
}

.go {
  grid-area: go;
  width: 18px;
  height: 18px;
  color: var(--mute);
}
</style>
