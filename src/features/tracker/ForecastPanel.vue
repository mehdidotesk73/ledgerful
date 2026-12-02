<script setup lang="ts">
// Edit a forecast's setup: its name, then two groups — Records (which lines of
// the latest record it starts from) and Projections (which of the library it
// adds up) — each a checklist with select-all / select-none, and how many days
// ahead it runs. Changes show on the chart above as you
// make them (v-model); nothing is stored until Save. Also delete (Duplicate is next to Edit / New).
import { computed, ref } from 'vue'
import { SquareCheck, SquareDashed } from '@lucide/vue'
import { HORIZON_PRESETS, MAX_HORIZON_DAYS, type ProjectionFile, startValueCents } from '../../lib/finance'
import { fmtCents, fmtDateTime } from '../../lib/money'
import { summarize } from './projectionText'
import DockPanel from './DockPanel.vue'
import { useTracker } from './useTracker'

const draft = defineModel<ProjectionFile>({ required: true })
const emit = defineEmits<{ (e: 'save'): void; (e: 'cancel'): void; (e: 'remove'): void }>()

const { latest, knownLines, library } = useTracker()
defineProps<{ isNew: boolean; canDelete: boolean }>()

function patch(p: Partial<ProjectionFile>) {
  draft.value = { ...draft.value, ...p }
}

// Lines offered: the latest record's first (with their values), then any others seen before.
const lineOptions = computed(() => {
  const inLatest = latest.value?.lines.map((l) => l.name.trim()).filter(Boolean) ?? []
  const seen = new Set(inLatest.map((n) => n.toLowerCase()))
  const older = knownLines.value.filter((n) => !seen.has(n.toLowerCase()))
  return [
    ...inLatest.map((name) => ({ name, value: latest.value!.lines.find((l) => l.name.trim() === name)!.amount, inLatest: true })),
    ...older.map((name) => ({ name, value: 0, inLatest: false })),
  ]
})

// Select all = every line, now and later (net equity); unticking one from there picks the rest.
function isPicked(name: string) {
  const s = draft.value.start
  return s.mode === 'all' || s.names.some((n) => n.toLowerCase() === name.toLowerCase())
}
function toggle(name: string) {
  const s = draft.value.start
  const names = s.mode === 'all' ? lineOptions.value.filter((l) => l.inLatest).map((l) => l.name) : s.names
  const on = names.some((n) => n.toLowerCase() === name.toLowerCase())
  patch({ start: { mode: 'lines', names: on ? names.filter((n) => n.toLowerCase() !== name.toLowerCase()) : [...names, name] } })
}
const allLines = () => patch({ start: { mode: 'all' } })
const noLines = () => patch({ start: { mode: 'lines', names: [] } })
const linesNote = computed(() => {
  const s = draft.value.start
  return s.mode === 'all' ? 'all lines (net equity)' : `${s.names.length} of ${lineOptions.value.length}`
})
// Projections: the library, ticked one by one.
const picked = (id: string) => draft.value.itemIds.includes(id)
function togglePick(id: string) {
  patch({ itemIds: picked(id) ? draft.value.itemIds.filter((x) => x !== id) : [...draft.value.itemIds, id] })
}
const choices = computed(() => library.value.map((item) => ({ item, s: summarize(item) })))
const allItems = () => patch({ itemIds: library.value.map((i) => i.id) })
const noItems = () => patch({ itemIds: [] })
const pickedCount = computed(() => draft.value.itemIds.filter((id) => library.value.some((i) => i.id === id)).length)

const startTotal = computed(() => (latest.value ? fmtCents(startValueCents(latest.value, draft.value.start)) : null))

function setDays(v: string | number) {
  const n = Math.round(Number(v))
  patch({ horizonDays: Number.isFinite(n) ? Math.min(MAX_HORIZON_DAYS, Math.max(1, n)) : 90 })
}

const error = ref('')
const confirmDelete = ref(false)
function save() {
  error.value = ''
  if (!draft.value.name.trim()) return void (error.value = 'Give it a name.')
  if (draft.value.start.mode === 'lines' && !draft.value.start.names.length) return void (error.value = 'Pick at least one line to start from.')
  emit('save')
}
function remove() {
  if (!confirmDelete.value) return void (confirmDelete.value = true)
  emit('remove')
}
</script>

