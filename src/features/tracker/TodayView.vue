<script setup lang="ts">
import InfoTip from '../../components/InfoTip.vue'
import { computed, ref } from 'vue'
import type { RecordLine } from '../../lib/finance'
import type { LineItem } from '../../lib/itemize'
import { fmtDateTime, fmtMoney, fmtTime } from '../../lib/money'
import { storeState } from '../../lib/storage/store'
import BalanceSheet from './BalanceSheet.vue'
import StatCard from '../../components/StatCard.vue'
import ItemizePanel from './ItemizePanel.vue'
import RecordModal from './RecordModal.vue'
import { useTracker } from './useTracker'

const emit = defineEmits<{ (e: 'backup'): void }>()
const { records, latest, previous, categories, saveRecord } = useTracker()

// Itemize a line of the latest record (from the balance sheet). Saving rewrites that record.
const itemizing = ref<RecordLine | null>(null)
async function saveItems(items: LineItem[] | undefined) {
  const rec = latest.value
  const line = itemizing.value
  itemizing.value = null
  if (!rec || !line) return
  const lines = rec.lines.map((l) => {
    if (l.id !== line.id) return l
    const { items: _old, ...rest } = l
    return items ? { ...rest, items } : rest
  })
  await saveRecord(rec.at, lines, rec.at)
}

const showModal = ref(false)
const editLatest = ref(false)

function openNew() {
  editLatest.value = false
  showModal.value = true
}
function openEdit() {
  editLatest.value = true
  showModal.value = true
}
/** "Nov 26, 2:05 PM", or just "2:05 PM" when it's the same day as `ref`. */
const when = (at: string, ref?: string) => (ref && ref.slice(0, 10) === at.slice(0, 10) ? fmtTime(at) : fmtDateTime(at, { short: true }))

/** Three stacked StatCards: Net equity (with when, and the change since the record before), owned, owed. */
const stats = computed(() => {
  const l = latest.value
  if (!l) return []
  const prev = previous.value
  const change = prev ? l.left - prev.left : null
  return [
    {
      title: 'Net equity',
      label: fmtMoney(l.left),
      tone: (l.left < 0 ? 'neg' : 'pos') as 'pos' | 'neg',
      description: `as of ${when(l.at)}` + (change != null ? ` · ${fmtMoney(change, { sign: true })} since ${when(prev!.at, l.at)}` : ''),
    },
    { title: 'Total owned', label: fmtMoney(l.assets) },
    { title: 'Total owed', label: fmtMoney(l.liabilities) },
  ]
})

const exportNudge = computed(() => {
  if (records.value.length < 2 || storeState.backend !== 'opfs') return null
  if (!storeState.lastExport) return 'You haven’t backed up yet.'
  const days = Math.floor((Date.now() - Date.parse(storeState.lastExport)) / 86_400_000)
  return days >= 14 ? `Last backup was ${days} days ago.` : null
})
</script>

<template>
  <div class="today">
    <div v-if="exportNudge" class="nudge small">
      {{ exportNudge }} Your data lives only on this device.
      <button class="link" @click="emit('backup')">Back up now →</button>
    </div>

    <template v-if="latest">
      <div class="stats">
        <StatCard v-for="s in stats" :key="s.title" v-bind="s" />
      </div>
      <div class="actions">
        <button class="btn" @click="openEdit">Edit latest</button>
        <button class="btn primary" @click="openNew">+ New record</button>
      </div>
      <BalanceSheet :record="latest" @itemize="(l) => (itemizing = l)" />
      <ItemizePanel
        v-if="itemizing"
        :key="itemizing.id"
        :line-name="itemizing.name"
        :line-amount="itemizing.amount"
        :items="itemizing.items"
        :suggestions="categories"
        @save="saveItems"
        @close="itemizing = null"
      />
    </template>

    <section v-else class="card empty">
      <div class="head-row">
        <h2>Start with your first record</h2>
        <InfoTip label="What is a record?">
          A record is a snapshot of your money on one day: a list of what you have (positive amounts, like
          bank balances) and what you owe (negative amounts, like card balances and bills due). The app adds
          them up: <b>total owned</b>, <b>total owed</b>, and the difference, your <b>net equity</b>.
          <br /><br />
          Save a new record whenever you check your accounts. The latest one is your live position, the
          earlier ones are your past, and Future looks ahead from the latest one.
        </InfoTip>
      </div>
      <button class="btn primary" @click="openNew">+ New record</button>
      <p class="muted small hint">Have a backup? Open the menu (☰, top left) → Records → Import.</p>
    </section>

    <RecordModal v-if="showModal" :editing="editLatest && latest ? latest : undefined" @close="showModal = false" />
  </div>
</template>

<style scoped>
.stats {
  display: grid;
  gap: 0.5rem;
  margin-bottom: 1rem;
}


.head-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 0.4rem;
  margin-bottom: 0.8rem;
}

.head-row h2 {
  margin: 0;
}

.head-row :deep(.info-text) {
  padding: 0.4rem 0 0.2rem;
}

.hint {
  margin: 0.75rem 0 0;
}

.actions {
  display: flex;
  gap: 0.5rem;
  justify-content: flex-end;
  margin-bottom: 1rem;
}

.empty p {
  margin: 0 0 0.75rem;
}

.nudge {
  margin-bottom: 1rem;
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--projection);
  border-radius: 0.6rem;
  background: color-mix(in srgb, var(--projection) 8%, transparent);
}

.link {
  background: none;
  border: none;
  color: var(--accent);
  font-weight: 700;
  padding: 0.25rem 0;
  font-size: inherit;
}
</style>
