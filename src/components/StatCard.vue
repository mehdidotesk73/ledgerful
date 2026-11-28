<script setup lang="ts">
// A minimal card for one figure: an optional title, the label (the figure
// itself, large) and an optional one-line description. `tone` colours the label.
defineProps<{ title?: string; label: string; description?: string; tone?: 'pos' | 'neg' }>()
</script>

<template>
  <section class="stat-card">
    <h3 v-if="title" class="title">{{ title }}</h3>
    <p class="label money" :class="tone">{{ label }}</p>
    <p v-if="description" class="desc">{{ description }}</p>
  </section>
</template>

<style scoped>
.stat-card {
  min-width: 0;
  padding: 0.8rem 1rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel);
}

.title {
  margin: 0 0 0.15rem;
  font-family: inherit;
  font-size: 0.82rem;
  font-weight: 500;
  color: var(--mute);
}

.label {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.65rem;
  font-weight: 600;
  line-height: 1.15;
  overflow-wrap: anywhere;
}

.label.pos {
  color: var(--pos);
}

.label.neg {
  color: var(--negative);
}

.desc {
  margin: 0.2rem 0 0;
  font-size: 0.8rem;
  color: var(--mute);
}
</style>