<template>
  <DockPanel :title="isNew ? 'New forecast' : 'Edit forecast'" draft-key="forecast-edit" @close="emit('cancel')">
    <p class="muted small help">
      A forecast starts from your latest record and adds up its projections over the days ahead. Keep several, like
      one for everything and one for just checking and cards.
    </p>
    <label class="field">
      <span>Name</span>
      <input class="input" :value="draft.name" placeholder="e.g. Checking account" @input="patch({ name: ($event.target as HTMLInputElement).value })" />
    </label>

    <!-- Records: the lines it starts from -->
    <section class="group" aria-label="Records it starts from">
      <header class="group-head">
        <h3>Records</h3>
        <span class="muted small count">{{ linesNote }}</span>
        <button class="btn btn-sm btn-plain btn-icon" aria-label="Select all lines" title="Select all" @click="allLines"><SquareCheck aria-hidden="true" /></button>
        <button class="btn btn-sm btn-plain btn-icon" aria-label="Select no lines" title="Select none" @click="noLines"><SquareDashed aria-hidden="true" /></button>
      </header>
      <p class="muted small sub">Starts from the latest record{{ latest ? ` (${fmtDateTime(latest.at, { short: true })})` : '' }}.</p>
      <ul class="lines">
        <li v-for="l in lineOptions" :key="l.name">
          <label class="line">
            <input class="checkbox" type="checkbox" :checked="isPicked(l.name)" @change="toggle(l.name)" />
            <span class="name">{{ l.name }}</span>
            <span v-if="l.inLatest" class="money small" :class="{ neg: l.value < 0, pos: l.value > 0 }">{{ fmtCents(Math.round(l.value * 100), { sign: true }) }}</span>
            <span v-else class="muted small">not in latest</span>
          </label>
        </li>
        <li v-if="!lineOptions.length" class="muted small empty">No records yet. Lines appear here once you save one.</li>
      </ul>
      <p v-if="startTotal != null" class="muted small total">Starting total: <b class="money">{{ startTotal }}</b></p>
    </section>

    <!-- Projections: which of the library it adds up -->
    <section class="group" aria-label="Projections it adds up">
      <header class="group-head">
        <h3>Projections</h3>
        <span class="muted small count">{{ pickedCount }} of {{ library.length }}</span>
        <button class="btn btn-sm btn-plain btn-icon" aria-label="Select all projections" title="Select all" :disabled="!library.length" @click="allItems"><SquareCheck aria-hidden="true" /></button>
        <button class="btn btn-sm btn-plain btn-icon" aria-label="Select no projections" title="Select none" :disabled="!library.length" @click="noItems"><SquareDashed aria-hidden="true" /></button>
      </header>
      <ul v-if="choices.length" class="lines">
        <li v-for="c in choices" :key="c.item.id">
          <label class="line">
            <input class="checkbox" type="checkbox" :checked="picked(c.item.id)" @change="togglePick(c.item.id)" />
            <span class="name">{{ c.item.name || 'Unnamed' }} <span class="muted small">{{ c.s.detail }}</span></span>
            <span class="money small" :class="c.s.tone">{{ c.s.amount }}</span>
          </label>
        </li>
      </ul>
      <p v-else class="muted small empty">No projections yet. Add some under <b>Projections</b>, then tick them here.</p>
    </section>

    <div class="field">
      <span>Days ahead</span>
      <div class="days">
        <button v-for="h in HORIZON_PRESETS" :key="h" class="btn btn-sm btn-pill btn-ghost" :class="{ on: draft.horizonDays === h }" @click="setDays(h)">{{ h }}</button>
        <input class="input num" type="number" inputmode="numeric" min="1" :max="MAX_HORIZON_DAYS" :value="draft.horizonDays"
          aria-label="Days ahead" @change="setDays(($event.target as HTMLInputElement).value)" />
      </div>
    </div>

    <div v-if="!isNew" class="more">
      <button class="btn btn-tag danger" :disabled="!canDelete" @click="remove">{{ confirmDelete ? 'Tap again to delete' : 'Delete forecast' }}</button>
    </div>
    <p v-if="!isNew && !canDelete" class="muted small">This is your only forecast, so it can't be deleted.</p>
    <p v-if="error" class="err small" role="alert">{{ error }}</p>

    <template #footer>
      <button class="btn btn-ghost" @click="emit('cancel')">Cancel</button>
      <button class="btn btn-prominent" @click="save">{{ isNew ? 'Create' : 'Save' }}</button>
    </template>
  </DockPanel>
</template>

<style scoped>
.help {
  margin: 0 0 0.6rem;
}

.field {
  display: grid;
  gap: 0.25rem;
  margin-bottom: 0.65rem;
}

.field > span {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--mute);
}

/* Records and Projections: two clearly separate boxes */
.group {
  margin: 0 0 0.75rem;
  padding: 0.5rem 0.7rem 0.4rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-2);
}

.group-head {
  display: flex;
  align-items: center;
  gap: 0.2rem;
}

.group-head h3 {
  margin: 0 !important;
  font-size: 0.8rem !important;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--mute);
  font-family: var(--font-text) !important;
  font-weight: 700 !important;
}

.count {
  margin: 0 auto 0 0.5rem;
}

.sub {
  margin: 0 0 0.2rem;
}

.empty {
  padding: 0.4rem 0;
}

.lines {
  list-style: none;
  margin: 0;
  padding: 0;
}

.line {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 0.6rem;
  min-height: 40px;
  border-top: 1px solid var(--line);
}

.name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.total {
  margin: 0.3rem 0 0.1rem;
}

.days {
  display: grid;
  grid-template-columns: repeat(4, 1fr) 5.5rem;
  gap: 0.3rem;
}



.more {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.err {
  color: var(--negative);
}
</style>
