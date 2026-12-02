<script setup lang="ts">
// Future tab. Projections are a library (each its own file); a forecast starts
// from the latest record and adds up the projections it picks, one by one.
//
// Two editors, both docked panels that leave the chart visible and drive it live:
//   - Edit / New / Duplicate forecast  → ForecastPanel (name, starting lines, which
//     projections, days ahead); Duplicate picks the same projections ("… copy")
//   - a projection row / + Add → ProjectionPanel (type, fields, Add to forecasts)
// New things are drafts until saved: Cancel leaves nothing behind.
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue'
import { Copy, GripVertical, Link2, Pencil, Pin, Plus } from '@lucide/vue'
import { type ProjectionFile, type ProjectionItem, defaultProjection, newId } from '../../lib/finance'
import { followPointer } from '../../lib/followPointer'
import { resolveForecast } from '../../lib/library'
import { today } from '../../lib/money'
import SectionHead from '../../components/SectionHead.vue'
import ForecastCard from './ForecastCard.vue'
import ForecastPanel from './ForecastPanel.vue'
import ProjectionPanel from './ProjectionPanel.vue'
import { UI_INFO, colorFor, summarize, uiTypeOf } from './projectionText'
import { useTracker } from './useTracker'

const {
  projections,
  library,
  selected,
  presentForecast,
  selectedId,
  projectFor,
  resolve,
  saveProjection,
  deleteProjection,
  selectProjection,
  saveItem: storeItem,
  deleteItem,
  reorderItems,
} = useTracker()

// ---- editing state
const forecastEdit = ref<{ draft: ProjectionFile; isNew: boolean } | null>(null)
/** A projection being edited, and the forecasts it's to be in. */
const itemEdit = ref<{ draft: ProjectionItem; isNew: boolean; forecasts: string[] } | null>(null)

/** What's on screen: the saved forecast, or the one being edited, with any projection draft applied. */
const raw = computed<ProjectionFile | null>(() => {
  if (forecastEdit.value) return resolveForecast(forecastEdit.value.draft, library.value)
  const f = selected.value
  if (!f) return null
  const e = itemEdit.value
  if (!e) return f
  // The draft counts in this forecast only if it's ticked to be in it.
  const lib = library.value.some((i) => i.id === e.draft.id) ? library.value.map((i) => (i.id === e.draft.id ? e.draft : i)) : [...library.value, e.draft]
  const ids = e.forecasts.includes(f.id) ? [...new Set([...f.itemIds, e.draft.id])] : f.itemIds.filter((x) => x !== e.draft.id)
  return resolveForecast({ ...f, itemIds: ids }, lib)
})
/** Linked projections show (and chart) their amount as worked out from the records now. */
const shown = computed<ProjectionFile | null>(() => (raw.value ? resolve(raw.value) : null))
const future = computed(() => (shown.value ? projectFor(shown.value) : null))

