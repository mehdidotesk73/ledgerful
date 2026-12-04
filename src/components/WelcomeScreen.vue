<script setup lang="ts">
// The welcome / landing screen: what Ledgerful is, and why your records are
// safe with it. Shown on first open (App.vue remembers that it was seen) and
// from the side menu any time. It explains, it doesn't advise: trust first.
//
// Every claim here must stay true. The app's network requests are to its own
// site only: checking for a newer version (useVersionCheck / the service
// worker) and, once two devices are paired, the sync mailbox's sealed hellos
// (lib/peer). Records travel device to device over the local network; no
// analytics, no third-party scripts or fonts, no accounts.
//
// On first open it's a stepper: 1 Ledgerful (this page), 2 Install (what the
// install banner says: InstallBody; "Later" moves on), 3 Tutorial (walk me
// through: read it; talk me through: read aloud; or skip). Only the current
// step's title, and those before it, show beside their tiles; the stepper is docked
// to the bottom of the screen. From the menu it's just page 1.
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { Check, ChevronRight, CloudOff, Download, GraduationCap, History, Sparkles, TrendingUp, UserX, Wallet, WifiOff } from '@lucide/vue'
import { inApp } from '../lib/install'
import InstallBody from './InstallBody.vue'

export type WelcomeChoice = 'walk' | 'talk' | 'skip'

defineProps<{ first: boolean }>()
const emit = defineEmits<{ (e: 'close', choice?: WelcomeChoice): void }>()

const STEPS = [
  { title: 'Ledgerful', icon: Sparkles },
  { title: 'Install', icon: Download },
  { title: 'Tutorial', icon: GraduationCap },
]
// Opened in the installed app, the first two are done already (read in the tab, then installed):
// it starts at the tutorial, with Ledgerful and Install ticked (tap them to look back).
const step = ref(inApp.value ? 3 : 1)
/** The furthest step reached: the tiles up to it can be tapped to go back. */
const reached = ref(step.value)
const prompted = ref(false)
const root = ref<HTMLElement>()
const panel = ref<HTMLElement>()
async function goTo(n: number) {
  step.value = n
  reached.value = Math.max(reached.value, n)
  await nextTick()
  root.value?.scrollTo({ top: 0 })
  panel.value?.focus({ preventScroll: true })
}
function state(n: number) {
  return n === step.value ? 'active' : n <= reached.value ? 'done' : 'pending'
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close', 'skip')
}
onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>

