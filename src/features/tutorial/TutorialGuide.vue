<script setup lang="ts">
// The tour on screen: a ring with a rotating gradient border around the part of
// the page the step is about, and a small dialog at the bottom left (always there:
// the least used part of the screen). Every frame it finds the step's target
// (first of its selectors on screen) and checks whether the step's action has happened.
//
// The ring is part of its target: a class on it (.tour-target) draws the ring as
// the target's own ::after, just outside its edge, so the browser moves it with the
// target in every case (scrolling, a stretched overscroll on iPhone, a sliding
// panel, pinch zoom) and boxes that clip the target clip the ring too. A ring placed
// from script always lagged a frame behind, and iOS moves fixed panels on its own
// while the screen stretches. A target that clips its own content (a sheet, a
// dialog) can't show an ::after outside itself, so there the ring is its border
// instead (.tour-target-edge: a gradient border-box under its own background).
// The ring takes no taps, so the highlighted button works as usual.
//
// The blur is placed from script, in page coordinates measured against an invisible
// marker at the page's top left (the difference of two getBoundingClientRect()s is
// right whatever the scroll or zoom); around something fixed (a menu, a sheet) it's
// fixed too, in screen coordinates.
// Folded, the dialog becomes a small floating button at the bottom left with the
// same gradient ring; tapping it opens the dialog again. Dragged, it slides up and
// down the left edge and stays where it's let go (kept for next time).
//
// The speaker button switches Text ↔ Voice. With Voice, each new line (a step, a
// hint, "open Past to carry on") plays its recorded clip (lib/voice) and the
// dialog stays folded into the button.
//
// While a line plays, the tour holds the user's focus: everything but the part it's
// about (the step's `focus`, else the ring's target) sits under a light blur that
// takes the taps, while the page still scrolls and the focused part stays usable
// (typing, ± in an editor). Buttons that move on (marked data-tour-hold: Save,
// Cancel, New record, the tabs, Edit…) wait until the line ends; then the blur fades
// and everything is free again. The tour's own controls stay on top. Folded, a step that
// moves on with Next (not by doing something) shows a small Next under the
// floating button once its line has been heard.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AudioLines, Route, SquareArrowDownLeftEnter, Volume2, VolumeOff, X } from '@lucide/vue'
import { VOICE_MODES, type VoiceMode, say, setVoiceMode, speaking, stop, voiceMode } from '../../lib/voice/voice'
import { type TourWords, openTabWords, tab, useTutorial } from './useTutorial'

const { step, index, active, part, isDone, next, back, exit, resume } = useTutorial()

/** The part in focus, in page coordinates, and the page's size: the blur goes around it. */
const hole = ref<{ fixed: boolean; x0: number; y0: number; x1: number; y1: number; w: number; h: number } | null>(null)
const hint = ref<TourWords | null>(null)
/** The step's tab isn't open: point at the tab instead. */
const wrongTab = ref(false)
const box = ref<HTMLElement>()
/** Folded into the floating button, to see what's under the dialog. Opens again on the next step (unless voice only). */
const folded = ref(voiceMode.value === 'voice')
watch(index, () => (folded.value = voiceMode.value === 'voice'))

let lastTarget: Element | null = null
let frame = 0
/** At the page's top left, where the ring's top / left are counted from. */
const origin = ref<HTMLElement>()

/** Is the element, or something it sits in, position: fixed? */
function inFixed(el: HTMLElement): boolean {
  for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) {
    if (getComputedStyle(n).position === 'fixed') return true
  }
  return false
}

