<script setup lang="ts">
import InfoTip from '../../components/InfoTip.vue'
import { computed, ref } from 'vue'
import { fmtDateTime, fmtMoney, fmtTime } from '../../lib/money'
import { storeState } from '../../lib/storage/store'
import BalanceSheet from './BalanceSheet.vue'
import RecordModal from './RecordModal.vue'
import { useTracker } from './useTracker'

const emit = defineEmits<{ (e: 'backup'): void }>()
const { records, latest, previous } = useTracker()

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

/**
 * Three stacked cards: a title, the value on the left and a short description on
 * the right of the same row. (The forecast lives on Future, not here.)
 */
interface Stat {
  label: string
  value: string
  tone?: 'pos' | 'neg'
  desc: string
  desc2?: string
}
const lineCount = (n: number) => `across ${n} line${n === 1 ? '' : 's'}`
const stats = computed<Stat[]>(() => {
  const l = latest.value
  if (!l) return []
  const prev = previous.value
  const change = prev ? l.left - prev.left : null
  const owned = l.lines.filter((x) => x.amount > 0).length
  const owed = l.lines.filter((x) => x.amount < 0).length
  return [
    {
      label: 'Net equity',
      value: fmtMoney(l.left),
      tone: l.left < 0 ? 'neg' : 'pos',
      desc: `as of ${when(l.at)}`,
      desc2: change != null ? `${fmtMoney(change, { sign: true })} since ${when(prev!.at, l.at)}` : undefined,
    },
    { label: 'Total owned', value: fmtMoney(l.assets), desc: lineCount(owned) },
    { label: 'Total owed', value: fmtMoney(l.liabilities), desc: lineCount(owed) },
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
        <section v-for="s in stats" :key="s.label" class="stat">
          <h3 class="stat-title">{{ s.label }}</h3>
          <div class="stat-row">
            <span class="stat-value money" :class="s.tone">{{ s.value }}</span>
            <span class="stat-desc">
              <span>{{ s.desc }}</span>
              <span v-if="s.desc2" class="stat-desc2">{{ s.desc2 }}</span>
            </span>
          </div>
        </section>
      </div>
      <div class="actions">
        <button class="btn" @click="openEdit">Edit latest</button>
        <button class="btn primary" @click="openNew">+ New record</button>
      </div>
      <BalanceSheet :record="latest" />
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
  gap: 0.6rem;
  margin-bottom: 1rem;
}

.stat {
  min-width: 0;
  padding: 0.75rem 1rem 0.85rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel);
}

.stat-title {
  margin: 0 0 0.2rem;
  font-family: inherit;
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--mute);
}

/* value on the left, description on the right of the same row */
.stat-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.1rem 0.75rem;
}

/* on a narrow screen the description drops under the value, still on the right */
.stat-desc {
  margin-left: auto;
}

.stat-value {
  font-family: var(--font-display);
  font-size: 1.7rem;
  font-weight: 600;
  line-height: 1.15;
  white-space: nowrap;
}

.stat-value.pos {
  color: var(--pos);
}

.stat-value.neg {
  color: var(--negative);
}

.stat-desc {
  display: grid;
  justify-items: end;
  text-align: right;
  color: var(--mute);
  font-size: 0.8rem;
  line-height: 1.35;
}

.stat-desc > span {
  white-space: nowrap;
}

.stat-desc2 {
  font-size: 0.75rem;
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
