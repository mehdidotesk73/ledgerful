<script setup lang="ts">
// A minimal card for one figure: an optional title, the label (the figure
// itself, large) and an optional description in a column on the right, behind a
// divider. `tone` colours the label; `size: 'sm'` for cards sharing a row.
// With `toggleable` the card is a button that shows or hides something (the
// parent decides what), with a chevron that follows `expanded`.
import { ChevronDown } from '@lucide/vue'

defineProps<{ title?: string; label: string; description?: string; tone?: 'pos' | 'neg'; size?: 'sm'; toggleable?: boolean; expanded?: boolean }>()
const emit = defineEmits<{ (e: 'toggle'): void }>()
</script>

<template>
  <component
    :is="toggleable ? 'button' : 'section'"
    :type="toggleable ? 'button' : undefined"
    class="stat-card"
    :class="[size, { 'has-desc': !!description }]"
    :aria-expanded="toggleable ? expanded : undefined"
    @click="toggleable && emit('toggle')"
  >
    <div class="main">
      <h3 v-if="title" class="title">
        {{ title }}<ChevronDown v-if="toggleable" class="chev" :class="{ open: expanded }" aria-hidden="true" />
      </h3>
      <p class="label money" :class="tone">{{ label }}</p>
    </div>
    <p v-if="description" class="desc">{{ description }}</p>
  </component>
</template>

<style scoped>
.stat-card {
  min-width: 0;
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: center;
  gap: 0.8rem;
  margin: 0;
  padding: 0.8rem 1rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel);
  color: inherit;
  font: inherit;
  text-align: left;
}

/* the description sits on the right, behind a divider */
.stat-card.has-desc {
  grid-template-columns: minmax(0, auto) minmax(0, 1fr);
}

button.stat-card {
  cursor: pointer;
}

button.stat-card:hover {
  background: var(--panel-2);
}

.main {
  min-width: 0;
}

.title {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  margin: 0 0 0.15rem;
  font-family: inherit;
  font-size: 0.82rem;
  font-weight: 500;
  color: var(--mute);
}

.chev {
  width: 0.9rem;
  height: 0.9rem;
  transition: transform 0.15s ease;
}

.chev.open {
  transform: rotate(180deg);
}

.label {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.65rem;
  font-weight: 600;
  line-height: 1.15;
  white-space: nowrap;
}

.sm .label {
  font-size: 1.2rem;
}

.label.pos {
  color: var(--pos);
}

.label.neg {
  color: var(--negative);
}

.desc {
  margin: 0;
  padding-left: 0.8rem;
  border-left: 1px solid var(--line);
  font-size: 0.8rem;
  line-height: 1.4;
  color: var(--mute);
  white-space: pre-line; /* a "\n" in the description starts a new line */
}
</style>
