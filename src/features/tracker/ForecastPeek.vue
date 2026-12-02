<script setup lang="ts">
// Present's glance at the future: the forecast marked "Show on Present", as a small
// chart with no axes, legend or text (records leading in, then the forecast).
// The expand button opens it in place into the full card (ForecastCard), and
// collapses it again. Open or closed is remembered on this device.
// With no forecast it shows the records alone (net equity), with nothing to
// expand; with no forecast and a single record there's nothing to draw, so it's hidden.
import { computed, ref, watch } from 'vue'
import { Maximize2, Minimize2 } from '@lucide/vue'
import { startValueCents } from '../../lib/finance'
import { atNum, dayNum } from '../../lib/money'
import ForecastCard from './ForecastCard.vue'
import ForecastChart from './ForecastChart.vue'
import { useTracker } from './useTracker'

const { presentForecast, records, latest, projectFor, resolve } = useTracker()

const PAST_DAYS = 120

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

/** The forecast on Present, with linked amounts worked out from the records now. It runs its own days ahead. */
const shown = computed(() => (presentForecast.value ? resolve(presentForecast.value) : null))

/** The small chart's lines only. */
const glance = computed(() => {
  const f = shown.value
  const l = latest.value
  if (!l) return null
  const from = dayNum(l.date) - PAST_DAYS
  if (!f) {
    // Records only: worth a line once there are two of them.
    if (records.value.length < 2) return null
    return {
      past: records.value.filter((r) => dayNum(r.date) >= from).map((r) => ({ x: atNum(r.at), y: startValueCents(r, { mode: 'all' }) / 100 })),
      start: { x: atNum(l.at), y: startValueCents(l, { mode: 'all' }) / 100 },
      days: [],
      segments: [],
      values: {},
    }
  }
  const future = projectFor(f)
  return {
    past: records.value.filter((r) => dayNum(r.date) >= from).map((r) => ({ x: atNum(r.at), y: startValueCents(r, f.start) / 100 })),
    start: { x: atNum(l.at), y: future.start.value },
    days: future.series.map((s) => ({ date: s.date, total: s.value })),
    // the line steps on the days projections land (no bars are drawn in the bare chart)
    segments: f.items.map((it) => ({ id: it.id, label: it.name, color: 'currentColor' })),
    values: future.contributions,
  }
})

</script>

<template>
  <template v-if="glance">
    <ForecastCard v-if="open && shown" :forecast="shown">
      <template #corner>
        <button class="btn btn-sm btn-plain btn-icon corner" aria-label="Collapse the forecast" :aria-expanded="true" @click="open = false">
          <Minimize2 aria-hidden="true" />
        </button>
      </template>
    </ForecastCard>
    <section v-else class="card peek" :class="{ alone: !shown }">
      <ForecastChart class="mini" :past="glance.past" :start="glance.start" :days="glance.days" :segments="glance.segments" :values="glance.values" :height="64" bare />
      <button v-if="shown" class="btn btn-sm btn-plain btn-icon corner" :aria-label="`Expand the forecast: ${shown?.name}`" :aria-expanded="false" @click="open = true">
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

.peek.alone {
  padding-right: 0.6rem; /* no expand button */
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
</style>
