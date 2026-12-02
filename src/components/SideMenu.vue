<script setup lang="ts">
// Side menu: slides out from the left (opened by the ☰ button in the top bar).
// The header holds the name, an Update button when a newer build is ready, and
// the look controls (dark / light, and ▾ for the list of looks). No close
// button: tapping outside it (or Esc) closes it. Sections below are always
// open: Data (Import / Export / Erase), Settings (the money unit), App (Install,
// whenever this is a browser tab); About sits at the bottom.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeftRight, ChevronDown, Download, MonitorDown, Moon, RefreshCw, ShieldCheck, Sun, Trash2, Upload } from '@lucide/vue'
import { inApp, runInstall, showSteps } from '../lib/install'
import { syncInfo, syncState, unpair } from '../lib/peer/usePeerSync'
import { useTracker } from '../features/tracker/useTracker'
import { useTheme } from '../lib/useTheme'
import { UNIT_PRESETS, presetOf, setUnit, unit } from '../lib/useUnit'
import { fmtMoney } from '../lib/money'
import { THEMES } from '../lib/themes'

const props = defineProps<{ open: boolean; updateAvailable?: boolean }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'export'): void; (e: 'import'): void; (e: 'about'): void; (e: 'update'): void; (e: 'sync'): void }>()

const panel = ref<HTMLElement>()

// ---- look: Dark / Light flips between the chosen looks; ▾ picks one
const { theme, mode, chosen, setTheme, toggleTheme } = useTheme()
const showLooks = ref(false)
const lookGroup = ref<HTMLElement>()
const groups = [
  { mode: 'dark' as const, label: 'Dark looks', items: THEMES.filter((t) => t.mode === 'dark') },
  { mode: 'light' as const, label: 'Light looks', items: THEMES.filter((t) => t.mode === 'light') },
]
function choose(id: string) {
  setTheme(id)
  showLooks.value = false
}
function onDocClick(e: MouseEvent) {
  if (showLooks.value && lookGroup.value && !lookGroup.value.contains(e.target as Node)) showLooks.value = false
}

// ---- Settings: the money unit. Dollar and Euro are presets; Custom takes any
// symbol or word (pasted or typed) and where it goes, before or after the number.
const preset = computed(() => presetOf(unit))
const customOpen = ref(presetOf(unit) === 'custom')
const customText = ref(presetOf(unit) === 'custom' ? unit.symbol : '')
const customAfter = ref(presetOf(unit) === 'custom' ? unit.after : true)
function pickPreset(id: string) {
  const p = UNIT_PRESETS.find((x) => x.id === id)
  if (!p) return
  customOpen.value = false
  setUnit(p.unit)
}
function pickCustom() {
  customOpen.value = true
  if (customText.value.trim()) setUnit({ symbol: customText.value, after: customAfter.value })
}
function applyCustom() {
  if (customText.value.trim()) setUnit({ symbol: customText.value, after: customAfter.value })
}
const example = computed(() => fmtMoney(1234.56))

// ---- Data → Erase: two taps. Everything this device holds goes (records,
// forecasts, projections, the record template); settings stay. A paired device is
// forgotten first, so sync neither brings the data straight back nor erases the
// other device too.
const { eraseAll } = useTracker()
const confirmErase = ref(false)
const erasing = ref(false)
const eraseMsg = ref('')
async function erase() {
  if (!confirmErase.value) {
    confirmErase.value = true
    eraseMsg.value = ''
    return
  }
  erasing.value = true
  try {
    if (syncState.status !== 'unpaired') unpair()
    await eraseAll()
    eraseMsg.value = 'Erased. This device holds no records, forecasts or projections now.'
  } catch (e) {
    eraseMsg.value = `Couldn’t erase: ${(e as Error).message}`
  } finally {
    erasing.value = false
    confirmErase.value = false
  }
}

