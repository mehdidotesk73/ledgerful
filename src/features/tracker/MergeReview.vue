<script setup lang="ts">
// The diff document: what a merge would change, before anything is written
// (lib/review.ts builds it). Plain JSON-like text, one entry per line, in a
// short scrolling panel: added lines green with "+", deleted lines red with
// "−", unchanged lines as context, and notes for items kept because yours is
// newer. The same document will show AI changesets.
import { computed } from 'vue'
import type { Review } from '../../lib/review'

const props = defineProps<{ review: Review }>()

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

const sign = { add: '+', del: '−', same: ' ', note: ' ' } as const
</script>

<template>
  <div class="review">
    <p class="summary">{{ summary }}</p>
    <div v-if="review.lines.length" class="doc" role="region" aria-label="Changes Merge would make" tabindex="0">
      <div v-for="(l, i) in review.lines" :key="i" class="ln" :class="l.op">
        <span class="sign" aria-hidden="true">{{ sign[l.op] }}</span><span class="txt">{{ l.text || ' ' }}</span>
      </div>
    </div>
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

/* About 12 lines tall, then it scrolls. */
.doc {
  max-height: calc(12 * 1.5em + 0.8rem);
  overflow: auto;
  padding: 0.4rem 0;
  border: 1px solid var(--line);
  border-radius: 0.45rem;
  background: var(--bg);
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 0.75rem;
  line-height: 1.5;
}

.ln {
  display: flex;
  min-width: max-content;
  padding: 0 0.6rem 0 0.3rem;
  white-space: pre;
}

.sign {
  width: 1.1em;
  flex: none;
  text-align: center;
}

.ln.add {
  background: color-mix(in srgb, var(--pos) 16%, transparent);
  color: var(--pos);
}

.ln.del {
  background: color-mix(in srgb, var(--negative) 16%, transparent);
  color: var(--negative);
}

.ln.same {
  color: var(--mute);
}

.ln.note {
  color: var(--mute);
  font-style: italic;
}
</style>
