<script setup lang="ts">
// The diff document: what a merge would change, before anything is written
// (lib/review.ts builds it). Additions green, deletions red and struck through,
// edits amber with old → new; items kept because this copy is newer are listed
// last, collapsed. The same document will show AI changesets.
import { computed, ref } from 'vue'
import type { Review, ReviewEntry } from '../../lib/review'

const props = defineProps<{ review: Review }>()

const changes = computed(() => props.review.entries.filter((e) => e.change !== 'kept'))
const kept = computed(() => props.review.entries.filter((e) => e.change === 'kept'))
const showKept = ref(false)

const summary = computed(() => {
  const c = props.review.counts
  const parts: string[] = []
  if (c.add) parts.push(`+${c.add} new`)
  if (c.edit) parts.push(`${c.edit} changed`)
  if (c.delete) parts.push(`−${c.delete} deleted`)
  if (c.kept) parts.push(`${c.kept} kept (yours is newer)`)
  if (c.same) parts.push(`${c.same} already the same`)
  return parts.join(' · ') || 'Nothing to change'
})

const mark = (e: ReviewEntry) => (e.change === 'add' ? '+' : e.change === 'delete' ? '−' : e.change === 'edit' ? '~' : '=')
</script>

<template>
  <div class="review">
    <p class="summary">{{ summary }}</p>

    <ul v-if="changes.length" class="entries">
      <li v-for="e in changes" :key="e.id" class="entry" :class="e.change">
        <p class="title"><span class="mark" aria-hidden="true">{{ mark(e) }}</span>{{ e.label }}</p>
        <ul v-if="e.details.length" class="details">
          <li v-for="(d, i) in e.details" :key="i" class="detail" :class="d.op">
            <span class="path">{{ d.path }}</span>
            <template v-if="d.op === 'edit'">
              <del class="from">{{ d.from }}</del><span class="arrow" aria-hidden="true">→</span><ins class="to">{{ d.to }}</ins>
            </template>
            <del v-else-if="d.op === 'remove'" class="from">− {{ d.from }}</del>
            <ins v-else class="to">+ {{ d.to }}</ins>
          </li>
        </ul>
      </li>
    </ul>
    <p v-else class="muted small">Merging changes nothing here.</p>

    <template v-if="kept.length">
      <button class="kept-toggle small" :aria-expanded="showKept" @click="showKept = !showKept">
        {{ showKept ? 'Hide' : 'Show' }} {{ kept.length }} kept as you have {{ kept.length === 1 ? 'it' : 'them' }}
      </button>
      <ul v-if="showKept" class="entries">
        <li v-for="e in kept" :key="e.id" class="entry kept">
          <p class="title"><span class="mark" aria-hidden="true">=</span>{{ e.label }}</p>
          <p class="reason small">{{ e.reason }}. The incoming version differs:</p>
          <ul v-if="e.details.length" class="details">
            <li v-for="(d, i) in e.details" :key="i" class="detail">
              <span class="path">{{ d.path }}</span>
              <span v-if="d.op === 'edit'">{{ d.from }} <span aria-hidden="true">→</span> yours {{ d.to }}</span>
              <span v-else-if="d.op === 'remove'">theirs has {{ d.from }}</span>
              <span v-else>yours has {{ d.to }}</span>
            </li>
          </ul>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.review {
  display: grid;
  gap: 0.5rem;
}

.summary {
  margin: 0;
  font-weight: 600;
}

.entries {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.4rem;
  max-height: 45dvh;
  overflow-y: auto;
}

.entry {
  padding: 0.45rem 0.6rem;
  border-radius: 0.45rem;
  border-left: 3px solid var(--line);
  background: var(--panel);
}

.entry.add {
  border-left-color: var(--pos);
  background: color-mix(in srgb, var(--pos) 9%, var(--panel));
}

.entry.delete {
  border-left-color: var(--negative);
  background: color-mix(in srgb, var(--negative) 9%, var(--panel));
}

.entry.delete .title {
  text-decoration: line-through;
}

.entry.edit {
  border-left-color: var(--accent-amber);
  background: color-mix(in srgb, var(--accent-amber) 8%, var(--panel));
}

.entry.kept {
  opacity: 0.85;
}

.title {
  margin: 0;
  font-weight: 600;
  font-size: 0.9rem;
}

.mark {
  display: inline-block;
  width: 1.1rem;
  font-family: ui-monospace, monospace;
}

.details {
  list-style: none;
  margin: 0.25rem 0 0 1.1rem;
  padding: 0;
  display: grid;
  gap: 0.15rem;
  font-size: 0.82rem;
}

.detail {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.35rem;
  align-items: baseline;
  overflow-wrap: anywhere;
}

.path {
  color: var(--mute);
}

.path::after {
  content: ':';
}

del.from {
  color: var(--negative);
}

ins.to {
  color: var(--pos);
  text-decoration: none;
}

.arrow {
  color: var(--mute);
}

.reason {
  margin: 0.15rem 0 0 1.1rem;
  color: var(--mute);
}

.kept-toggle {
  justify-self: start;
  padding: 0.2rem 0;
  border: none;
  background: none;
  color: var(--mute);
  text-decoration: underline;
}
</style>