// ---- Sync: one line on where things stand.
const syncLine = computed(() => {
  if (syncState.status === 'unpaired') return 'Keep this device and another in sync on the same Wi-Fi.'
  const peer = syncInfo().peer?.name ?? 'your other device'
  if (syncState.status === 'connected') return `Connected to ${peer}.`
  if (syncState.status === 'looking') return `Looking for ${peer}…`
  return `Paired with ${peer}.`
})

// ---- App → Install app: the browser's dialog where there is one; otherwise
// the install banner opens with this browser's steps.
async function install() {
  emit('close')
  if ((await runInstall()) === 'steps') showSteps.value = true
}

// Move focus into the menu when it opens, for keyboards.
watch(
  () => props.open,
  (o) => {
    showLooks.value = false
    confirmErase.value = false
    eraseMsg.value = ''
    if (o) requestAnimationFrame(() => panel.value?.querySelector<HTMLElement>('button')?.focus())
  },
)

function onKey(e: KeyboardEvent) {
  if (!props.open || e.key !== 'Escape') return
  if (showLooks.value) showLooks.value = false
  else emit('close')
}
onMounted(() => {
  document.addEventListener('keydown', onKey)
  document.addEventListener('click', onDocClick)
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey)
  document.removeEventListener('click', onDocClick)
})
</script>

