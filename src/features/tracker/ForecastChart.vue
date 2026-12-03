<script setup lang="ts">
// Forecast chart: what happens on each day, as bars, with the forecast as a line
// through the end of each month, and past records leading into it.
//
// Bars are drawn on the days something happens, one day wide, and don't care which
// projection it is: all the money in that day is one green bar up from zero, all
// the money out one red bar down. Tap a bar for which projections make it up.
// The line is the forecast at the end of each month (and at the forecast's last
// day), point to point: where the balance is heading, not every payday's jump.
//
// To read the forecast, drag along the slim track under the chart (a tick on it
// for each month end): the readout shows the forecast at that month end, the
// stretch it covers (the day after the last point, through that day), and every
// projection landing in it, dated. Your finger isn't covering it. A mouse can
// also just hover the chart.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { monthEndIndexes, periodRows } from '../../lib/finance'
import { dayNum, fmtAxis, fmtDate, fmtMoney, fromDayNum, monthFromIndex, monthIndex, monthLabel, ymd } from '../../lib/money'

export interface Segment {
  id: string
  label: string
  color: string
}

const props = withDefaults(
  defineProps<{
    /** Past records: x = day number (fractional for time of day), y = starting total then. */
    past: { x: number; y: number }[]
    /** Where the forecast starts. */
    start: { x: number; y: number }
    /** Forecast days, aligned with every `values` array. */
    days: { date: string; total: number }[]
    /** The starting-balance segment and one per projection. */
    segments: Segment[]
    /** Per segment id, its running total by each forecast day; bars show the change per period. */
    values: Record<string, number[]>
    height?: number
    /** Just the lines (records, then the forecast): no axes, bars, legend or readout. For a glance (Present). */
    bare?: boolean
    /** false when the page shows the legend itself (ForecastCard folds it away). */
    legend?: boolean
  }>(),
  { height: 240, bare: false, legend: true },
)

const wrap = ref<HTMLElement>()
const width = ref(320)
let ro: ResizeObserver | undefined
onMounted(() => {
  if (!wrap.value) return
  width.value = wrap.value.clientWidth || 320
  ro = new ResizeObserver((entries) => {
    const w = Math.round(entries[0].contentRect.width)
    if (w > 0) width.value = w
  })
  ro.observe(wrap.value)
})
onBeforeUnmount(() => ro?.disconnect())

const pad = computed(() => (props.bare ? { l: 4, r: 4, t: 6, b: 6 } : { l: 56, r: 10, t: 12, b: 26 }))

/** Days on which any projection changes the total (each gets a bar). */
function eventDays(n: number, segments: Segment[], values: Record<string, number[]>): number[] {
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    for (const s of segments) {
      const run = values[s.id] ?? []
      if (Math.abs((run[i] ?? 0) - (i > 0 ? (run[i - 1] ?? 0) : 0)) >= 0.005) {
        out.push(i)
        break
      }
    }
  }
  return out
}

function niceStep(range: number, target: number) {
  const raw = range / Math.max(1, target)
  const mag = 10 ** Math.floor(Math.log10(raw || 1))
  const n = raw / mag
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag
}

