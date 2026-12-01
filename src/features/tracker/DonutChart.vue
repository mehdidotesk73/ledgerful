<script setup lang="ts">
// A donut of how a set of amounts splits by size. Hand-rolled SVG.
// The legend lists every part; tapping a row leaves it out (or brings it back),
// so the donut and the centre total follow what's included. The legend sits in
// a panel to the right of the donut, as tall as the donut, and scrolls; it can
// be tucked away to the side (remembered for every donut on this device).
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

const props = defineProps<{ slices: DonutSlice[]; centreLabel: string; centreValue: string }>()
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
    <svg viewBox="0 0 200 200" role="img" :aria-label="`${centreLabel} ${centreValue}`">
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
    <div class="side">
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
/* The donut on the left, the legend panel on the right at the donut's height. */
.donut {
  --size: 9.5rem;
  display: grid;
  grid-template-columns: var(--size) minmax(0, 1fr);
  gap: 0.6rem;
  align-items: start;
}

.donut.closed {
  grid-template-columns: 1fr auto;
}

svg {
  width: var(--size);
  height: var(--size);
  display: block;
}

.donut.closed svg {
  justify-self: center;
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

.side {
  position: relative;
  min-width: 0;
  height: var(--size);
  display: flex;
}

.donut.closed .side {
  height: auto;
}

.hide {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 0.4rem;
  background: var(--panel);
  color: var(--mute);
}

.donut.closed .hide {
  position: static;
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
  padding: 0 0 0 0.5rem;
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  border-left: 1px solid var(--line);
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

/* leave room for the hide button beside the first row (name and amount) */
.legend li:first-child button {
  padding-right: 34px;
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