/** Put the ring on a target (and take it off the last one). */
function markTarget(el: HTMLElement | null) {
  // Same target, still marked: nothing to do. (Vue rewrites class when a binding
  // changes, which takes the ring off: then it's put back.)
  if (el === lastTarget && (!el || el.classList.contains('tour-target'))) return
  const isNew = el !== lastTarget
  if (lastTarget instanceof HTMLElement) {
    lastTarget.classList.remove('tour-target', 'tour-target-edge', 'tour-target-rel')
    lastTarget.style.removeProperty('--tour-r')
    lastTarget.style.removeProperty('--tour-fill')
  }
  lastTarget = el
  if (!el) return
  const st = getComputedStyle(el)
  el.style.setProperty('--tour-r', st.borderTopLeftRadius || '0px')
  if (st.overflowX !== 'visible' || st.overflowY !== 'visible') {
    // clips its own content: the ring is its border, its own background stays inside
    el.style.setProperty('--tour-fill', st.backgroundColor)
    el.classList.add('tour-target-edge')
  } else if (st.position === 'static') el.classList.add('tour-target-rel')
  el.classList.add('tour-target')
  if (!isNew) return
  // A new target: bring it into view if it's off screen.
  const r0 = el.getBoundingClientRect()
  if (r0.top < 60 || r0.bottom > window.innerHeight - 60) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

function visible(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

function tick() {
  frame = requestAnimationFrame(tick)
  const s = step.value
  if (!s) return
  if (isDone()) {
    next()
    return
  }
  wrongTab.value = !!s.tab && tab.value !== s.tab
  const selectors = wrongTab.value ? [`[data-tour="tab-${s.tab}"]`] : (s.targets ?? [])
  let el: HTMLElement | null = null
  for (const sel of selectors) {
    const found = document.querySelector(sel)
    if (visible(found)) {
      el = found
      break
    }
  }
  const h = wrongTab.value ? null : (s.hints?.find((x) => visible(document.querySelector(x.when))) ?? null)
  if (h?.speech !== hint.value?.speech) hint.value = h

  // The part to focus on while the line plays: the step's focus (an editor, the tab bar), else the target.
  const page = origin.value?.getBoundingClientRect() ?? { top: -window.scrollY, left: -window.scrollX }
  const screen = { top: 0, left: 0 }
  let focusEl: HTMLElement | null = null
  for (const sel of wrongTab.value ? ['[data-tour="tabs"]'] : (s.focus ?? [])) {
    const found = document.querySelector(sel)
    if (visible(found)) {
      focusEl = found
      break
    }
  }
  focusEl ??= el
  if (focusEl) {
    const f = focusEl.getBoundingClientRect()
    const fp = 6
    const root = document.documentElement
    const fixed = inFixed(focusEl)
    const o = fixed ? screen : page
    hole.value = {
      fixed,
      x0: f.left - o.left - fp,
      y0: f.top - o.top - fp,
      x1: f.right - o.left + fp,
      y1: f.bottom - o.top + fp,
      w: fixed ? root.clientWidth : Math.max(root.clientWidth, root.scrollWidth),
      h: fixed ? window.innerHeight : Math.max(root.scrollHeight, window.innerHeight - o.top),
    }
  } else hole.value = null

  markTarget(el)
}

watch(
  active,
  (on) => {
    cancelAnimationFrame(frame)
    markTarget(null)
    if (on) frame = requestAnimationFrame(tick)
  },
  { immediate: true },
)
onMounted(resume)
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  markTarget(null)
})

/** What the tour says now, on screen and aloud. */
const words = computed<TourWords>(() => {
  const s = step.value
  if (!s) return { body: '', speech: '' }
  if (wrongTab.value && s.tab) return openTabWords(s.tab)
  return hint.value ?? s
})
const body = computed(() => words.value.body)

// ---- voice: each new line is spoken while voice is on; leaving the tour stops it.
/** Has the line now on screen been heard to the end (or isn't spoken at all)? */
const lineHeard = ref(true)
function speakLine(line: string) {
  lineHeard.value = voiceMode.value === 'text' || !line
  if (lineHeard.value) return
  void say(line).then((ok) => {
    if (!ok) lineHeard.value = true // no clip, or the browser blocked it
  })
}
watch(
  () => (active.value ? words.value.speech : ''),
  (line) => {
    if (!line) stop()
    speakLine(line)
  },
)

// ---- focus while a line plays: blur around the focused part, moving-on buttons held
watch(speaking, (now, was) => {
  if (was && !now) lineHeard.value = true
})
/** On while a line plays (and the tour is open). */
const holding = computed(() => active.value && speaking.value)
watch(
  holding,
  (on) => document.documentElement.classList.toggle('tour-holding', on),
  { immediate: true },
)
onBeforeUnmount(() => document.documentElement.classList.remove('tour-holding'))
/** The four blurred panels around the focused part, in page coordinates. */
const veil = computed(() => {
  const v = hole.value
  if (!v) return []
  const position = (v.fixed ? 'fixed' : 'absolute') as 'fixed' | 'absolute'
  const x0 = Math.max(0, v.x0)
  const y0 = Math.max(0, v.y0)
  return [
    { left: 0, top: 0, width: v.w, height: y0 },
    { left: 0, top: v.y1, width: v.w, height: Math.max(0, v.h - v.y1) },
    { left: 0, top: y0, width: x0, height: Math.max(0, v.y1 - y0) },
    { left: v.x1, top: y0, width: Math.max(0, v.w - v.x1), height: Math.max(0, v.y1 - y0) },
  ].map((p) => ({ position, left: `${p.left}px`, top: `${p.top}px`, width: `${p.width}px`, height: `${p.height}px` }))
})