const geom = computed(() => {
  const W = width.value
  const H = props.height
  const idx = eventDays(props.days.length, props.segments, props.values)
  const bars = idx.map((i) => {
    const prev = i - 1
    let up = 0
    let down = 0
    const parts = props.segments.map((s) => {
      const run = props.values[s.id] ?? []
      const v = Math.round(((run[i] ?? 0) - (prev >= 0 ? (run[prev] ?? 0) : 0)) * 100) / 100
      if (v >= 0) up += v
      else down += v
      return { ...s, v }
    })
    up = Math.round(up * 100) / 100
    down = Math.round(down * 100) / 100
    return { i, x: dayNum(props.days[i].date), date: props.days[i].date, total: props.days[i].total, parts, up, down }
  })

  // The line: the forecast at the start, at the end of each month, and on its last day.
  // Each point covers the days since the one before: the forecast's first day (the
  // day after the start) through its own day, end inclusive.
  const endIdx = monthEndIndexes(props.days.map((d) => d.date))
  const ends = endIdx.map((i, k) => {
    const from = k ? endIdx[k - 1] + 1 : 0
    return {
      x: dayNum(props.days[i].date),
      y: props.days[i].total,
      date: props.days[i].date,
      from: props.days[from]?.date ?? props.days[i].date,
      /** Where the stretch starts from: the point before. */
      before: k ? props.days[endIdx[k - 1]].total : props.start.y,
      rows: periodRows(bars.filter((b) => b.i >= from && b.i <= i)),
    }
  })

  const xs = [...props.past.map((p) => p.x), props.start.x, ...props.days.map((d) => dayNum(d.date))]
  let x0 = Math.min(...xs)
  let x1 = Math.max(...xs)
  if (x1 - x0 < 2) {
    x0 -= 1
    x1 += 1
  }
  // bare: the lines alone set the range (no bars drawn, no zero line), so the shape fills the space
  const ys = props.bare
    ? [...props.past.map((p) => p.y), props.start.y, ...ends.map((p) => p.y)]
    : [0, ...props.past.map((p) => p.y), props.start.y, ...ends.map((p) => p.y), ...bars.flatMap((b) => [b.up, b.down])]
  let y0 = Math.min(...ys)
  let y1 = Math.max(...ys)
  if (y1 === y0) {
    y0 -= 100
    y1 += 100
  }
  const step = niceStep(y1 - y0, 4)
  y0 = Math.floor(y0 / step) * step
  y1 = Math.ceil(y1 / step) * step

  const plotW = W - pad.value.l - pad.value.r
  const sx = (x: number) => pad.value.l + ((x - x0) / (x1 - x0)) * plotW
  const sy = (y: number) => pad.value.t + (1 - (y - y0) / (y1 - y0)) * (H - pad.value.t - pad.value.b)

  // One day wide (a little gap between neighbouring days), never thinner than 2px.
  const dayW = plotW / (x1 - x0)
  const bw = Math.max(2, Math.min(24, dayW * 0.8))

  const yTicks: number[] = []
  for (let v = y0; v <= y1 + step / 2; v += step) yTicks.push(Math.round(v * 100) / 100)

  const m0 = monthIndex(fromDayNum(Math.ceil(x0)))
  const m1 = monthIndex(fromDayNum(Math.floor(x1)))
  const months: { x: number; label: string }[] = []
  for (let mi = m0; mi <= m1 + 1; mi++) {
    const { y, m } = monthFromIndex(mi)
    const dn = dayNum(ymd(y, m, 1))
    if (dn >= x0 && dn <= x1) months.push({ x: dn, label: monthLabel(mi) })
  }
  const every = Math.ceil(months.length / Math.max(2, Math.floor(plotW / 48)))
  const xTicks = months.filter((_, i) => i % every === 0)

  const path = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join('')
  const pastPath = path([...props.past, props.start].filter((p, i, a) => i === a.length - 1 || p.x <= props.start.x))
  const linePath = path([props.start, ...ends])

  return { W, H, sx, sy, bw, bars, ends, yTicks, xTicks, pastPath, linePath, zeroY: sy(0) }
})

// ---- the readout: the month-end point nearest a place along the chart
const active = ref<number | null>(null)
/** Pick the point nearest px (chart coordinates). */
function pickAt(px: number) {
  const g = geom.value
  if (!g.ends.length) return
  let best = 0
  for (let k = 1; k < g.ends.length; k++) if (Math.abs(g.sx(g.ends[k].x) - px) < Math.abs(g.sx(g.ends[best].x) - px)) best = k
  active.value = best
}
/** A mouse over the chart (touch goes through the track, so a finger never hides the readout). */
function onHover(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  pickAt(e.clientX - (e.currentTarget as SVGElement).getBoundingClientRect().left)
}
function onHoverLeave(e: PointerEvent) {
  if (e.pointerType === 'mouse' && !scrubbing) active.value = null
}
// The track: press and drag along it; the readout stays after letting go, until a tap elsewhere.
let scrubbing = false
function onTrack(e: PointerEvent) {
  if (e.type === 'pointerdown') {
    scrubbing = true
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  } else if (!scrubbing) return
  pickAt(e.clientX - (wrap.value?.getBoundingClientRect().left ?? 0))
}
function onTrackEnd() {
  scrubbing = false
}
function onOutside(e: PointerEvent) {
  if (active.value != null && wrap.value && !wrap.value.contains(e.target as Node)) active.value = null
}
onMounted(() => document.addEventListener('pointerdown', onOutside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside))
const readout = computed(() => {
  const g = geom.value
  if (active.value == null || !g.ends[active.value]) return null
  const e = g.ends[active.value]
  return { e, x: g.sx(e.x), y: g.sy(e.y) }
})
/** Is this bar in the stretch on show? (the others dim) */
const inStretch = (x: number) => !readout.value || (x >= dayNum(readout.value.e.from) && x <= readout.value.e.x)
</script>

