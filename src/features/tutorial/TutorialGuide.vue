<script setup lang="ts">
// The tour on screen: a ring with a rotating gradient border around the part of
// the page the step is about, and a small dialog at the top right (it moves to the
// bottom when the ring would sit under it). The ring doesn't take taps, so the
// highlighted button works as usual. Every frame it finds the step's target
// (first of its selectors on screen), follows it, and checks whether the step's
// action has happened.
//
// The ring sits in the page itself (absolute, in page coordinates), so it scrolls
// with the page and stays glued to its target; only a target inside something
// fixed or sticky (an editor, the top bar) gets a fixed ring, moved every frame.
// Folded, the dialog becomes a small floating button at the top right with the
// same gradient ring; tapping it opens the dialog again.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Route, SquareArrowUpRightEnter, X } from '@lucide/vue'
import { STEPS, TOUR_PARTS, tab, useTutorial } from './useTutorial'

const { step, index, active, isDone, next, back, exit, resume } = useTutorial()

const TAB_LABEL = { past: 'Past', present: 'Present', future: 'Future' } as const

interface Ring {
  top: number
  left: number
  width: number
  height: number
  radius: string
  /** In something fixed or sticky: position the ring against the screen, not the page. */
  fixed: boolean
}
const ring = ref<Ring | null>(null)
const atBottom = ref(false)
const hint = ref('')
/** The step's tab isn't open: point at the tab instead. */
const wrongTab = ref(false)
const box = ref<HTMLElement>()
/** Folded into the floating button, to see what's under the dialog. Opens again on the next step. */
const folded = ref(false)
watch(index, () => (folded.value = false))

let lastTarget: Element | null = null
let lastFixed = false
let frame = 0

/** Is it (or something around it) fixed or sticky, i.e. not moving with the page's scroll? */
function inFixed(el: HTMLElement): boolean {
  for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) {
    const pos = getComputedStyle(n).position
    if (pos === 'fixed' || pos === 'sticky') return true
  }
  return false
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
  hint.value = wrongTab.value ? '' : (s.hints?.find((h) => visible(document.querySelector(h.when)))?.body ?? '')

  if (!el) {
    ring.value = null
    lastTarget = null
    atBottom.value = false
    return
  }
  // A new target: bring it into view if it's off screen.
  if (el !== lastTarget) {
    lastTarget = el
    lastFixed = inFixed(el)
    const r0 = el.getBoundingClientRect()
    if (r0.top < 60 || r0.bottom > window.innerHeight - 60) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  const r = el.getBoundingClientRect()
  const pad = 4
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
  const dx = lastFixed ? 0 : window.scrollX
  const dy = lastFixed ? 0 : window.scrollY
  ring.value = {
    top: r.top + dy - pad,
    left: r.left + dx - pad,
    width: r.width + pad * 2,
    height: r.height + pad * 2,
    radius: `${radius + pad}px`,
    fixed: lastFixed,
  }
  // Keep the dialog off the ring: if they'd overlap at the top, the dialog goes to the bottom.
  const b = box.value?.getBoundingClientRect()
  if (b) {
    const topBox = { top: 64, bottom: 64 + b.height }
    atBottom.value = r.top - pad < topBox.bottom + 8 && r.bottom + pad > topBox.top
  }
}

watch(
  active,
  (on) => {
    cancelAnimationFrame(frame)
    lastTarget = null
    ring.value = null
    if (on) frame = requestAnimationFrame(tick)
  },
  { immediate: true },
)
onMounted(resume)
onBeforeUnmount(() => cancelAnimationFrame(frame))

const body = computed(() => {
  const s = step.value
  if (!s) return ''
  if (wrongTab.value && s.tab) return `Open ${TAB_LABEL[s.tab]} to carry on.`
  return hint.value || s.body
})
const isFirst = computed(() => index.value === 0)
const isLast = computed(() => index.value === STEPS.length - 1)
</script>

<template>
  <Teleport to="body">
    <template v-if="active && step">
      <div
        v-if="ring"
        class="tour-ring"
        :class="{ fixed: ring.fixed }"
        aria-hidden="true"
        :style="{ top: `${ring.top}px`, left: `${ring.left}px`, width: `${ring.width}px`, height: `${ring.height}px`, borderRadius: ring.radius }"
      ></div>

      <!-- folded: a floating button with the same ring; tap to open the step again -->
      <button v-if="folded" class="tour-fab" :aria-label="`Show the tour step: ${step.title}`" @click="folded = false">
        <Route aria-hidden="true" />
        <span v-if="step.part">{{ step.part }} of {{ TOUR_PARTS }}</span>
      </button>

      <section v-else ref="box" class="tour-box" :class="{ bottom: atBottom }" role="dialog" aria-live="polite" :aria-label="`Tour: ${step.title}`">
        <header class="head">
          <span v-if="step.part" class="count">{{ step.part }} of {{ TOUR_PARTS }}</span>
          <h2 class="title">{{ step.title }}</h2>
          <button
            v-if="!isFirst && !isLast"
            class="btn btn-sm btn-plain btn-icon fold"
            aria-label="Fold the tour step into a button"
            title="Fold"
            @click="folded = true"
          >
            <SquareArrowUpRightEnter aria-hidden="true" />
          </button>
          <button v-if="!isFirst && !isLast" class="btn btn-sm btn-plain btn-icon x" aria-label="Exit tutorial" title="Exit tutorial" @click="exit">
            <X aria-hidden="true" />
          </button>
        </header>
        <p v-if="body" class="text">{{ body }}</p>
        <div class="actions">
          <template v-if="isFirst">
            <button class="btn btn-sm btn-ghost" @click="exit">Exit tutorial</button>
            <button class="btn btn-sm btn-prominent" @click="next">Start</button>
          </template>
          <template v-else-if="isLast">
            <button class="btn btn-sm btn-prominent" @click="exit">Done</button>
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

@keyframes tour-spin {
  to {
    --tour-angle: 360deg;
  }
}
</style>

<style scoped>
/* The ring: a conic gradient clipped to a 3px border (the inside is see-through and lets taps through). */
.tour-ring {
  position: absolute;
  z-index: 150;
  padding: 3px;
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

.tour-ring.fixed {
  position: fixed;
}

/* The folded dialog: a pill at the top right with the same rotating ring as its border. */
.tour-fab {
  position: fixed;
  z-index: 151;
  top: calc(env(safe-area-inset-top, 0px) + 64px);
  right: max(0.75rem, env(safe-area-inset-right));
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
  cursor: pointer;
  animation: tour-spin 2.5s linear infinite;
}

.tour-fab svg {
  width: 16px;
  height: 16px;
}

@media (prefers-reduced-motion: reduce) {
  .tour-ring {
    animation: none;
    background: var(--accent);
  }

  .tour-fab {
    animation: none;
  }
}

.tour-box {
  position: fixed;
  z-index: 151;
  top: calc(env(safe-area-inset-top, 0px) + 64px);
  right: max(0.75rem, env(safe-area-inset-right));
  width: min(320px, calc(100vw - 1.5rem));
  padding: 0.75rem 0.85rem 0.7rem;
  border: 1px solid var(--line);
  border-radius: var(--radius, 12px);
  background: var(--panel);
  box-shadow: var(--shadow);
  color: var(--ink);
}

.tour-box.bottom {
  top: auto;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 4.25rem);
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
.fold {
  align-self: center;
  margin: -0.3rem -0.2rem;
  color: var(--mute);
}

.x {
  margin-right: -0.4rem;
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