// ---- the folded button can be dragged up and down the left edge; where it's let go is kept
const FAB_KEY = 'pocket-master:tour-fab'
/** Its distance from the bottom of the screen, in px; null = the usual place. */
const fabBottom = ref<number | null>(readFab())
function readFab(): number | null {
  try {
    const v = Number(localStorage.getItem(FAB_KEY))
    return localStorage.getItem(FAB_KEY) !== null && Number.isFinite(v) ? v : null
  } catch {
    return null
  }
}
/** Keep the button (and the Next above it) on screen. */
const clampFab = (b: number) => Math.min(Math.max(b, 8), window.innerHeight - 100)
const floatStyle = computed(() => (fabBottom.value === null ? {} : { bottom: `${clampFab(fabBottom.value)}px` }))
let drag: { id: number; y: number; from: number; moved: boolean } | null = null
/** A drag just ended: the click that follows it doesn't open the step. */
let dragged = false
function onFabDown(e: PointerEvent) {
  const float = (e.currentTarget as HTMLElement).parentElement!
  drag = { id: e.pointerId, y: e.clientY, from: window.innerHeight - float.getBoundingClientRect().bottom, moved: false }
  dragged = false
  // follow the pointer even once it's off the button (a quick drag leaves it at once)
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function onFabMove(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.id) return
  const dy = e.clientY - drag.y
  if (!drag.moved && Math.abs(dy) < 6) return
  drag.moved = true
  fabBottom.value = clampFab(drag.from - dy)
}
function onFabUp(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.id) return
  if (drag.moved && fabBottom.value !== null) {
    dragged = true
    try {
      localStorage.setItem(FAB_KEY, String(Math.round(fabBottom.value)))
    } catch {
      /* private mode: just this time */
    }
  }
  drag = null
}
function onFabClick() {
  if (dragged) {
    dragged = false
    return
  }
  folded.value = false
}

/** Folded, on a step you move on from yourself: Next (Start / Done) under the button once the line is heard. */
const quickNext = computed(() => !!step.value && !step.value.done && !speaking.value && lineHeard.value)
function onQuickNext() {
  if (isLast.value) leave()
  else next()
}
const MODE_LABEL: Record<VoiceMode, string> = { text: 'Text', voice: 'Voice' }
const nextMode = computed(() => VOICE_MODES[(VOICE_MODES.indexOf(voiceMode.value) + 1) % VOICE_MODES.length])
/** Tap: the next mode. Turning voice on speaks the line now (the tap is what lets a phone play sound). */
function cycleVoice() {
  const m = nextMode.value
  setVoiceMode(m)
  folded.value = m === 'voice'
  if (m === 'text') lineHeard.value = true
  else speakLine(words.value.speech)
}
function leave() {
  stop()
  exit()
}
/** The welcome page (Start / Exit tutorial) and the closing page (Done). */
const isFirst = computed(() => step.value?.id === 'welcome')
const isLast = computed(() => step.value?.id === 'end' || step.value?.id === 'module-end')
</script>

