<script setup lang="ts">
// One forecast as a card: its name, the chart (records leading in, then a bar
// on each day something happens and the running total), the days-ahead presets
// (Future only), then two folds, closed at first: Legend (a two-row strip that
// scrolls sideways) and Notes (the finding — reaches $X / dips below zero —,
// where it starts from, and that it's a guide). Future shows it for the
// selected forecast (or the one being edited); Present for the one on Present.
import { computed, ref, watch } from 'vue'
import { ChevronDown } from '@lucide/vue'
import { HORIZON_PRESETS, type ProjectionFile, startValueCents } from '../../lib/finance'
import { atNum, dayNum, fmtDate, fmtDateTime, fmtMoney } from '../../lib/money'
import ForecastChart, { type Segment } from './ForecastChart.vue'
import { UI_INFO, colorFor, uiTypeOf } from './projectionText'
import { useTracker } from './useTracker'

/** `forecast` has its projections filled in (and linked amounts worked out). */
const props = withDefaults(defineProps<{ forecast: ProjectionFile; previewing?: boolean; presets?: boolean }>(), { presets: true })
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

// The folds: closed at first, and remembered on this device (for every forecast card).
function remembered(key: string) {
  const open = ref(false)
  try {
    open.value = localStorage.getItem(key) === 'open'
  } catch {
    /* storage blocked */
  }
  watch(open, (v) => {
    try {
      localStorage.setItem(key, v ? 'open' : 'closed')
    } catch {
      /* private mode: just this time */
    }
  })
  return open
}
const legendOpen = remembered('pocket-master:forecast-legend')
const notesOpen = remembered('pocket-master:forecast-notes')
const dips = computed(() => future.value.min.value < 0)

defineExpose({ future, chart })
</script>

<template>
  <section class="card forecast-card" :class="{ previewing }">
    <slot name="corner" />
    <h2 class="title">
      {{ forecast.name }}
      <span v-if="previewing" class="draft-tag">preview</span>
    </h2>
    <ForecastChart :past="chart.past" :start="chart.start" :days="chart.days" :segments="chart.segments" :values="chart.values" :legend="false" />
    <div v-if="presets" class="horizon" role="radiogroup" aria-label="Days ahead">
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

    <!-- Legend: closed at first; open, a two-row strip that scrolls sideways -->
    <button type="button" class="fold" :aria-expanded="legendOpen" @click="legendOpen = !legendOpen">
      Legend<ChevronDown class="chev" :class="{ open: legendOpen }" aria-hidden="true" />
    </button>
    <div v-if="legendOpen" class="legend small">
      <span><span class="key line"></span>Forecast</span>
      <span v-if="chart.past.length"><span class="key past-key"></span>Records</span>
      <span v-for="s in chart.segments" :key="s.id"><span class="key box" :style="{ background: s.color }"></span>{{ s.label }}</span>
    </div>

    <!-- Notes: the finding, where it starts, a guide not a promise -->
    <button type="button" class="fold" :aria-expanded="notesOpen" @click="notesOpen = !notesOpen">
      Notes<span v-if="dips" class="dip-dot" aria-label="(goes below zero)"></span><ChevronDown class="chev" :class="{ open: notesOpen }" aria-hidden="true" />
    </button>
    <div v-if="notesOpen" class="notes small">
      <p class="finding" :class="{ neg: dips }">{{ heading }}</p>
      <p class="muted">
        <template v-if="latest">
          From <b class="money">{{ fmtMoney(future.start.value) }}</b> ({{ startText }},
          {{ fmtDateTime(latest.at, { short: true }) }}) over {{ forecast.horizonDays }} days.
        </template>
        <template v-else>
          No records yet, so this starts from <b class="money">{{ fmtMoney(0) }}</b> today over {{ forecast.horizonDays }} days.
          Save a record on Present to start from your real balances.
        </template>
      </p>
      <p class="muted">A guide, not a promise.</p>
    </div>
  </section>
</template>

<style scoped>
.forecast-card {
  position: relative;
  min-width: 0; /* inside a grid (Present's stats): never wider than its column */
}

.card.previewing {
  outline: 1px dashed var(--projection);
  outline-offset: -1px;
}

.title {
  font-size: clamp(1.05rem, 4.4vw, 1.3rem) !important;
  line-height: 1.2;
  margin: 0 0 0.4rem;
  padding-right: 2rem; /* room for a corner button */
}

.draft-tag {
  margin-left: 0.3rem;
  padding: 0 0.4rem;
  border-radius: 999px;
  border: 1px solid var(--projection);
  color: var(--projection);
  font-family: var(--font-text);
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  vertical-align: middle;
}

.horizon {
  display: flex;
  justify-content: flex-end;
  gap: 0.3rem;
  margin-top: 0.5rem;
}

/* a fold's header: a quiet full-width row with a chevron */
.fold {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  width: 100%;
  margin-top: 0.4rem;
  padding: 0.35rem 0;
  border: none;
  border-top: 1px solid var(--line);
  background: none;
  color: var(--mute);
  font: inherit;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  text-align: left;
  cursor: pointer;
}

.fold:hover {
  color: var(--ink);
}

.chev {
  width: 0.95rem;
  height: 0.95rem;
  margin-left: auto;
  transition: transform 0.15s ease;
}

.chev.open {
  transform: rotate(180deg);
}

.dip-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--negative);
}

/* two rows, filled column by column, scrolling sideways */
.legend {
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: repeat(2, auto);
  grid-auto-columns: max-content;
  width: 100%;
  min-width: 0;
  gap: 0.3rem 1rem;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
  padding: 0.1rem 0 0.4rem;
}

.legend > span {
  white-space: nowrap;
}

.key {
  display: inline-block;
  vertical-align: middle;
  margin-right: 0.35rem;
}

.key.box {
  width: 10px;
  height: 10px;
  border-radius: 2px;
}

.key.line {
  width: 16px;
  border-top: 2.5px solid var(--ink);
}

.key.past-key {
  width: 16px;
  border-top: 2.5px solid var(--pos);
}

.notes p {
  margin: 0 0 0.35rem;
}

.finding {
  font-weight: 650;
  color: var(--ink);
}

.finding.neg {
  color: var(--negative);
}
</style>