<template>
  <div ref="root" class="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
    <div class="inner">

      <div ref="panel" class="panel" tabindex="-1">
        <Transition name="step" mode="out-in">
          <div v-if="!first || step === 1" key="1" class="page">
            <header class="hero">
              <img class="logo" src="/favicon.svg" alt="" width="56" height="56" />
              <h1 id="welcome-title">Ledgerful</h1>
              <p class="tagline">Keep records of your money. See the patterns. Forecast what's ahead.</p>
            </header>

            <section class="block">
              <h2>Your records never leave this device</h2>
              <ul class="points">
                <li>
                  <CloudOff class="pi" aria-hidden="true" />
                  <div>
                    <b>Nothing is sent anywhere.</b>
                    <span>No servers, no cloud copy: nothing you enter is uploaded, synced or shared. Your data is kept in this app's private storage, on this device. That file is the only copy, and only you can open it.</span>
                  </div>
                </li>
                <li>
                  <UserX class="pi" aria-hidden="true" />
                  <div>
                    <b>No account, no tracking.</b>
                    <span>No sign-up, no email, no ads, no analytics. The app asks the internet for a newer version of itself and, only if you pair two devices to sync, for an encrypted hello through Ledgerful’s own site so they can find each other. Your records then go straight between them over your Wi-Fi.</span>
                  </div>
                </li>
                <li>
                  <WifiOff class="pi" aria-hidden="true" />
                  <div>
                    <b>Works offline.</b>
                    <span>Once it's open, it runs without a connection. Your figures never need one.</span>
                  </div>
                </li>
              </ul>
            </section>

            <section class="block">
              <h2>Three views of your money</h2>
              <ul class="tabs-list">
                <li><History class="ti" aria-hidden="true" /><div><b>Past</b><span>How every account has moved: totals, each line over time, averages and daily rates.</span></div></li>
                <li><Wallet class="ti" aria-hidden="true" /><div><b>Present</b><span>Your latest balance sheet. Save a new record whenever you check your accounts.</span></div></li>
                <li><TrendingUp class="ti" aria-hidden="true" /><div><b>Future</b><span>Forecasts from what you expect, or from patterns in your own records.</span></div></li>
              </ul>
            </section>

            <button class="btn btn-prominent go" @click="first ? goTo(2) : emit('close')">{{ first ? 'Get started' : 'Back to Ledgerful' }}</button>
          </div>

          <div v-else-if="step === 2" key="2" class="page">
            <header class="hero small">
              <Download class="hero-ic" aria-hidden="true" />
              <h2 id="welcome-title">Install Ledgerful</h2>
              <p class="tagline">Keep Ledgerful on your Home Screen, with its own safe place for your records.</p>
            </header>
            <section v-if="inApp" class="block">
              <p class="done-note"><Check class="pi" aria-hidden="true" /> You’re in the installed app. Nothing to do here.</p>
            </section>
            <section v-else class="block">
              <InstallBody @prompted="prompted = true" />
            </section>
            <div class="actions">
              <button v-if="inApp || prompted" class="btn btn-prominent go" @click="goTo(3)">Next</button>
              <button v-else class="btn btn-ghost go" @click="goTo(3)">Later</button>
            </div>
          </div>

          <div v-else key="3" class="page">
            <header class="hero small">
              <GraduationCap class="hero-ic" aria-hidden="true" />
              <h2 id="welcome-title">Learn your way around</h2>
              <p class="tagline">A short tour: save your first record, then a look at Past and Future. Pick how you’d like it.</p>
            </header>
            <div class="choices">
              <button class="btn btn-prominent btn-lg" @click="emit('close', 'walk')">Walk me through</button>
              <span class="hint">Step by step, to read at your own pace.</span>
              <button class="btn btn-lg" @click="emit('close', 'talk')">Talk me through</button>
              <span class="hint">The same steps, read aloud. Turn your sound on.</span>
              <button class="btn btn-ghost" @click="emit('close', 'skip')">Skip</button>
              <span class="hint">Any tour is in Help → Tutorials, whenever you like.</span>
            </div>
          </div>
        </Transition>
      </div>
    </div>
    <nav v-if="first" class="stepper" aria-label="Getting started">
      <!-- three equal columns, each tile at the start of its own: every tile has its place from the
           start, the chevrons sit on the column edges, and a title (its space kept) fades in once its
           step is reached -->
      <ol>
        <li v-for="(s, k) in STEPS" :key="s.title" :class="state(k + 1)">
            <button
              class="tile-btn"
              :disabled="k + 1 > reached"
              :aria-current="k + 1 === step ? 'step' : undefined"
              :aria-label="`Step ${k + 1}: ${s.title}${state(k + 1) === 'done' ? ', done' : ''}`"
              @click="goTo(k + 1)"
            >
              <span class="tile" aria-hidden="true">
                <Check v-if="state(k + 1) === 'done'" class="ti-ic" />
                <component :is="s.icon" v-else class="ti-ic" />
              </span>
              <span class="s-title" aria-hidden="true">
                <b :class="{ shown: state(k + 1) === 'done' }">{{ s.title }}</b><small :class="{ alone: state(k + 1) !== 'done' }">Step {{ k + 1 }}</small>
              </span>
            </button>
          <ChevronRight v-if="k < STEPS.length - 1" class="sep" aria-hidden="true" />
        </li>
      </ol>
    </nav>
  </div>
</template>

<style scoped>
.welcome {
  position: fixed;
  inset: 0;
  z-index: 120;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  display: flex;
  flex-direction: column; /* the stepper sits at the bottom even when a step is short */
  background: var(--bg-image), var(--bg);
  background-attachment: fixed;
  animation: fade 0.2s ease-out;
}

@keyframes fade {
  from {
    opacity: 0;
  }
}

.inner {
  flex: 1 0 auto;
  width: 100%;
  max-width: 34rem;
  margin: 0 auto;
  padding: max(2rem, env(safe-area-inset-top)) 1.25rem max(2rem, env(safe-area-inset-bottom));
  display: grid;
  gap: 1.4rem;
}

.hero {
  text-align: center;
  display: grid;
  justify-items: center;
  gap: 0.35rem;
  padding-top: 0.5rem;
}

.logo {
  width: 56px;
  height: 56px;
  border-radius: 14px;
}

.hero h1 {
  margin: 0.3rem 0 0;
  font-size: 2rem;
}

.tagline {
  margin: 0;
  color: var(--mute);
  font-size: 1.02rem;
  max-width: 22rem;
}

.block {
  padding: 1rem 1rem 0.6rem;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel);
}

.block h2 {
  margin: 0 0 0.7rem;
  font-size: 1.1rem;
}

.points,
.tabs-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.85rem;
}

.points li {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  gap: 0.7rem;
  align-items: start;
}

.points li div {
  display: grid;
  gap: 0.15rem;
  font-size: 0.93rem;
  line-height: 1.45;
}

.points span,
.tabs-list span {
  color: var(--mute);
}

