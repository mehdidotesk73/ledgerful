<script setup lang="ts">
// The slim track under a chart: drag along it (or ← / → when focused) to pick a
// stop (a month end, a record, a day), so a finger never covers what the chart's
// readout shows. The readout stays after letting go, until a tap outside the
// chart (the element the track sits in). Stops are x positions in the chart's
// pixels; the track lines up with the plot (`left`, `width`).
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    /** Each stop's x, in chart pixels. */
    stops: number[]
    /** Which stops get a tick (default: all; a day-by-day chart marks only some). */
    ticks?: number[]
    /** The plot's left edge and width, in chart pixels. */
    left: number
    width: number
    label: string
  }>(),
  { ticks: undefined },
)
const active = defineModel<number | null>({ default: null })

const el = ref<HTMLElement>()

/** The stop nearest x (chart pixels). */
function nearest(x: number): number | null {
  if (!props.stops.length) return null
  let best = 0
  for (let k = 1; k < props.stops.length; k++) if (Math.abs(props.stops[k] - x) < Math.abs(props.stops[best] - x)) best = k
  return best
}
/** For a chart's own mouse hover: pick the stop nearest x. */
defineExpose({ nearest })

let dragging = false
function onPointer(e: PointerEvent) {
  if (e.type === 'pointerdown') {
    dragging = true
    el.value?.setPointerCapture(e.pointerId)
  } else if (!dragging) return
  const host = el.value?.parentElement?.getBoundingClientRect()
  active.value = nearest(e.clientX - (host?.left ?? 0))
}
function onEnd() {
  dragging = false
}
function step(by: number) {
  if (!props.stops.length) return
  active.value = active.value == null ? (by > 0 ? 0 : props.stops.length - 1) : Math.max(0, Math.min(props.stops.length - 1, active.value + by))
}
function onOutside(e: PointerEvent) {
  const host = el.value?.parentElement
  if (active.value != null && host && !host.contains(e.target as Node)) active.value = null
}
onMounted(() => document.addEventListener('pointerdown', onOutside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside))
</script>

<template>
  <div
    ref="el"
    class="track"
    :style="{ marginLeft: `${left}px`, width: `${width}px` }"
    role="slider"
    :aria-label="label"
    :aria-valuemin="0"
    :aria-valuemax="Math.max(0, stops.length - 1)"
    :aria-valuenow="active ?? 0"
    tabindex="0"
    @pointerdown="onPointer"
    @pointermove="onPointer"
    @pointerup="onEnd"
    @pointercancel="onEnd"
    @keydown.left.prevent="step(-1)"
    @keydown.right.prevent="step(1)"
  >
    <span class="rail"></span>
    <span v-for="(x, k) in ticks ?? stops" :key="k" class="tick" :style="{ left: `${x - left}px` }"></span>
    <span v-if="active != null && stops[active] != null" class="thumb" :style="{ left: `${stops[active] - left}px` }"></span>
  </div>
</template>

<style scoped>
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
</style>
