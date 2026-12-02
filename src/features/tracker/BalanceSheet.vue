<script setup lang="ts">
// The latest record as a balance sheet: owned, owed, net equity. Read only: an
// itemized line taps open to show its breakdown by category and what's not
// itemized. Breakdowns are added and changed in the record sheet (Edit record).
// Below: a donut of the lines (their sizes now) and, if any line is itemized,
// a donut of the categories (all lines' items merged).
import { computed, ref } from 'vue'
import { ChevronDown, Pencil } from '@lucide/vue'
import type { BalanceRecord } from '../../lib/finance'
import { recordCategories } from '../../lib/analysis'
import { categoryTotals, itemsGap } from '../../lib/itemize'
import { fmtDateTime, fmtMoney } from '../../lib/money'
import SectionHead from '../../components/SectionHead.vue'
import { useChartColors } from './chartColors'
import DonutChart, { type DonutSlice } from './DonutChart.vue'

/** `editable` shows Edit in the top-right corner (emits `edit`; the parent opens the editor). */
const props = defineProps<{ record: BalanceRecord; editable?: boolean }>()
const emit = defineEmits<{ (e: 'edit'): void }>()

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

// ---- donuts: tap a slice's row to leave it out (just here, nothing is saved)
const { lineColor, categoryColor } = useChartColors()
const flip = (list: string[], n: string) => (list.includes(n) ? list.filter((x) => x !== n) : [...list, n])
const linesOff = ref<string[]>([])
const lineSlices = computed<DonutSlice[]>(() =>
  props.record.lines.filter((l) => l.amount !== 0).map((l) => ({ name: l.name, amount: l.amount, color: lineColor(l.name), off: linesOff.value.includes(l.name) })),
)
const linesTotal = computed(() => lineSlices.value.filter((s) => !s.off).reduce((t, s) => t + s.amount, 0))
const cats = computed(() => recordCategories(props.record))
const catsOff = ref<string[]>([])
const catSlices = computed<DonutSlice[]>(() =>
  cats.value.slices.map((c) => ({ name: c.name, amount: c.average, color: categoryColor(c.name), off: catsOff.value.includes(c.name) })),
)
const catsTotal = computed(() => catSlices.value.filter((s) => !s.off).reduce((t, s) => t + s.amount, 0))
</script>

<template>
  <section class="card sheet" data-tour="balance-sheet">
    <SectionHead title="Balance sheet" info-label="What is a record?">
      <template #sub>{{ fmtDateTime(record.at) }}</template>
      <template v-if="editable" #action>
        <button class="btn btn-sm btn-tag" data-tour="record-edit" data-tour-hold @click="emit('edit')"><Pencil aria-hidden="true" />Edit</button>
      </template>
      <template #info>
        <p>
          A record is a snapshot of your money on one day: a list of what you have (positive amounts, like
          bank balances) and what you owe (negative amounts, like card balances and bills due). The app adds
          them up: <b>total owned</b>, <b>total owed</b>, and the difference, your <b>net equity</b>.
        </p>
        <p>
          Save a new record whenever you check your accounts. The latest one is your Present live position, the
          earlier ones are your Past, and Future looks ahead from the latest one.
        </p>
        <p>A line marked with items has a breakdown by category: tap it to see it.</p>
      </template>
    </SectionHead>

    <template v-for="g in groups" :key="g.title">
      <h3 class="group">{{ g.title }}</h3>
      <div v-for="l in g.lines" :key="l.id" class="line" :class="{ open: open === l.id }">
        <button v-if="l.items?.length" class="row" :aria-expanded="open === l.id" @click="toggle(l.id)">
          <span class="name">
            {{ l.name }}
            <span class="tag small">{{ l.items.length }} item{{ l.items.length === 1 ? '' : 's' }}</span>
          </span>
          <span class="money">{{ fmtMoney(l.amount) }}</span>
          <ChevronDown class="chev" aria-hidden="true" />
        </button>
        <div v-else class="row plain">
          <span class="name">{{ l.name }}</span>
          <span class="money">{{ fmtMoney(l.amount) }}</span>
        </div>
        <div v-if="open === l.id && l.items?.length" class="detail">
          <div v-for="c in categoryTotals(l.items)" :key="c.category" class="sub">
            <span>{{ c.category }}</span><span class="money">{{ fmtMoney(c.amount) }}</span>
          </div>
          <div class="sub gap">
            <span>Not itemized</span><span class="money">{{ itemsGap(l) === 0 ? '—' : fmtMoney(itemsGap(l)) }}</span>
          </div>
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

    <template v-if="lineSlices.length">
      <DonutChart class="sheet-donut" title="Lines" :slices="lineSlices" centre-label="Total" :centre-value="fmtMoney(linesTotal, { whole: true })" @toggle="(n) => (linesOff = flip(linesOff, n))" />
    </template>
    <template v-if="catSlices.length">
      <DonutChart class="sheet-donut" title="Categories" :slices="catSlices" centre-label="Itemized" :centre-value="fmtMoney(catsTotal, { whole: true })" @toggle="(n) => (catsOff = flip(catsOff, n))" />
      <p v-if="cats.notItemized" class="muted small not-itemized">Not itemized on those lines: {{ fmtMoney(cats.notItemized) }}</p>
    </template>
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

/* A line without a breakdown: same layout, nothing to open (room where the chevron would be). */
.row.plain {
  padding-right: 1.7rem;
}

.row.total {
  font-weight: 700;
  border-bottom: none;
}

.sheet-donut {
  margin-top: 1rem;
}

.not-itemized {
  margin: 0.4rem 0 0;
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