// ---- chart colours: one per projection of the library, the same in every forecast.
const colorOf = computed(() => {
  const ids = library.value.map((i) => i.id)
  const e = itemEdit.value
  if (e && !ids.includes(e.draft.id)) ids.push(e.draft.id)
  return Object.fromEntries(ids.map((id, i) => [id, colorFor(i)]))
})
// ---- forecast: edit / new / duplicate / delete
const top = ref<HTMLElement>()
async function showChart() {
  await nextTick()
  top.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
function editForecast() {
  if (!selected.value) return
  itemEdit.value = null
  forecastEdit.value = { draft: JSON.parse(JSON.stringify(selected.value)), isNew: false }
  showChart()
}
function newForecast() {
  itemEdit.value = null
  forecastEdit.value = { draft: { ...defaultProjection(newId()), name: 'New forecast' }, isNew: true }
  showChart()
}
async function saveForecast() {
  const e = forecastEdit.value
  if (!e) return
  await saveProjection({ ...e.draft, name: e.draft.name.trim() })
  selectProjection(e.draft.id)
  forecastEdit.value = null
}
// A copy of the selected forecast as a new draft: its own id and projection ids,
// "… copy" as the name. Nothing is stored until Create, like New.
function duplicateForecast() {
  const f = selected.value
  if (!f) return
  itemEdit.value = null
  const copy = JSON.parse(JSON.stringify(f)) as ProjectionFile
  copy.id = newId()
  copy.name = `${f.name.trim() || 'Forecast'} copy` // picks the same projections from the library
  delete copy.onPresent // the copy doesn't take Present over
  forecastEdit.value = { draft: copy, isNew: true }
  showChart()
}
async function deleteForecast() {
  const e = forecastEdit.value
  if (!e) return
  await deleteProjection(e.draft.id)
  forecastEdit.value = null
}

// ---- projections (the library): add / edit / delete
const inWhich = (id: string) => projections.value.filter((f) => f.itemIds.includes(id))
function addProjection() {
  forecastEdit.value = null
  itemEdit.value = {
    draft: { kind: 'recurring', id: newId(), name: '', amount: 0, every: { n: 1, unit: 'month' }, start: today() },
    isNew: true,
    // a new projection starts in the forecast on screen
    forecasts: selected.value ? [selected.value.id] : [],
  }
  showChart()
}
function editProjection(item: ProjectionItem) {
  forecastEdit.value = null
  itemEdit.value = { draft: JSON.parse(JSON.stringify(item)), isNew: false, forecasts: inWhich(item.id).map((f) => f.id) }
  showChart()
}
async function saveItem() {
  const e = itemEdit.value
  if (!e) return
  await storeItem(e.draft, e.forecasts)
  itemEdit.value = null
}
async function removeItem() {
  const e = itemEdit.value
  if (!e) return
  await deleteItem(e.draft.id)
  itemEdit.value = null
}

// ---- On Present: one forecast at a time; turning it on here takes it off the one there now
const isOnPresent = computed(() => !!selected.value && presentForecast.value?.id === selected.value.id)
async function putOnPresent() {
  const f = selected.value
  if (f && !isOnPresent.value) await saveProjection({ ...f, onPresent: true })
}

// ---- drag to reorder (same feel as the record rows): the dragged row follows the
// pointer and swaps with a neighbour once it's past the neighbour's midpoint. The new
// order is saved when the drag ends. Arrow keys on the grip move a row by one.
const drag = reactive({ id: '', pointerId: -1, startY: 0, dy: 0 })
const dragOrder = ref<string[] | null>(null)
const rowEls = new Map<string, HTMLElement>()
function setRowEl(id: string, el: unknown) {
  if (el instanceof HTMLElement) rowEls.set(id, el)
  else rowEls.delete(id)
}
const heightOf = (id: string) => rowEls.get(id)?.getBoundingClientRect().height ?? 60
const canReorder = computed(() => !forecastEdit.value && !itemEdit.value)

async function saveOrder(ids: string[]) {
  if (ids.join() === library.value.map((i) => i.id).join()) return
  await reorderItems(ids)
}
let stopFollowing: (() => void) | null = null
onBeforeUnmount(() => stopFollowing?.())
function onGripDown(e: PointerEvent, id: string) {
  if (!canReorder.value || drag.id) return
  e.preventDefault()
  dragOrder.value = library.value.map((i) => i.id)
  Object.assign(drag, { id, pointerId: e.pointerId, startY: e.clientY, dy: 0 })
  stopFollowing = followPointer(e, onGripMove, onGripUp)
}
function onGripMove(e: PointerEvent) {
  const order = dragOrder.value
  if (!drag.id || !order) return
  drag.dy = e.clientY - drag.startY
  let i = order.indexOf(drag.id)
  while (drag.dy > 0 && i < order.length - 1) {
    const h = heightOf(order[i + 1])
    if (drag.dy <= h - drag.dy) break
    order.splice(i + 1, 0, order.splice(i, 1)[0])
    i++
    drag.startY += h
    drag.dy -= h
  }
  while (drag.dy < 0 && i > 0) {
    const h = heightOf(order[i - 1])
    if (-drag.dy <= h + drag.dy) break
    order.splice(i - 1, 0, order.splice(i, 1)[0])
    i--
    drag.startY -= h
    drag.dy += h
  }
}
async function onGripUp() {
  stopFollowing = null
  const order = dragOrder.value
  Object.assign(drag, { id: '', pointerId: -1, dy: 0 })
  if (order) await saveOrder([...order])
  dragOrder.value = null
}
async function onGripKey(e: KeyboardEvent, id: string) {
  if (!canReorder.value) return
  const ids = library.value.map((i) => i.id)
  const i = ids.indexOf(id)
  const j = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1
  if (j < 0 || j >= ids.length) return
  e.preventDefault()
  ids.splice(j, 0, ids.splice(i, 1)[0])
  await saveOrder(ids)
  nextTick(() => rowEls.get(id)?.querySelector<HTMLElement>('.grip')?.focus())
}

/** The library, in the order being dragged while a drag is on (a new projection's draft at the end). */
const ordered = computed(() => {
  const e = itemEdit.value
  const base = library.value.map((i) => (e && i.id === e.draft.id ? e.draft : i))
  const items = e?.isNew ? [...base, e.draft] : base
  const order = dragOrder.value
  if (!order) return items
  const byId = new Map(items.map((i) => [i.id, i]))
  return order.map((id) => byId.get(id)).filter((i): i is ProjectionItem => !!i)
})
const rows = computed(() =>
  ordered.value.map((item) => {
    const editing = itemEdit.value?.draft.id === item.id
    const ids = editing ? itemEdit.value!.forecasts : inWhich(item.id).map((f) => f.id)
    const names = projections.value.filter((f) => ids.includes(f.id)).map((f) => f.name)
    return {
      item,
      s: summarize(item),
      type: UI_INFO[uiTypeOf(item)].label + (item.kind === 'recurring' && item.link ? ' · linked to Past' : ''),
      editing,
      // in the forecast on screen? (the others are dimmed)
      here: !shown.value || shown.value.items.some((i) => i.id === item.id),
      where: names.length ? `In ${names.join(', ')}` : 'In no forecast',
    }
  }),
)
</script>

<template>
  <div ref="top" class="future">
    <!-- forecast -->
    <!-- the forecast: its picker and actions, then its chart, in one container -->
    <section class="card forecast-box" data-tour="forecasts" :class="{ previewing: forecastEdit || itemEdit }">
      <SectionHead title="Forecasts">
        <template #action>
          <button class="btn btn-sm btn-tag" data-tour="forecast-new" data-tour-hold @click="newForecast"><Plus class="ic" aria-hidden="true" />New</button>
        </template>
        <template #info>
          <p>
            A forecast starts from your latest record (all its lines, or the ones you pick) and adds up the
            projections it picks, to show where things are heading. It's a guide, not a promise.
          </p>
          <p>
            Keep several, or none: the app works on records alone. <b>On Present</b> picks the one shown on the
            Present tab.
          </p>
        </template>
      </SectionHead>
      <p v-if="!shown" class="muted small empty">No forecasts yet.</p>
      <div v-if="projections.length || forecastEdit" class="forecast-bar">
        <label class="pick">
          <select
            aria-label="Forecast"
            class="select"
            :value="selectedId"
            :disabled="!!forecastEdit"
            @change="selectProjection(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="x in projections" :key="x.id" :value="x.id">{{ x.name }}{{ x.id === presentForecast?.id ? ' · on Present' : '' }}</option>
            <option v-if="forecastEdit?.isNew" :value="forecastEdit.draft.id">{{ forecastEdit.draft.name || 'New forecast' }}</option>
          </select>
        </label>
        <button v-if="selected" class="btn btn-sm btn-tag" data-tour="forecast-edit" data-tour-hold @click="editForecast"><Pencil class="ic" aria-hidden="true" />Edit</button>
        <button v-if="selected" class="btn btn-sm btn-tag" @click="duplicateForecast"><Copy class="ic" aria-hidden="true" />Duplicate</button>
        <button
          v-if="selected"
          class="btn btn-sm btn-tag"
          :class="{ on: isOnPresent }"
          :aria-pressed="isOnPresent"
          :disabled="!selected || !!forecastEdit"
          :title="isOnPresent ? 'This forecast is on Present. Open another and tap this to show that one instead.' : 'Show this forecast on Present'"
          @click="putOnPresent"
        >
          <Pin class="ic" aria-hidden="true" />On Present
        </button>
      </div>

      <ForecastCard v-if="shown" :forecast="shown" :previewing="!!(forecastEdit || itemEdit)" flat />
    </section>

    <!-- projections -->
    <section class="card items" data-tour="projections">
      <SectionHead title="Projections">
        <template #action>
          <button class="btn btn-sm btn-tag" data-tour="projection-add" data-tour-hold :disabled="!!forecastEdit" @click="addProjection"><Plus class="ic" aria-hidden="true" />Add</button>
        </template>
        <template #info>
          <p>
            Amounts you expect: pay, rent, card spending and the like, recurring or one-time. The Past tab shows
            what past months looked like.
          </p>
          <p>
            All your projections are listed here<template v-if="shown">; dimmed ones aren’t in <b>{{ shown.name }}</b></template>.
            Tap one to edit it or pick which forecasts add it up; drag the grip to reorder.
          </p>
        </template>
      </SectionHead>
      <ul v-if="rows.length" class="list">
        <li
          v-for="r in rows"
          :key="r.item.id"
          :ref="(el) => setRowEl(r.item.id, el)"
          class="item"
          :class="{ dragging: drag.id === r.item.id, away: !r.here }"
          :style="drag.id === r.item.id ? { transform: `translateY(${drag.dy}px)` } : undefined"
        >
          <button
            class="grip"
            :disabled="!canReorder"
            :aria-label="`Move ${r.item.name || 'projection'} (drag, or use the arrow keys)`"
            @pointerdown="onGripDown($event, r.item.id)"
            @keydown="onGripKey($event, r.item.id)"
          >
            <GripVertical class="grip-ic" aria-hidden="true" />
          </button>
          <button class="row" :class="{ editing: r.editing }" :disabled="!!forecastEdit" @click="editProjection(r.item)">
            <span class="sw" :style="{ background: colorOf[r.item.id] }" aria-hidden="true"></span>
            <span class="kind">{{ r.type }}</span>
            <span class="name">{{ r.item.name || 'New projection' }}</span>
            <span class="amount money" :class="r.s.tone">{{ r.s.amount }}</span>
            <span class="detail muted small">{{ r.s.detail }}</span>
            <span v-if="r.s.linked" class="linked muted small"><Link2 class="link-ic" aria-label="Linked to Past" />{{ r.s.linked }}</span>
            <span class="where muted small">{{ r.where }}</span>
          </button>
        </li>
      </ul>
      <p v-else class="muted small">No projections yet.</p>
    </section>

    <ForecastPanel
      v-if="forecastEdit"
      v-model="forecastEdit.draft"
      :is-new="forecastEdit.isNew"
      @save="saveForecast"
      @cancel="forecastEdit = null"
      @remove="deleteForecast"
    />
    <ProjectionPanel
      v-if="itemEdit"
      v-model="itemEdit.draft"
      v-model:forecasts="itemEdit.forecasts"
      :result="future"
      :is-new="itemEdit.isNew"
      @save="saveItem"
      @remove="removeItem"
      @cancel="itemEdit = null"
    />
  </div>
</template>

<style scoped>
.future > * + * {
  margin-top: 1rem;
}

/* Phone: the picker takes its own row, Edit / New / Duplicate / On Present sit together below it.
   Wider: one row. */
.forecast-box {
  display: grid;
  gap: 0.9rem;
}

/* the dashed outline of a preview goes on the container (the chart inside is flat) */
.forecast-box.previewing {
  outline: 1px dashed var(--projection);
  outline-offset: -1px;
}

.forecast-box > :deep(.section-head) {
  margin-bottom: -0.5rem; /* the box's gap is for the picker and chart; keep the header close */
}

.empty {
  margin: 0;
}

.forecast-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 0.4rem;
}

