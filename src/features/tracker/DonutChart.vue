<script setup lang="ts">
// A donut of how a set of amounts splits by size. Hand-rolled SVG.
// The legend lists every part; tapping a row leaves it out (or brings it back),
// so the donut and the centre total follow what's included. Two columns, each
// with a header row: the title ("Lines", "Categories") over the donut, and the
// collapse button over the legend. The legend is as tall as the donut and
// scrolls; collapsed, only its header (the button) stays.
import { computed, ref, watch } from 'vue'
import { PanelRightClose, PanelRightOpen } from '@lucide/vue'
import { fmtMoney } from '../../lib/money'

export interface DonutSlice {
  name: string
  /** Signed amount, shown in the legend; its size sets the slice. */
  amount: number
  color: string
  /** Left out: listed (struck) but not drawn or counted. */
  off?: boolean
}

const props = defineProps<{ slices: DonutSlice[]; centreLabel: string; centreValue: string; title?: string }>()
const emit = defineEmits<{ (e: 'toggle', name: string): void }>()

const included = computed(() => props.slices.filter((s) => !s.off))
const size = computed(() => included.value.reduce((s, x) => s + Math.abs(x.amount), 0))
const R = 70
const W = 26
const C = 2 * Math.PI * R
const arcs = computed(() => {
  let acc = 0
  return included.value.map((s) => {
    const frac = size.value ? Math.abs(s.amount) / size.value : 0
    const arc = { ...s, dash: `${Math.max(0, frac * C - (included.value.length > 1 ? 1.5 : 0))} ${C}`, offset: -acc * C }
    acc += frac
    return arc
  })
})
const LEGEND_KEY = 'pocket-master:donut-legend'
const legendOpen = ref(read() !== 'hidden')
function read() {
  try {
    return localStorage.getItem(LEGEND_KEY)
  } catch {
    return null
  }
}
watch(legendOpen, (open) => {
  try {
    localStorage.setItem(LEGEND_KEY, open ? 'shown' : 'hidden')
  } catch {
    /* private mode: just this time */
  }
})
const share = (s: DonutSlice) => (s.off || !size.value ? '' : `${((Math.abs(s.amount) / size.value) * 100).toFixed(Math.abs(s.amount) / size.value < 0.1 ? 1 : 0)}%`)
</script>

<template>
  <div class="donut" :class="{ closed: !legendOpen }">
    <div class="chart-col">
      <div class="head">
        <h3 v-if="title" class="title">{{ title }}</h3>
      </div>
      <svg viewBox="0 0 200 200" role="img" :aria-label="`${title ? title + ': ' : ''}${centreLabel} ${centreValue}`">
        <circle cx="100" cy="100" :r="R" fill="none" :stroke-width="W" class="track" />
        <circle
          v-for="a in arcs"
          :key="a.name"
          cx="100"
          cy="100"
          :r="R"
          fill="none"
          :stroke-width="W"
          :stroke-dasharray="a.dash"
          :stroke-dashoffset="a.offset"
          :style="{ stroke: a.color }"
          transform="rotate(-90 100 100)"
        />
        <text x="100" y="94" text-anchor="middle" class="c-label">{{ centreLabel }}</text>
        <text x="100" y="116" text-anchor="middle" class="c-value">{{ centreValue }}</text>
      </svg>
    </div>
    <div class="side">
      <div class="head">
        <button
          type="button"
          class="hide"
          :aria-expanded="legendOpen"
          :aria-label="legendOpen ? 'Hide the legend' : 'Show the legend'"
          @click="legendOpen = !legendOpen"
        >
          <PanelRightClose v-if="legendOpen" class="hide-ic" aria-hidden="true" />
          <PanelRightOpen v-else class="hide-ic" aria-hidden="true" />
        </button>
      </div>
      <ul v-if="legendOpen" class="legend" aria-label="Tap a line to leave it out or bring it back">
        <li v-for="s in slices" :key="s.name">
          <button type="button" :class="{ off: s.off }" :aria-pressed="!s.off" @click="emit('toggle', s.name)">
            <span class="sw" :style="{ background: s.color }"></span>
            <span class="name">{{ s.name }}</span>
            <span class="detail"><span class="money amt">{{ fmtMoney(s.amount) }}</span><span v-if="share(s)" class="pct"> · {{ share(s) }}</span></span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
/* Two columns, each a header row then its body: title + donut, button + legend. */
.donut {
  --size: 9.5rem;
  --head: 28px;
  display: grid;
  grid-template-columns: var(--size) minmax(0, 1fr);
  gap: 0 0.6rem;
  align-items: start;
}

.donut.closed {
  grid-template-columns: minmax(0, 1fr) auto;
}

.head {
  height: var(--head);
  display: flex;
  align-items: center;
  margin-bottom: 0.3rem;
}

.title {
  margin: 0 !important;
  font-size: 0.8rem !important;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--mute);
  font-family: var(--font-text) !important;
  font-weight: 700 !important;
  white-space: nowrap;
}

svg {
  width: var(--size);
  height: var(--size);
  display: block;
}

.donut.closed svg {
  margin: 0 auto;
}

/* collapsed: the legend column is just its header, but its divider still runs the widget's height */
.donut.closed .side {
  align-self: stretch;
}

.track {
  stroke: var(--line);
}

.c-label {
  fill: var(--mute);
  font-size: 12px;
}

.c-value {
  fill: var(--ink);
  font-size: 17px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

/* The legend column: the divider runs its full height, header included; the
   collapse button sits at the left of the header. */
.side {
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding-left: 0.5rem;
  border-left: 1px solid var(--line);
}

.hide {
  display: grid;
  place-items: center;
  width: var(--head);
  height: var(--head);
  padding: 0;
  border: none;
  border-radius: 0.4rem;
  background: none;
  color: var(--mute);
}

.hide:hover,
.hide:focus-visible {
  color: var(--ink);
  background: var(--panel-2);
}

.hide-ic {
  width: 1.05rem;
  height: 1.05rem;
}

.legend {
  list-style: none;
  margin: 0;
  padding: 0;
  height: var(--size);
  min-width: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
}

/* two lines per row: swatch · name, then the amount · share */
.legend button {
  width: 100%;
  display: grid;
  grid-template-columns: 9px minmax(0, 1fr);
  grid-template-areas:
    'sw name'
    '.  detail';
  align-items: center;
  column-gap: 0.4rem;
  padding: 0.3rem 0.35rem;
  border: none;
  border-radius: 0.4rem;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: 0.84rem;
  line-height: 1.3;
  text-align: left;
}

.legend button:hover {
  background: var(--panel-2);
}

.legend button.off {
  color: var(--mute);
}

.legend button.off .name,
.legend button.off .amt {
  text-decoration: line-through;
}

.legend button.off .sw {
  opacity: 0.35;
}

.sw {
  grid-area: sw;
  width: 9px;
  height: 9px;
  border-radius: 2px;
}

.name {
  grid-area: name;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail {
  grid-area: detail;
  font-size: 0.8rem;
  color: var(--mute);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