<template>
  <Transition name="fade">
    <div v-if="open" class="scrim" aria-hidden="true" @click="emit('close')"></div>
  </Transition>
  <Transition name="slide">
    <nav v-if="open" ref="panel" class="drawer" data-tour="menu-drawer" aria-label="Menu">
      <div class="top">
        <span class="title">Ledgerful</span>
        <button v-if="updateAvailable" class="btn btn-sm btn-pill btn-prominent update" title="A newer version is ready" @click="emit('update')">
          <RefreshCw class="ic" aria-hidden="true" />Update
        </button>
        <div class="top-right">
          <div ref="lookGroup" class="split">
            <button
              class="hbtn"
              :title="`Look: ${theme.label}. Tap for your ${mode === 'light' ? 'dark' : 'light'} look.`"
              :aria-label="`Switch to your ${mode === 'light' ? 'dark' : 'light'} look`"
              @click="toggleTheme"
            >
              <component :is="mode === 'light' ? Sun : Moon" class="ic" aria-hidden="true" />
            </button>
            <button
              class="hbtn narrow"
              :class="{ on: showLooks }"
              :aria-expanded="showLooks"
              aria-haspopup="menu"
              :aria-label="`Look: ${theme.label}. Choose another`"
              @click="showLooks = !showLooks"
            >
              <ChevronDown class="ic" aria-hidden="true" />
            </button>
            <div v-if="showLooks" class="looks-pop" role="menu" aria-label="Look">
              <template v-for="g in groups" :key="g.mode">
                <span class="pop-title">{{ g.label }}</span>
                <button
                  v-for="t in g.items"
                  :key="t.id"
                  class="pop-option"
                  :class="{ active: theme.id === t.id }"
                  role="menuitemradio"
                  :aria-checked="theme.id === t.id"
                  :title="chosen[t.mode] === t.id && theme.id !== t.id ? `Your ${t.mode} look` : undefined"
                  @click="choose(t.id)"
                >
                  <span class="swatch" :style="{ background: t.bg, color: t.swatch }" aria-hidden="true">●</span>
                  {{ t.label }}
                </button>
              </template>
            </div>
          </div>
        </div>
      </div>

      <section class="section" data-tour="data-section">
        <h2 class="section-head">Data</h2>
        <div class="section-body">
          <button class="btn btn-sm btn-tag" data-tour="import" data-tour-hold @click="emit('import')"><Upload class="ic" aria-hidden="true" />Import</button>
          <button class="btn btn-sm btn-tag" data-tour="export" data-tour-hold @click="emit('export')"><Download class="ic" aria-hidden="true" />Export</button>
          <button class="btn btn-sm btn-tag danger" :disabled="erasing" @click="erase">
            <Trash2 class="ic" aria-hidden="true" />{{ confirmErase ? 'Tap again to erase' : 'Erase' }}
          </button>
          <p v-if="confirmErase" class="setting-note erase-note" role="alert">
            Erases every record, forecast and projection on this device<template v-if="syncState.status !== 'unpaired'">, and unpairs sync</template>.
            It can’t be undone: export first to keep a copy.
          </p>
          <p v-else-if="eraseMsg" class="setting-note erase-note" role="status">{{ eraseMsg }}</p>
        </div>
      </section>

      <section class="section">
        <h2 class="section-head">Settings</h2>
        <div class="setting">
          <span class="setting-label" id="unit-label">Unit</span>
          <div class="seg" role="radiogroup" aria-labelledby="unit-label">
            <button
              v-for="p in UNIT_PRESETS"
              :key="p.id"
              class="seg-btn"
              role="radio"
              :aria-checked="!customOpen && preset === p.id"
              :class="{ on: !customOpen && preset === p.id }"
              @click="pickPreset(p.id)"
            >
              {{ p.label }}
            </button>
            <button class="seg-btn" role="radio" :aria-checked="customOpen" :class="{ on: customOpen }" @click="pickCustom">
              Custom
            </button>
          </div>
          <div v-if="customOpen" class="custom">
            <input
              v-model="customText"
              class="input unit-input"
              maxlength="8"
              placeholder="£, kr, CHF…"
              aria-label="Custom unit: any symbol or word"
              autocapitalize="off"
              autocomplete="off"
              spellcheck="false"
              @input="applyCustom"
            />
            <div class="seg small" role="radiogroup" aria-label="Where the unit goes">
              <button class="seg-btn" role="radio" :aria-checked="!customAfter" :class="{ on: !customAfter }" @click="customAfter = false; applyCustom()">Before</button>
              <button class="seg-btn" role="radio" :aria-checked="customAfter" :class="{ on: customAfter }" @click="customAfter = true; applyCustom()">After</button>
            </div>
          </div>
          <p class="setting-note">Shows as <b class="money">{{ example }}</b>. Only the label changes: amounts aren’t converted.</p>
        </div>
      </section>

      <section class="section" data-tour="sync-section">
        <h2 class="section-head">Sync</h2>
        <div class="section-body sync-body">
          <p class="sync-note">{{ syncLine }}</p>
          <button class="btn btn-sm btn-tag" data-tour="pair" data-tour-hold @click="emit('sync')">
            <ArrowLeftRight class="ic" aria-hidden="true" />{{ syncState.status === 'unpaired' ? 'Pair a device' : 'Sync' }}
          </button>
        </div>
      </section>

      <!-- Whenever this is a browser tab, not the installed app (lib/install.ts). -->
      <section v-if="!inApp" class="section">
        <h2 class="section-head">App</h2>
        <div class="section-body">
          <button class="btn btn-sm btn-tag" @click="install">
            <MonitorDown class="ic" aria-hidden="true" />Install app
          </button>
        </div>
      </section>

      <button class="about" @click="emit('about')"><ShieldCheck class="ic" aria-hidden="true" />About Ledgerful</button>
    </nav>
  </Transition>
</template>

<style scoped>
.scrim {
  position: fixed;
  inset: 0;
  z-index: 85;
  background: var(--backdrop);
}

.drawer {
  position: fixed;
  z-index: 86;
  top: 0;
  bottom: 0;
  left: 0;
  width: min(80vw, 18rem);
  display: flex;
  flex-direction: column;
  padding: max(0.6rem, env(safe-area-inset-top)) 0.75rem max(1rem, env(safe-area-inset-bottom))
    max(0.75rem, env(safe-area-inset-left));
  background: var(--bg-elev);
  border-right: 1px solid var(--border);
  box-shadow: var(--shadow);
  overflow-y: auto;
}