.pi {
  width: 24px;
  height: 24px;
  stroke-width: 1.6;
  color: var(--accent);
  margin-top: 0.1rem;
}

.tabs-list {
  padding-bottom: 0.4rem;
}

.tabs-list li {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  gap: 0.7rem;
  align-items: start;
  font-size: 0.93rem;
  line-height: 1.45;
}

.tabs-list li div {
  display: grid;
  gap: 0.1rem;
}

.ti {
  width: 20px;
  height: 20px;
  stroke-width: 1.75;
  margin-top: 0.15rem;
}

.go {
  justify-self: center;
  min-width: 12rem;
}

/* ---- the stepper, docked to the bottom: tiles with chevrons between; reached steps show their title */
.stepper {
  position: sticky;
  bottom: 0;
  z-index: 1;
  padding: 0.55rem 0.5rem max(0.55rem, env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
  background: color-mix(in srgb, var(--panel) 88%, transparent);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}

.stepper ol {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: center;
  max-width: 27rem;
  margin: 0 auto;
}

.stepper li {
  position: relative;
  display: flex;
  min-width: 0;
  padding: 0 0.45rem;
}

.tile-btn {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
  min-height: var(--tap);
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  border-radius: 12px;
}

.tile-btn:disabled {
  cursor: default;
}

.tile-btn:focus-visible {
  outline: none;
}

.tile-btn:focus-visible .tile {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 50%, transparent);
}

/* a 28px card inside a 3px tinted ring */
.tile {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 3px solid color-mix(in srgb, var(--ink) 8%, transparent);
  background: var(--panel);
  color: var(--mute);
  transition: background 0.2s, color 0.2s, border-color 0.2s;
}

.active .tile {
  border-color: color-mix(in srgb, var(--accent) 35%, transparent);
  color: var(--ink);
}

.done .tile {
  border-color: color-mix(in srgb, var(--pos) 25%, transparent);
  background: var(--pos);
  color: var(--bg);
}

.ti-ic {
  width: 15px;
  height: 15px;
  stroke-width: 2.2;
}

.s-title {
  display: grid;
  min-width: 0;
  text-align: left;
  line-height: 1.15;
  white-space: nowrap;
}

/* "Step n" is always there; the name (its space kept) shows once the step is done (ticked green) */
.s-title b {
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.25s, visibility 0.25s;
}

.s-title b.shown {
  opacity: 1;
  visibility: visible;
}

/* on its own, "Step n" sits level with the tile; it slides down under the name when that shows */
.s-title small {
  transition: transform 0.25s;
}

.s-title small.alone {
  transform: translateY(-0.6em);
}

.s-title b,
.s-title small {
  overflow: hidden;
  text-overflow: ellipsis;
}

.s-title b {
  font-size: 0.88rem;
  font-weight: 700;
}

/* "Step 2": thin and washed out under the bold title */
.s-title small {
  color: var(--mute);
  font-size: 0.76rem;
  font-weight: 300;
}

/* the narrowest phones: all three titles still fit */
@media (max-width: 374px) {
  .tile-btn {
    gap: 0.25rem;
  }

  .s-title b {
    font-size: 0.8rem;
  }

  .tile {
    width: 30px;
    height: 30px;
  }
}

.sep {
  position: absolute;
  right: -6px;
  top: 50%;
  width: 12px;
  height: 12px;
  margin-top: -6px;
  color: var(--mute);
}

.panel {
  outline: none;
}

.page {
  display: grid;
  gap: 1.4rem;
}

.step-enter-active,
.step-leave-active {
  transition: opacity 0.18s, transform 0.18s;
}

.step-enter-from {
  opacity: 0;
  transform: translateX(14px);
}

.step-leave-to {
  opacity: 0;
  transform: translateX(-14px);
}

.hero.small h2 {
  margin: 0.2rem 0 0;
  font-size: 1.5rem;
}

.hero-ic {
  width: 34px;
  height: 34px;
  stroke-width: 1.6;
  color: var(--accent);
}

.block :deep(.body) {
  padding-bottom: 0.45rem;
  font-size: 0.93rem;
  line-height: 1.45;
}

.done-note {
  display: flex;
  gap: 0.6rem;
  align-items: center;
  margin: 0 0 0.45rem;
}

.actions {
  display: flex;
  justify-content: center;
}

.choices {
  display: grid;
  gap: 0.3rem;
  justify-items: center;
  text-align: center;
}

.choices .btn {
  min-width: 15rem;
}

.choices .hint {
  color: var(--mute);
  font-size: 0.85rem;
  margin-bottom: 0.7rem;
}

@media (prefers-reduced-motion: reduce) {
  .welcome {
    animation: none;
  }

  .step-enter-active,
  .step-leave-active,
  .s-title b,
  .s-title small,
  .tile {
    transition: none;
  }
}
</style>
