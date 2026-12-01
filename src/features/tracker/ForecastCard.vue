<script setup lang="ts">
// One forecast as a card: the headline ("Net equity dips to … around …"), where
// it starts from, the chart (records leading in, then a bar on each day
// something happens and the running total), its legend, and the days-ahead
// presets. Future shows it for the selected forecast (or the one being edited);
// Present shows it when its small chart is expanded.
import { computed } from 'vue'
import { HORIZON_PRESETS, type ProjectionFile, startValueCents } from '../../lib/finance'
import { atNum, dayNum, fmtDate, fmtDateTime, fmtMoney } from '../../lib/money'
import ForecastChart, { type Segment } from './ForecastChart.vue'
import { UI_INFO, colorFor, uiTypeOf } from './projectionText'
import { useTracker } from './useTracker'

/** `forecast` has its projections filled in (and linked amounts worked out). */
const props = defineProps<{ forecast: ProjectionFile; previewing?: boolean }>()
const emit = defineEmits<{ (e: 'horizon', days: number): void }>()

const { records, latest, library, projectFor } = useTracker()

/** How far back the chart shows past records. */
const CHART_PAST_DAYS = 120

const future = computed(() => projectFor(props.forecast))

const subject = computed(() => (props.forecast.start.mode === 'all' ? 'Net equity' : props.forecast.name))
const heading = computed(() => {
  const f = future.value
  if (f.min.value < 0) return `${subject.value} dips to ${fmtMoney(f.min.value, { whole: true })} around ${fmtDate(f.min.date)}`
  return `${subject.value} reaches ${fmtMoney(f.end.value, { whole: true })} by ${fmtDate(f.end.date)}`
})
const startText = computed(() => {
  const s = props.forecast.start
  if (s.mode === 'all') return 'all lines'
  const n = s.names.length
  return n <= 3 ? s.names.join(', ') : `${s.names.slice(0, 2).join(', ')} and ${n - 2} more`
})

// One colour per projection of the library, the same in every forecast (a new one's draft goes last).
const colorOf = computed(() => {
  const ids = library.value.map((i) => i.id)
  for (const i of props.forecast.items) if (!ids.includes(i.id)) ids.push(i.id)
  return Object.fromEntries(ids.map((id, i) => [id, colorFor(i)]))
})

const chart = computed(() => {
  const f = future.value
  const l = latest.value
  const p = props.forecast
  // No records yet: the forecast starts at zero today, with no past to show.
  const from = l ? dayNum(l.date) - CHART_PAST_DAYS : Infinity
  const past = records.value.filter((r) => dayNum(r.date) >= from).map((r) => ({ x: atNum(r.at), y: startValueCents(r, p.start) / 100 }))
  // Bars: what each projection adds or takes away per period (the line carries the starting balance).
  const segments: Segment[] = p.items.map((it) => ({ id: it.id, label: it.name || UI_INFO[uiTypeOf(it)].label, color: colorOf.value[it.id] }))
  return {
    past,
    start: { x: l ? atNum(l.at) : dayNum(f.start.date), y: f.start.value },
    days: f.series.map((s) => ({ date: s.date, total: s.value })),
    segments,
    values: f.contributions,
  }
})

defineExpose({ future, chart })
</script>

<template>
  <section class="card forecast-card" :class="{ previewing }">
    <slot name="corner" />
    <h2 class="finding" :class="{ neg: future.min.value < 0 }">{{ heading }}</h2>
    <p class="muted small from">
      <template v-if="latest">
        From <b class="money">{{ fmtMoney(future.start.value) }}</b> ({{ startText }},
        {{ fmtDateTime(latest.at, { short: true }) }}) over {{ forecast.horizonDays }} days
      </template>
      <template v-else>
        No records yet, so this starts from <b class="money">{{ fmtMoney(0) }}</b> today over {{ forecast.horizonDays }} days.
        Save a record on Present to start from your real balances.
      </template>
      <span v-if="previewing" class="draft-tag">preview</span>
    </p>
    <ForecastChart :past="chart.past" :start="chart.start" :days="chart.days" :segments="chart.segments" :values="chart.values" />
    <div class="horizon" role="radiogroup" aria-label="Days ahead">
      <button
        v-for="h in HORIZON_PRESETS"
        :key="h"
        role="radio"
        class="btn btn-sm btn-pill btn-ghost"
        :aria-checked="forecast.horizonDays === h"
        :class="{ on: forecast.horizonDays === h }"
        @click="emit('horizon', h)"
      >
        {{ h }}d
      </button>
    </div>
    <p class="muted small fine">A guide, not a promise.</p>
  </section>
</template>

<style scoped>
.forecast-card {
  position: relative;
}

.card.previewing {
  outline: 1px dashed var(--projection);
  outline-offset: -1px;
}

.finding {
  font-size: clamp(1.1rem, 4.8vw, 1.45rem) !important;
  line-height: 1.2;
}

.finding.neg {
  color: var(--negative);
}

.from {
  margin: -0.2rem 0 0.6rem;
}

.draft-tag {
  margin-left: 0.3rem;
  padding: 0 0.4rem;
  border-radius: 999px;
  border: 1px solid var(--projection);
  color: var(--projection);
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
}

.horizon {
  display: flex;
  justify-content: flex-end;
  gap: 0.3rem;
  margin-top: 0.5rem;
}

.fine {
  margin: 0.4rem 0 0;
}
</style>