<template>
  <Teleport to="body">
    <template v-if="active && step">
      <div ref="origin" class="tour-origin" aria-hidden="true"></div>
      <!-- while a line plays: a light blur around the part in focus takes the taps -->
      <Transition name="tour-veil">
        <div v-if="holding && veil.length" class="tour-veil-group" aria-hidden="true">
          <div v-for="(p, i) in veil" :key="i" class="tour-veil" :style="p"></div>
        </div>
      </Transition>

      <!-- folded: a floating button with the same ring; tap to open the step again -->
      <div v-if="folded" class="tour-float" :style="floatStyle">
        <button
          class="tour-fab"
          :aria-label="`Show the tour step: ${step.title}`"
          title="Tap to open, drag to move"
          @pointerdown="onFabDown"
          @pointermove="onFabMove"
          @pointerup="onFabUp"
          @pointercancel="onFabUp"
          @click="onFabClick"
        >
          <AudioLines v-if="voiceMode === 'voice'" :class="{ talking: speaking }" aria-hidden="true" />
          <Route v-else aria-hidden="true" />
          <span v-if="part">{{ part.n }} of {{ part.of }}</span>
        </button>
        <Transition name="tour-quick">
          <button v-if="quickNext" class="btn btn-sm btn-pill btn-prominent quick-next" @click="onQuickNext">
            {{ isFirst ? 'Start' : isLast ? 'Done' : 'Next' }}
          </button>
        </Transition>
      </div>

      <section v-else ref="box" class="tour-box" role="dialog" aria-live="polite" :aria-label="`Tour: ${step.title}`">
        <header class="head">
          <span v-if="part" class="count">{{ part.n }} of {{ part.of }}</span>
          <h2 class="title">{{ step.title }}</h2>
          <button
            class="btn btn-sm btn-plain btn-icon voice"
            :class="{ lit: voiceMode !== 'text' }"
            :aria-label="`${MODE_LABEL[voiceMode]}. Tap for ${MODE_LABEL[nextMode].toLowerCase()}`"
            :title="MODE_LABEL[voiceMode]"
            @click="cycleVoice"
          >
            <VolumeOff v-if="voiceMode === 'text'" aria-hidden="true" />
            <Volume2 v-else aria-hidden="true" />
          </button>
          <button
            v-if="!isFirst && !isLast"
            class="btn btn-sm btn-plain btn-icon fold"
            aria-label="Fold the tour step into a button"
            title="Fold"
            @click="folded = true"
          >
            <SquareArrowDownLeftEnter aria-hidden="true" />
          </button>
          <button v-if="!isFirst && !isLast" class="btn btn-sm btn-plain btn-icon x" aria-label="Exit tutorial" title="Exit tutorial" @click="leave">
            <X aria-hidden="true" />
          </button>
        </header>
        <p v-if="body" class="text">{{ body }}</p>
        <div class="actions">
          <template v-if="isFirst">
            <button class="btn btn-sm btn-ghost" @click="leave">Exit tutorial</button>
            <button class="btn btn-sm btn-prominent" @click="next">Start</button>
          </template>
          <template v-else-if="isLast">
            <button class="btn btn-sm btn-prominent" @click="leave">Done</button>
          </template>
          <template v-else>
            <button class="btn btn-sm btn-ghost" @click="back">Back</button>
            <button class="btn btn-sm" :class="step.done ? 'btn-ghost' : 'btn-prominent'" @click="next">{{ step.done ? 'Skip' : 'Next' }}</button>
          </template>
        </div>
      </section>
    </template>
  </Teleport>
</template>

<style>
/* Not scoped: @property is global. The angle the ring's gradient starts from, animated. */
@property --tour-angle {
  syntax: '<angle>';
  inherits: false;
  initial-value: 0deg;
}

/* Buttons that move the tour on wait while a line plays. */
html.tour-holding [data-tour-hold] {
  pointer-events: none;
  opacity: 0.45;
  transition: opacity 0.3s ease;
}

@keyframes tour-spin {
  to {
    --tour-angle: 360deg;
  }
}

/* The ring, drawn by the target itself (see the top of the script). Not scoped: it's on app elements. */
.tour-target-rel {
  position: relative;
}