<template>
  <div ref="wrap" class="chart">
    <svg
      :width="geom.W"
      :height="geom.H"
      :viewBox="`0 0 ${geom.W} ${geom.H}`"
      role="img"
      aria-label="Forecast: money in and out on each day as bars, the forecast at each month end as a line"
      @pointermove="!bare && onHover($event)"
      @pointerleave="onHoverLeave"
    >
      <g v-if="!bare" class="grid">
        <g v-for="t in geom.yTicks" :key="'y' + t">
          <line :x1="pad.l" :x2="geom.W - pad.r" :y1="geom.sy(t)" :y2="geom.sy(t)" />
          <text :x="pad.l - 6" :y="geom.sy(t) + 4" text-anchor="end">{{ fmtAxis(t) }}</text>
        </g>
        <text v-for="t in geom.xTicks" :key="'x' + t.x" :x="geom.sx(t.x)" :y="geom.H - 6" text-anchor="middle">
          {{ t.label }}
        </text>
      </g>

      <!-- each day's money in (green, up) and out (red, down), whichever projections it comes from -->
      <g v-for="b in bare ? [] : geom.bars" :key="b.i" :class="{ dim: !inStretch(b.x) }">
        <rect
          v-if="b.up >= 0.005"
          class="bar-in"
          :x="geom.sx(b.x) - geom.bw / 2"
          :width="geom.bw"
          :y="geom.sy(b.up)"
          :height="Math.max(1, geom.zeroY - geom.sy(b.up))"
          rx="1.5"
        />
        <rect
          v-if="b.down <= -0.005"
          class="bar-out"
          :x="geom.sx(b.x) - geom.bw / 2"
          :width="geom.bw"
          :y="geom.zeroY"
          :height="Math.max(1, geom.sy(b.down) - geom.zeroY)"
          rx="1.5"
        />
      </g>

      <line v-if="!bare" class="zero" :x1="pad.l" :x2="geom.W - pad.r" :y1="geom.zeroY" :y2="geom.zeroY" />

      <!-- past records, then the forecast total -->
      <path v-if="past.length" :d="geom.pastPath" class="past" />
      <circle v-for="(p, i) in past" :key="'p' + i" :cx="geom.sx(p.x)" :cy="geom.sy(p.y)" r="2.6" class="past-dot" />
      <path :d="geom.linePath" class="total" />
      <circle :cx="geom.sx(start.x)" :cy="geom.sy(start.y)" r="3.2" class="start-dot" />
      <circle v-for="p in geom.ends" :key="'e' + p.x" :cx="geom.sx(p.x)" :cy="geom.sy(p.y)" r="2.6" class="start-dot" />

      <line v-if="readout" class="cross" :x1="readout.x" :x2="readout.x" :y1="pad.t" :y2="geom.H - pad.b" />
      <circle v-if="readout" :cx="readout.x" :cy="readout.y" r="5" class="focus-dot" />
    </svg>

    <!-- drag along it to read each day (ticks: days with a bar) -->
    <div
      v-if="!bare && geom.ends.length"
      class="track"
      :style="{ marginLeft: `${pad.l}px`, width: `${geom.W - pad.l - pad.r}px` }"
      role="slider"
      aria-label="Drag to read the forecast at each month end"
      :aria-valuemin="0"
      :aria-valuemax="geom.ends.length - 1"
      :aria-valuenow="active ?? 0"
      tabindex="0"
      @pointerdown="onTrack"
      @pointermove="onTrack"
      @pointerup="onTrackEnd"
      @pointercancel="onTrackEnd"
      @keydown.left.prevent="active = Math.max(0, (active ?? 1) - 1)"
      @keydown.right.prevent="active = Math.min(geom.ends.length - 1, (active ?? -1) + 1)"
    >
      <span class="rail"></span>
      <span v-for="e in geom.ends" :key="'t' + e.x" class="tick" :style="{ left: `${geom.sx(e.x) - pad.l}px` }"></span>
      <span v-if="readout" class="thumb" :style="{ left: `${readout.x - pad.l}px` }"></span>
    </div>

    <!-- under the track, not over the chart: the chart stays in view while reading -->
    <div v-if="readout" class="readout">
      <div class="row head-row">
        Forecast <span class="when">{{ fmtDate(readout.e.date, { short: true }) }}</span>
        <b class="money">{{ fmtMoney(readout.e.y, { whole: true }) }}</b>
      </div>
      <div class="span muted">
        {{ fmtDate(readout.e.from, { short: true }) }} – {{ fmtDate(readout.e.date, { short: true }) }} · from {{ fmtMoney(readout.e.before, { whole: true }) }}
      </div>
      <div v-if="readout.e.rows.length" class="rows">
        <div v-for="(r, k) in readout.e.rows" :key="k" class="row part">
          <span class="name">{{ r.label }}</span>
          <span class="when">{{ r.date ? fmtDate(r.date, { short: true }) : `${r.count}×` }}</span>
          <b class="money" :class="r.amount >= 0 ? 'pos' : 'neg'">{{ fmtMoney(r.amount, { whole: true }) }}</b>
        </div>
      </div>
      <div v-else class="muted">Nothing planned.</div>
    </div>

    <div v-if="!bare && legend" class="legend small">
      <span><span class="key line"></span>Forecast, month ends</span>
      <span v-if="past.length"><span class="key past-key"></span>Records</span>
      <span><span class="key box in"></span>Money in</span>
      <span><span class="key box out"></span>Money out</span>
    </div>
  </div>