.forecast-bar .pick {
  flex: 1 0 100%;
}

@media (min-width: 560px) {
  .forecast-bar .pick {
    flex: 1 1 12rem;
  }
}

/* narrow phones: the four actions keep one row by dropping their icons (labels stay) */
@media (max-width: 420px) {
  .forecast-bar .btn :deep(svg) {
    display: none;
  }
}

.pick {
  display: grid;
  gap: 0.15rem;
  min-width: 0;
}

.pick .select {
  min-height: 36px;
}


/* Compact buttons for this tab's toolbar and the projections header. */


.ic {
  width: 1rem;
  height: 1rem;
  stroke-width: 1.75;
}











.list {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--line);
}

.item {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  align-items: stretch;
  border-bottom: 1px solid var(--line);
  background: var(--panel);
}

.item.dragging {
  position: relative;
  z-index: 2;
  border-radius: var(--btn-radius);
  background: var(--panel-2);
  box-shadow: var(--shadow);
  outline: 1px solid var(--line);
}

.grip {
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  background: none;
  color: var(--mute);
  opacity: 0.6;
  cursor: grab;
  touch-action: none; /* the drag, not the page scroll, gets the touch */
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none; /* a long press on the grip is a drag, not a callout */
}

.grip:disabled {
  opacity: 0.2;
  cursor: default;
}