.tour-target:not(.tour-target-edge)::after {
  content: '';
  position: absolute;
  z-index: 5;
  inset: -4px;
  padding: 3px; /* the ring's width: the inside is masked out, see-through */
  border-radius: calc(var(--tour-r, 0px) + 4px);
  pointer-events: none;
  background: conic-gradient(
    from var(--tour-angle),
    color-mix(in srgb, var(--accent) 30%, transparent) 0%,
    color-mix(in srgb, var(--accent) 30%, transparent) 70%,
    var(--accent) 82%,
    color-mix(in srgb, var(--accent) 35%, #fff) 88%,
    var(--accent) 94%,
    color-mix(in srgb, var(--accent) 30%, transparent) 100%
  );
  -webkit-mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  animation: tour-spin 2.5s linear infinite;
}

.tour-target.tour-target-edge {
  border: 3px solid transparent !important;
  background:
    linear-gradient(var(--tour-fill), var(--tour-fill)) padding-box,
    conic-gradient(
        from var(--tour-angle),
        color-mix(in srgb, var(--accent) 30%, transparent) 0%,
        color-mix(in srgb, var(--accent) 30%, transparent) 70%,
        var(--accent) 82%,
        color-mix(in srgb, var(--accent) 35%, #fff) 88%,
        var(--accent) 94%,
        color-mix(in srgb, var(--accent) 30%, transparent) 100%
      )
      border-box !important;
  animation: tour-spin 2.5s linear infinite;
}

@media (prefers-reduced-motion: reduce) {
  .tour-target:not(.tour-target-edge)::after {
    animation: none;
    background: var(--accent);
  }

  .tour-target.tour-target-edge {
    animation: none;
    background:
      linear-gradient(var(--tour-fill), var(--tour-fill)) padding-box,
      linear-gradient(var(--accent), var(--accent)) border-box !important;
  }
}
</style>

<style scoped>
.tour-origin {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  pointer-events: none;
}

/* The folded dialog: a pill at the bottom left with the same rotating ring as its border. */
.tour-float {
  position: fixed;
  z-index: 151;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 4.25rem);
  left: max(0.75rem, env(safe-area-inset-left));
  display: flex;
  flex-direction: column-reverse; /* the small Next sits just above the button, almost touching */
  align-items: flex-start;
  gap: 3px;
}

.quick-next {
  box-shadow: var(--shadow);
}

.tour-quick-enter-active,
.tour-quick-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.25s ease;
}

.tour-quick-enter-from,
.tour-quick-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

/* While a line plays: blurred panels around the part in focus. They take the taps;
   a drag on them still scrolls the page underneath. Strength picked by eye: 2px, 15%. */
.tour-veil {
  position: absolute;
  z-index: 149;
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
  background: color-mix(in srgb, var(--bg) 15%, transparent);
}

.tour-veil-enter-active,
.tour-veil-leave-active {
  transition: opacity 0.45s ease;
}

.tour-veil-enter-from,
.tour-veil-leave-to {
  opacity: 0;
}

.tour-fab {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 36px;
  padding: 0 0.8rem;
  border: 2px solid transparent;
  border-radius: 999px;
  background:
    linear-gradient(var(--panel), var(--panel)) padding-box,
    conic-gradient(
        from var(--tour-angle),
        color-mix(in srgb, var(--accent) 30%, transparent) 0%,
        color-mix(in srgb, var(--accent) 30%, transparent) 70%,
        var(--accent) 82%,
        color-mix(in srgb, var(--accent) 35%, #fff) 88%,
        var(--accent) 94%,
        color-mix(in srgb, var(--accent) 30%, transparent) 100%
      )
      border-box;
  box-shadow: var(--shadow);
  color: var(--accent);
  font: inherit;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  cursor: grab;
  touch-action: none; /* a drag moves the button, not the page */
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  animation: tour-spin 2.5s linear infinite;
}

.tour-fab svg {
  width: 16px;
  height: 16px;
}

@media (prefers-reduced-motion: reduce) {
  .tour-fab {
    animation: none;
  }
}

.tour-box {
  position: fixed;
  z-index: 151;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 4.25rem);
  left: max(0.75rem, env(safe-area-inset-left));
  width: min(320px, calc(100vw - 1.5rem));
  padding: 0.75rem 0.85rem 0.7rem;
  border: 1px solid var(--line);
  border-radius: var(--radius, 12px);
  background: var(--panel);
  box-shadow: var(--shadow);
  color: var(--ink);
}



.head {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
}

.count {
  flex-shrink: 0;
  color: var(--accent);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

.title {
  flex: 1;
  margin: 0 !important;
  font-size: 1rem !important;
  line-height: 1.25;
}

.x,
.fold,
.voice {
  align-self: center;
  margin: -0.3rem -0.2rem;
  color: var(--mute);
}

.x {
  margin-right: -0.4rem;
}

.voice.lit {
  color: var(--accent); /* not .on: that's the selected-tab fill */
}

/* the folded button while a line is being spoken */
.talking {
  animation: tour-talk 0.9s ease-in-out infinite alternate;
}

@keyframes tour-talk {
  to {
    transform: scaleY(0.6);
  }
}



.text {
  margin: 0.35rem 0 0;
  color: var(--mute);
  font-size: 0.88rem;
  line-height: 1.45;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.4rem;
  margin-top: 0.6rem;
}
</style>