</template>

<style scoped>
.chart {
  position: relative;
  width: 100%;
  min-width: 0;
}

svg {
  display: block;
  touch-action: pan-y;
  user-select: none;
}

.grid line {
  stroke: var(--line);
}

.grid text {
  fill: var(--mute);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.zero {
  stroke: var(--mute);
  stroke-width: 1;
}

.bar-in {
  fill: var(--pos);
}

.bar-out {
  fill: var(--negative);
}

.key.box.in {
  background: var(--pos);
}

.key.box.out {
  background: var(--negative);
}

.pos {
  color: var(--pos);
}

.neg {
  color: var(--negative);
}

.head-row {
  font-weight: 700;
}

.when {
  color: var(--mute);
  font-weight: 400;
  white-space: nowrap;
}

.span {
  margin-bottom: 0.2rem;
  padding-bottom: 0.25rem;
  border-bottom: 1px solid var(--line);
}

.part .name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.focus-dot {
  fill: var(--ink);
  stroke: var(--bg);
  stroke-width: 2;
}

.track {
  position: relative;
  height: 26px; /* the touch area; the rail itself is slim */
  touch-action: none;
  cursor: ew-resize;
  user-select: none;
  -webkit-user-select: none;
}

.track:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 4px;
}

.rail {
  position: absolute;
  left: 0;
  right: 0;
  top: 11px;
  height: 4px;
  border-radius: 2px;
  background: var(--line);
}

.tick {
  position: absolute;
  top: 10px;
  width: 2px;
  height: 6px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--mute);
}

.thumb {
  position: absolute;
  top: 5px;
  width: 16px;
  height: 16px;
  margin-left: -8px;
  border-radius: 50%;
  background: var(--ink);
  box-shadow: var(--shadow);
}

.dim {
  opacity: 0.45;
}

.past {
  fill: none;
  stroke: var(--pos);
  stroke-width: 2;
  stroke-linejoin: round;
}

.past-dot {
  fill: var(--pos);
}

.total {
  fill: none;
  stroke: var(--ink);
  stroke-width: 2.25;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.start-dot {
  fill: var(--ink);
}

.cross {
  stroke: var(--mute);
  stroke-dasharray: 2 3;
}

.readout {
  margin-top: 0.3rem;
  background: var(--bg-elev);
  border: 1px solid var(--line);
  border-radius: 0.5rem;
  padding: 0.4rem 0.6rem;
  font-size: 0.8rem;
}

/* five and a half rows: the half row shows there are more, which scroll inside */
.rows {
  max-height: 8.25em;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.rows .row {
  line-height: 1.5;
}

.row {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.row b {
  margin-left: auto;
  padding-left: 0.6rem;
}

.total-row {
  font-weight: 700;
}

.sw {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 2px;
}

.sw.line {
  height: 2px;
  background: var(--ink);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 0.9rem;
  color: var(--mute);
  margin-top: 0.35rem;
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
</style>