.dragging .grip {
  cursor: grabbing;
  opacity: 1;
}

.grip:focus-visible {
  outline: 2px solid var(--accent);
  opacity: 1;
}

.grip-ic {
  width: 1rem;
  height: 1rem;
}

.row {
  width: 100%;
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr) auto;
  grid-template-areas:
    'sw kind kind'
    'sw name amount'
    'sw detail detail'
    'sw linked linked'
    'sw where where';
  gap: 0 0.6rem;
  padding: 0.5rem 0.1rem;
  border: none;
  background: none;
  color: var(--ink);
  text-align: left;
}

.row:hover:not(:disabled),
.row.editing {
  background: var(--panel-2);
}

.row:disabled {
  opacity: 0.6;
}

.sw {
  grid-area: sw;
  align-self: stretch;
  width: 4px;
  border-radius: 2px;
}

.kind {
  grid-area: kind;
  font-size: 0.66rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--mute);
}

.name {
  grid-area: name;
  font-weight: 600;
  min-width: 0;
  overflow-wrap: anywhere;
}

.amount {
  grid-area: amount;
  font-weight: 700;
}

.amount.warn {
  color: var(--projection);
}

.detail {
  grid-area: detail;
}

.where {
  grid-area: where;
  font-size: 0.75rem;
}

/* a projection the forecast on screen doesn't add up */
.item.away .row {
  opacity: 0.5;
}

.item.away .row:hover,
.item.away .row.editing {
  opacity: 1;
}


.linked {
  grid-area: linked;
  display: flex;
  gap: 0.3rem;
  align-items: flex-start;
}

.link-ic {
  flex: none;
  width: 13px;
  height: 13px;
  margin-top: 0.15em;
}

.tag {
  display: inline-block;
  margin-right: 0.35rem;
  padding: 0 0.4rem;
  border-radius: 999px;
  background: var(--projection);
  color: var(--btn-primary-text);
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
}
</style>
