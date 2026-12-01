<script setup lang="ts">
// Edit a forecast's setup: its name, which lines of the latest record it starts
// from, which projections of the library it adds up (ticked one by one), and
// how many days ahead it runs. Changes show on the chart above as you
// make them (v-model); nothing is stored until Save. Also delete (Duplicate is next to Edit / New).
import { computed, ref } from 'vue'
import { HORIZON_PRESETS, MAX_HORIZON_DAYS, type ProjectionFile, startValueCents } from '../../lib/finance'
import { fmtCents, fmtDateTime } from '../../lib/money'
import { summarize } from './projectionText'
import DockPanel from './DockPanel.vue'
import { useTracker } from './useTracker'

const draft = defineModel<ProjectionFile>({ required: true })
const emit = defineEmits<{ (e: 'save'): void; (e: 'cancel'): void; (e: 'remove'): void }>()

const { latest, knownLines, library, presentForecast } = useTracker()
const props = defineProps<{ isNew: boolean; canDelete: boolean }>()

/** Present shows one forecast. The one there now can't be switched off (pick another forecast instead). */
const isOnPresent = computed(() => !props.isNew && presentForecast.value?.id === draft.value.id)
const showOnPresent = computed({
  get: () => isOnPresent.value || !!draft.value.onPresent,
  set: (on: boolean) => patch({ onPresent: on || undefined }),
})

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

const pickLines = computed({
  get: () => draft.value.start.mode === 'lines',
  set: (on: boolean) =>
    patch({ start: on ? { mode: 'lines', names: lineOptions.value.filter((l) => l.inLatest).map((l) => l.name) } : { mode: 'all' } }),
})
function isPicked(name: string) {
  const s = draft.value.start
  return s.mode === 'all' || s.names.some((n) => n.toLowerCase() === name.toLowerCase())
}
function toggle(name: string) {
  const s = draft.value.start
  if (s.mode !== 'lines') return
  patch({ start: { mode: 'lines', names: isPicked(name) ? s.names.filter((n) => n.toLowerCase() !== name.toLowerCase()) : [...s.names, name] } })
}
// Projections: the library, ticked one by one.
const picked = (id: string) => draft.value.itemIds.includes(id)
function togglePick(id: string) {
  patch({ itemIds: picked(id) ? draft.value.itemIds.filter((x) => x !== id) : [...draft.value.itemIds, id] })
}
const choices = computed(() => library.value.map((item) => ({ item, s: summarize(item) })))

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

    <div class="field">
      <span>Starts from the latest record{{ latest ? ` (${fmtDateTime(latest.at, { short: true })})` : '' }}</span>
      <div class="seg" role="radiogroup" aria-label="Starting lines">
        <button role="radio" :aria-checked="!pickLines" :class="{ on: !pickLines }" @click="pickLines = false">All lines (net equity)</button>
        <button role="radio" :aria-checked="pickLines" :class="{ on: pickLines }" @click="pickLines = true">Pick lines</button>
      </div>
    </div>
    <ul v-if="pickLines" class="lines">
      <li v-for="l in lineOptions" :key="l.name">
        <label class="line">
          <input class="checkbox" type="checkbox" :checked="isPicked(l.name)" @change="toggle(l.name)" />
          <span class="name">{{ l.name }}</span>
          <span v-if="l.inLatest" class="money small" :class="{ neg: l.value < 0, pos: l.value > 0 }">{{ fmtCents(Math.round(l.value * 100), { sign: true }) }}</span>
          <span v-else class="muted small">not in latest</span>
        </label>
      </li>
      <li v-if="!lineOptions.length" class="muted small">No records yet. Lines appear here once you save one.</li>
    </ul>
    <p v-if="startTotal != null" class="muted small total">Starting total: <b class="money">{{ startTotal }}</b></p>

    <div class="field">
      <span>Projections it adds up ({{ draft.itemIds.filter((id) => library.some((i) => i.id === id)).length }} of {{ library.length }})</span>
    </div>
    <ul v-if="choices.length" class="lines picks">
      <li v-for="c in choices" :key="c.item.id">
        <label class="line">
          <input class="checkbox" type="checkbox" :checked="picked(c.item.id)" @change="togglePick(c.item.id)" />
          <span class="name">{{ c.item.name || 'Unnamed' }} <span class="muted small">{{ c.s.detail }}</span></span>
          <span class="money small" :class="c.s.tone">{{ c.s.amount }}</span>
        </label>
      </li>
    </ul>
    <p v-else class="muted small total">No projections yet. Add some under <b>Projections</b>, then tick them here.</p>

    <label class="present">
      <input v-model="showOnPresent" class="checkbox" type="checkbox" :disabled="isOnPresent" />
      <span>
        <b>Show on Present</b>
        <span class="muted small">{{
          isOnPresent ? 'This is the forecast on Present. To change it, open another forecast and tick this there.' : 'Present shows this forecast, at its days ahead, instead of the one there now.'
        }}</span>
      </span>
    </label>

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

.seg {
  display: grid;
  grid-template-columns: 1.3fr 1fr;
  border: 1px solid var(--btn-border);
  border-radius: var(--btn-radius);
  overflow: hidden;
}

.seg button {
  min-height: 38px;
  border: none;
  background: var(--btn-bg);
  color: var(--btn-text);
  font-weight: 550;
  font-size: 0.86rem;
}

.seg button + button {
  border-left: 1px solid var(--btn-border);
}

.seg button.on {
  background: var(--btn-primary-bg);
  color: var(--btn-primary-text);
}

.lines {
  list-style: none;
  margin: -0.3rem 0 0.25rem;
  padding: 0;
  border-top: 1px solid var(--line);
}

.line {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 0.6rem;
  min-height: 42px;
  border-bottom: 1px solid var(--line);
}

.name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.total {
  margin: 0.3rem 0 0.65rem;
}

.present {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.6rem;
  align-items: start;
  margin: 0 0 0.75rem;
}

.present > span {
  display: grid;
  gap: 0.1rem;
}

.picks {
  margin-bottom: 0.65rem;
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
