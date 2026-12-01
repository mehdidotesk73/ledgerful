<script setup lang="ts">
// Present's glance at the future: the forecast selected on Future, as a small
// chart with no axes, legend or text (records leading in, then the forecast).
// The expand button opens it in place into the full card (ForecastCard), and
// collapses it again. Open or closed is remembered on this device.
import { computed, ref, watch } from 'vue'
import { Maximize2, Minimize2 } from '@lucide/vue'
import { startValueCents } from '../../lib/finance'
import { atNum, dayNum } from '../../lib/money'
import ForecastCard from './ForecastCard.vue'
import ForecastChart from './ForecastChart.vue'
import { useTracker } from './useTracker'

const { selected, records, latest, projectFor, resolve, saveProjection } = useTracker()

const KEY = 'pocket-master:present-forecast'
const open = ref(read() === 'open')
function read() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}
watch(open, (v) => {
  try {
    localStorage.setItem(KEY, v ? 'open' : 'closed')
  } catch {
    /* private mode: just this time */
  }
})

/** The selected forecast, with linked amounts worked out from the records now. */
const shown = computed(() => (selected.value ? resolve(selected.value) : null))

/** The small chart's lines only. */
const glance = computed(() => {
  const f = shown.value
  const l = latest.value
  if (!f || !l) return null
  const future = projectFor(f)
  const from = dayNum(l.date) - 120
  return {
    past: records.value.filter((r) => dayNum(r.date) >= from).map((r) => ({ x: atNum(r.at), y: startValueCents(r, f.start) / 100 })),
    start: { x: atNum(l.at), y: future.start.value },
    days: future.series.map((s) => ({ date: s.date, total: s.value })),
    // the line steps on the days projections land (no bars are drawn in the bare chart)
    segments: f.items.map((it) => ({ id: it.id, label: it.name, color: 'currentColor' })),
    values: future.contributions,
  }
})

async function setHorizon(h: number) {
  const f = selected.value
  if (f && f.horizonDays !== h) await saveProjection({ ...f, horizonDays: h })
}
</script>

<template>
  <template v-if="shown && glance">
    <ForecastCard v-if="open" :forecast="shown" @horizon="setHorizon">
      <template #corner>
        <button class="btn btn-sm btn-plain btn-icon corner" aria-label="Collapse the forecast" :aria-expanded="true" @click="open = false">
          <Minimize2 aria-hidden="true" />
        </button>
      </template>
    </ForecastCard>
    <section v-else class="card peek">
      <ForecastChart class="mini" :past="glance.past" :start="glance.start" :days="glance.days" :segments="glance.segments" :values="glance.values" :height="64" bare />
      <button class="btn btn-sm btn-plain btn-icon corner" :aria-label="`Expand the forecast: ${shown.name}`" :aria-expanded="false" @click="open = true">
        <Maximize2 aria-hidden="true" />
      </button>
    </section>
  </template>
</template>

<style scoped>
.peek {
  position: relative;
  padding: 0.5rem 2.4rem 0.5rem 0.6rem;
}

.mini {
  pointer-events: none;
}

.corner {
  position: absolute;
  top: 0.45rem;
  right: 0.45rem;
  color: var(--mute);
}

/* the full card's headline keeps clear of the collapse button */
:deep(.forecast-card .finding) {
  padding-right: 2rem;
}
</style>