.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.75rem;
}

.update {
  margin: 0 auto 0 0.5rem;
}


.top-right {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

/* look: a split button, dark/light on the left and ▾ for the list */
.split {
  position: relative;
  display: flex;
}

.hbtn {
  display: inline-grid;
  place-items: center;
  width: 36px;
  height: 34px;
  padding: 0;
  border: 1px solid var(--btn-border);
  background: var(--btn-bg);
  color: var(--btn-text);
}

.hbtn:first-child {
  border-radius: var(--btn-radius) 0 0 var(--btn-radius);
}

.hbtn.narrow {
  width: 26px;
  border-left: none;
  border-radius: 0 var(--btn-radius) var(--btn-radius) 0;
}

.hbtn.on {
  background: var(--btn-primary-bg);
  border-color: var(--btn-primary-bg);
  color: var(--btn-primary-text);
}

.looks-pop {
  position: absolute;
  top: calc(100% + 0.35rem);
  right: 0;
  z-index: 5;
  display: grid;
  gap: 0.1rem;
  min-width: 13.5rem;
  padding: 0.4rem;
  border: 1px solid var(--line);
  border-radius: 0.6rem;
  background: var(--panel);
  box-shadow: 0 10px 24px rgba(var(--shadow-rgb), 0.4);
}

.pop-title {
  padding: 0.35rem 0.45rem 0.15rem;
  color: var(--mute);
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.pop-option {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 36px;
  padding: 0 0.5rem;
  border: none;
  border-radius: 0.4rem;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: 0.9rem;
  text-align: left;
  white-space: nowrap;
}

.pop-option:hover,
.pop-option.active {
  background: var(--panel-2);
}

.pop-option.active {
  font-weight: 650;
}

.title {
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 1.15rem;
}


.ic {
  width: 1.05rem;
  height: 1.05rem;
  stroke-width: 1.75;
}

.section {
  border-top: 1px solid var(--line);
}

.section-head {
  margin: 0;
  font-family: inherit;
  padding: 0.6rem 0.2rem 0.45rem;
  color: var(--mute);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.about {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-height: var(--tap);
  margin-top: auto;
  padding: 0 0.2rem;
  border: none;
  border-top: 1px solid var(--line);
  background: none;
  color: var(--ink);
  font-weight: 650;
  text-align: left;
}



.sync-body {
  display: grid;
  gap: 0.4rem;
  justify-items: start;
}

.sync-note {
  margin: 0;
  color: var(--mute);
  font-size: 0.8rem;
}

.setting {
  display: grid;
  gap: 0.45rem;
  padding: 0 0.2rem 0.75rem;
}

.setting-label {
  font-size: 0.85rem;
  font-weight: 600;
}

/* A compact segmented choice, matching the tag buttons. */
.seg {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}

.seg-btn {
  height: 32px;
  padding: 0 0.65rem;
  border: 1px solid var(--btn-border);
  border-radius: var(--btn-radius);
  background: var(--btn-bg);
  color: var(--btn-text);
  font-size: 0.8rem;
  font-weight: 550;
}

.seg-btn.on {
  border-color: var(--accent);
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, var(--btn-bg));
}

.custom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.unit-input {
  width: 7rem;
  height: 32px;
  font-size: 16px; /* below 16px iOS zooms in on focus */
}

.setting-note {
  margin: 0;
  color: var(--mute);
  font-size: 0.78rem;
}

.section-body {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  padding: 0 0.2rem 0.75rem;
}

.erase-note {
  flex: 1 0 100%;
}





.swatch {
  display: inline-grid;
  place-items: center;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 1;
}

/* Small tag buttons, matte like the rest. */


.section-head:focus-visible,
.x:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.slide-enter-active,
.slide-leave-active {
  transition: transform 0.22s ease;
}
.slide-enter-from,
.slide-leave-to {
  transform: translateX(-100%);
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.22s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
