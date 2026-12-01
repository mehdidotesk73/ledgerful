<script setup lang="ts">
// The latest record as a balance sheet: owned, owed, net equity. Tap a line to
// open it: its breakdown by category (if itemized), what's not itemized, and
// Itemize / Edit breakdown (the parent opens ItemizePanel).
import { computed, ref } from 'vue'
import { ChevronDown } from '@lucide/vue'
import type { BalanceRecord, RecordLine } from '../../lib/finance'
import { categoryTotals, itemsGap } from '../../lib/itemize'
import { fmtDateTime, fmtMoney } from '../../lib/money'

const props = defineProps<{ record: BalanceRecord }>()
const emit = defineEmits<{ (e: 'itemize', line: RecordLine): void }>()

// Sorted by sign; $0 rows are left out (they don't move anything).
const assets = computed(() => props.record.lines.filter((l) => l.amount > 0))
const liabilities = computed(() => props.record.lines.filter((l) => l.amount < 0))
const zeros = computed(() => props.record.lines.filter((l) => l.amount === 0))
const groups = computed(() => [
  { title: 'Owned', lines: assets.value, total: props.record.assets, totalLabel: 'Total owned' },
  { title: 'Owed', lines: liabilities.value, total: props.record.liabilities, totalLabel: 'Total owed' },
])

const open = ref<string | null>(null)
const toggle = (id: string) => (open.value = open.value === id ? null : id)
</script>

<template>
  <section class="card sheet">
    <h2>Balance sheet <span class="muted small">· {{ fmtDateTime(record.at) }}</span></h2>

    <template v-for="g in groups" :key="g.title">
      <h3 class="group">{{ g.title }}</h3>
      <div v-for="l in g.lines" :key="l.id" class="line" :class="{ open: open === l.id }">
        <button class="row" :aria-expanded="open === l.id" @click="toggle(l.id)">
          <span class="name">
            {{ l.name }}
            <span v-if="l.items?.length" class="tag small">{{ l.items.length }} item{{ l.items.length === 1 ? '' : 's' }}</span>
          </span>
          <span class="money">{{ fmtMoney(l.amount) }}</span>
          <ChevronDown class="chev" aria-hidden="true" />
        </button>
        <div v-if="open === l.id" class="detail">
          <template v-if="l.items?.length">
            <div v-for="c in categoryTotals(l.items)" :key="c.category" class="sub">
              <span>{{ c.category }}</span><span class="money">{{ fmtMoney(c.amount) }}</span>
            </div>
            <div class="sub gap" :class="{ none: itemsGap(l) === 0 }">
              <span>Not itemized</span><span class="money">{{ itemsGap(l) === 0 ? '—' : fmtMoney(itemsGap(l)) }}</span>
            </div>
          </template>
          <p v-else class="muted small none-yet">Not broken down yet.</p>
          <button class="btn small-btn" @click="emit('itemize', l)">{{ l.items?.length ? 'Edit breakdown' : 'Itemize' }}</button>
        </div>
      </div>
      <div v-if="!g.lines.length" class="row static muted small">None</div>
      <div class="row static total">
        <span>{{ g.totalLabel }}</span><span class="money">{{ fmtMoney(g.total) }}</span>
      </div>
    </template>

    <p v-if="zeros.length" class="zeros muted small">At {{ fmtMoney(0) }}: {{ zeros.map((z) => z.name).join(', ') }}</p>

    <div class="left-so-far">
      <span>Net equity</span>
      <span class="big money" :class="{ neg: record.left < 0 }">{{ fmtMoney(record.left) }}</span>
    </div>
  </section>
</template>

<style scoped>
.group {
  margin: 1rem 0 0.3rem !important;
  font-size: 0.8rem !important;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--mute);
  font-family: var(--font-text) !important;
  font-weight: 700 !important;
}

.line {
  border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
}

.row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  padding: 0.35rem 0;
  width: 100%;
  min-height: 2.4rem;
  border: none;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
}

.row.static {
  border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
  min-height: 0;
}

.name {
  min-width: 0;
  flex: 1;
  overflow-wrap: anywhere;
}

.tag {
  margin-left: 0.35rem;
  color: var(--mute);
  white-space: nowrap;
}

.chev {
  width: 0.95rem;
  height: 0.95rem;
  flex-shrink: 0;
  color: var(--mute);
  opacity: 0.55;
  transition: transform 0.15s ease;
}

.line.open .chev {
  transform: rotate(180deg);
  opacity: 1;
}

.detail {
  padding: 0 0 0.6rem 0.75rem;
  border-left: 2px solid var(--line);
  margin: 0 0 0.2rem 0.15rem;
}

.sub {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.2rem 1.7rem 0.2rem 0;
  font-size: 0.9rem;
}

.sub.gap {
  color: var(--mute);
  font-style: italic;
}

.none-yet {
  margin: 0.2rem 0 0;
}

.small-btn {
  margin-top: 0.4rem;
  min-height: 34px;
  padding: 0 0.8rem;
  font-size: 0.88rem;
}

.row.total {
  font-weight: 700;
  border-bottom: none;
}

.zeros {
  margin: 0.6rem 0 0;
}

.left-so-far {
  margin-top: 1rem;
  padding-top: 0.75rem;
  border-top: 2px solid var(--line);
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  font-weight: 700;
}

.big {
  font-family: var(--font-display);
  font-weight: 600;
  font-size: clamp(2rem, 9vw, 2.75rem);
  line-height: 1;
}
</style>
