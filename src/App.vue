<script setup lang="ts">
import { browser, windowReport } from './lib/install'
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import HelpModal from './components/HelpModal.vue'
import InstallHint from './components/InstallHint.vue'
import { debugState, logDebug, logAsText } from './debug'
import { setupPWAUpdates } from './pwa'
import { useVersionCheck } from './lib/useVersionCheck'
import { refreshHealth } from './lib/storage/store'
import { useStore } from './lib/storage/useStore'
import { loadTracker, reloadTracker, useTracker } from './features/tracker/useTracker'
import { CircleHelp, History, Menu, TrendingUp, Wallet } from '@lucide/vue'
import SideMenu from './components/SideMenu.vue'
import WelcomeScreen, { type WelcomeChoice } from './components/WelcomeScreen.vue'
import TutorialGuide from './features/tutorial/TutorialGuide.vue'
import TutorialsPanel from './features/tutorial/TutorialsPanel.vue'
import { tab as tourTab, useTutorial } from './features/tutorial/useTutorial'
import { setVoiceMode } from './lib/voice/voice'
import TapTip from './components/TapTip.vue'
import TodayView from './features/tracker/TodayView.vue'
import FutureView from './features/tracker/FutureView.vue'
import HistoryView from './features/tracker/HistoryView.vue'
import BackupModal from './features/tracker/BackupModal.vue'
import SyncModal from './features/tracker/SyncModal.vue'
import { onSyncApplied, startSync, syncInfo, syncState } from './lib/peer/usePeerSync'

const buildId = __BUILD_ID__
const buildTime = __BUILD_TIME__
const showDebug = ref(false)
const copied = ref(false)

// Update available affordance: shown when the origin serves a different build
// (version.json) or a downloaded service worker is waiting for a quiet moment.
const { status: versionStatus, published, checkNow } = useVersionCheck()
const { reloadLatest, updateWaiting, applyUpdate } = setupPWAUpdates(() => {
  checkNow()
  refreshHealth()
})
const updateAvailable = computed(() => versionStatus.value === 'update-ready' || updateWaiting.value)

// ---- app state: storage + tracker
const { state: store, needsInstallWarning, dataLabel } = useStore()
const { loaded, records, loadError } = useTracker()
onMounted(() => {
  // Device sync starts once the data is loaded; changes it receives reload the screens.
  onSyncApplied(reloadTracker)
  loadTracker().then(() => {
    if (!loadError.value) startSync()
  })
  // One line, once: what the browser says about tab vs app (ask for Copy log if App / Tab looks wrong).
  try {
    logDebug(windowReport())
  } catch {
    /* never let a diagnostic break start-up */
  }
})

type Tab = 'past' | 'present' | 'future'
const TABS: { id: Tab; label: string; icon: typeof History }[] = [
  { id: 'past', label: 'Past', icon: History },
  { id: 'present', label: 'Present', icon: Wallet },
  { id: 'future', label: 'Future', icon: TrendingUp },
]
function initialTab(): Tab {
  try {
    const t = localStorage.getItem('tab') as Tab | null
    if (t && TABS.some((x) => x.id === t)) return t
  } catch {
    /* private mode */
  }
  return 'present'
}
// Side menu (☰) and the Export / Import sheet it opens.
const showMenu = ref(false)
const transfer = ref<'export' | 'import' | null>(null)
const showSync = ref(false)

function openTransfer(section: 'export' | 'import') {
  showMenu.value = false
  transfer.value = section
}

// The welcome screen: once on first open, then from the side menu.
const WELCOMED_KEY = 'pocket-master:welcomed'
function seenWelcome(): boolean {
  try {
    return localStorage.getItem(WELCOMED_KEY) === '1'
  } catch {
    return true
  }
}
const welcome = ref<{ first: boolean } | null>(seenWelcome() ? null : { first: true })
const tour = useTutorial()
function closeWelcome(choice?: WelcomeChoice) {
  // The welcome's last step: walk me through (the tour to read), talk me through (read aloud: the tap
  // lets the phone play sound), or skip.
  if (welcome.value?.first && (choice === 'walk' || choice === 'talk')) {
    setVoiceMode(choice === 'talk' ? 'voice' : 'text')
    tour.start()
  }
  welcome.value = null
  try {
    localStorage.setItem(WELCOMED_KEY, '1')
  } catch {
    /* private mode */
  }
}
function openWelcome() {
  showMenu.value = false
  welcome.value = { first: false }
}

// Footer, right: App or Tab, and the save state only when it's worth seeing
// (a write in progress, or one that failed). Details are in the tap pop-up.
const saveNote = computed(() => (store.saveState === 'saving' ? 'Saving…' : store.saveState === 'error' ? 'Save failed' : ''))
const whereLabel = computed(() => (store.health.installed ? 'App' : 'Tab'))
const statusLabel = computed(() => `${saveNote.value ? `${saveNote.value}. ` : ''}Running as ${store.health.installed ? 'the installed app' : `a ${browser.name} tab`}${syncState.status === 'connected' ? ', syncing' : ''}. Tap for details`)

const tab = ref<Tab>(initialTab())
// The tour follows the open tab (its steps say which tab they happen on).
watch(tab, (t) => (tourTab.value = t), { immediate: true })
/** Where the selected pill sits (0–2), and which way the page content slides in. */
const tabIndex = computed(() => TABS.findIndex((x) => x.id === tab.value))
const tabDir = ref<'fwd' | 'back'>('fwd')
function go(t: Tab) {
  tabDir.value = TABS.findIndex((x) => x.id === t) >= tabIndex.value ? 'fwd' : 'back'
  tab.value = t
  try {
    localStorage.setItem('tab', t)
  } catch {
    /* private mode */
  }
  window.scrollTo({ top: 0 })
}
const helpForTab: Record<Tab, string> = { past: 'past', present: 'present', future: 'future' }
const alreadyLatest = ref(false)

const errorCount = computed(() => debugState.logs.filter((l) => l.kind === 'error').length)

// Copy the log so the user can paste it back to Claude. This is the only
// channel from a phone with no console, so it gets a fallback: clipboard.*
// needs a secure context, and a silent failure here loses the whole report.
async function copyLog() {
  const text = logAsText(buildId, buildTime)
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, text.length) // iOS ignores select() alone
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    if (!ok) {
      logDebug('Could not copy automatically — select the log text and copy it by hand.', 'warn')
      return
    }
  }
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

// Reload to latest build. Ask the origin first: if we're already current,
// say so instead of reloading into the same version. 'unknown' (offline, or
// `vite dev`) falls through to the forced reload.
/** The menu's Update button: close the menu and switch to the new build. */
function onUpdateFromMenu() {
  showMenu.value = false
  onReloadLatest()
}

async function onReloadLatest() {
  // A worker already downloaded and waiting: switch to it (falls back to a forced reload).
  if (updateWaiting.value) {
    await applyUpdate()
    return
  }
  if ((await checkNow()) === 'current') {
    alreadyLatest.value = true
    setTimeout(() => (alreadyLatest.value = false), 2000)
    return
  }
  logDebug('Reloading to latest build...')
  await reloadLatest()
}

// Help modal state
const showHelp = ref(false)
const showTutorials = ref(false)
const helpDoc = ref('overview')
function openHelp() {
  helpDoc.value = helpForTab[tab.value]
  showHelp.value = true
}
</script>

<template>
  <main class="app">
    <!-- If the page ever runs under the status bar (black-translucent), this strip keeps scrolled
         content from showing through there. With the current 'black' style (index.html) the inset is
         0 and it has no height. -->
    <div class="status-shade" aria-hidden="true"></div>
    <!-- One compact bar: menu · the three tabs · help. The app's name lives in the menu, the
         welcome screen and under the Home Screen icon; the look picker is in the menu. -->
    <header class="bar">
      <h1 class="sr-only">Ledgerful</h1>
      <div class="bar-left">
        <button
          class="btn btn-plain btn-icon menu-btn"
          data-tour="menu"
          data-tour-hold
          :aria-label="updateAvailable ? 'Menu (an update is ready)' : 'Menu'"
          title="Menu"
          :aria-expanded="showMenu"
          @click="showMenu = true"
        >
          <Menu class="ic" aria-hidden="true" />
          <span v-if="updateAvailable" class="update-dot" aria-hidden="true"></span>
        </button>
      </div>
      <nav class="tabs" data-tour="tabs" aria-label="Sections">
      <div class="seg" :class="tabDir" :style="{ '--i': tabIndex }">
        <!-- one pill; its leading edge moves first and its back edge follows, so it stretches as it slides -->
        <span class="pill" aria-hidden="true"></span>
        <button
          v-for="t in TABS"
          :key="t.id"
          :class="{ on: tab === t.id }"
          :aria-current="tab === t.id ? 'page' : undefined"
          :data-tour="`tab-${t.id}`"
          data-tour-hold
          @click="go(t.id)"
        >
          <component :is="t.icon" class="tab-ic" aria-hidden="true" />{{ t.label }}
        </button>
      </div>
      </nav>
      <button class="btn btn-plain btn-icon" aria-label="Help" title="Help" @click="openHelp">
        <CircleHelp class="ic" aria-hidden="true" />
      </button>
    </header>

    <div class="content">
      <InstallHint v-if="loaded" :has-data="records.length > 0" />

      <p v-if="store.saveState === 'error'" class="store-error" role="alert">
        {{ store.lastError || 'Saving failed.' }} Tap <b>View logs</b> below for details.
      </p>
      <p v-if="loadError" class="store-error" role="alert">Couldn’t load your data: {{ loadError }}</p>

      <div v-if="!loaded" class="loading muted">Loading your data…</div>
      <Transition v-else :name="`page-${tabDir}`" mode="out-in">
        <HistoryView v-if="tab === 'past'" @open-future="go('future')" />
        <TodayView v-else-if="tab === 'present'" @backup="openTransfer('export')" />
        <FutureView v-else />
      </Transition>
    </div>

    <footer class="debug" data-tour="footer">
      <!-- One row. Left: this build (tap for details) and Reload latest. Right: View logs and
           where the app runs + save state (tap for details). Thin dividers between the items. -->
      <div class="status-row">
        <div class="foot-group">
          <TapTip align="left" :label="`Build ${buildId}`">
            build {{ buildId }}<span v-if="updateAvailable" class="dot" aria-hidden="true"></span>
            <template #tip>
              <span>Built {{ buildTime }}</span>
              <span v-if="versionStatus === 'current'">Up to date</span>
              <span v-else-if="updateAvailable">{{ published?.commit ?? 'A newer build' }} is ready: tap Reload latest</span>
              <span v-else>Checking for updates…</span>
            </template>
          </TapTip>
          <span class="foot-sep" aria-hidden="true"></span>
          <button
            class="btn btn-sm btn-pill btn-ghost"
            :class="{ 'btn-prominent': updateAvailable }"
            @click="onReloadLatest"
          >
            {{
              alreadyLatest
                ? 'Up to date ✓'
                : updateAvailable
                  ? 'Update ready · Reload'
                  : 'Reload latest'
            }}
          </button>
        </div>
        <div class="foot-group">
          <button
            class="btn btn-sm btn-pill btn-ghost logs-btn"
            :class="{ 'has-errors': errorCount > 0 }"
            @click="showDebug = !showDebug"
          >
            {{ showDebug ? 'Hide logs' : 'View logs' }}
            <span v-if="errorCount" class="err-count">{{ errorCount }}</span>
          </button>
          <span class="foot-sep" aria-hidden="true"></span>
          <TapTip align="right" :label="statusLabel">
            <span v-if="saveNote" class="save-state" :class="store.saveState">{{ saveNote }} ·</span>
            {{ whereLabel }}<span v-if="syncState.status === 'connected'" class="sync-mark" aria-hidden="true"> · ⇄</span>
            <template #tip>
              <span>{{ store.health.installed ? 'Running as the installed app.' : `Running in a ${browser.name} tab.` }}</span>
              <span>{{
                store.health.persisted
                  ? 'Persistent: the browser has promised to keep your files.'
                  : store.health.persisted === false
                    ? 'Not persistent: the browser may clear your files when the device runs low on space.'
                    : 'The browser doesn’t say whether it will keep your files.'
              }}</span>
              <span>Your data: {{ dataLabel }}</span>
              <span v-if="syncState.status !== 'unpaired'">Sync: {{ syncState.note || `paired with ${syncInfo().peer?.name}` }}</span>
              <span v-if="saveNote">{{ store.saveState === 'error' ? 'The last change couldn’t be saved: see View logs.' : 'Saving a change…' }}</span>
            </template>
          </TapTip>
        </div>
      </div>

      <p v-if="needsInstallWarning" class="storage-warn">
        The browser may clear your files when the device runs low on space. Export a backup now and then.
      </p>

      <div v-if="showDebug" class="log-window">
        <div class="log-head">
          <span class="muted">
            {{ debugState.logs.length }} {{ debugState.logs.length === 1 ? 'entry' : 'entries' }}
          </span>
          <button class="btn btn-sm btn-pill btn-ghost" @click="copyLog">
            {{ copied ? 'Copied ✓' : 'Copy log' }}
          </button>
        </div>
        <p class="log-hint muted">
          Something not working? Tap <strong>Copy log</strong> and paste it to Claude.
        </p>
        <ul class="debug-log">
          <li v-if="!debugState.logs.length" class="muted">No log entries yet.</li>
          <li v-for="(l, i) in debugState.logs" :key="i" :class="l.kind">
            <span class="muted">{{ l.time }}</span> {{ l.msg
            }}<span v-if="l.count > 1" class="repeat">×{{ l.count }}</span>
          </li>
        </ul>
      </div>
    </footer>

    <SideMenu :open="showMenu" @close="showMenu = false" @export="openTransfer('export')" @import="openTransfer('import')" @about="openWelcome" :update-available="updateAvailable" @update="onUpdateFromMenu" @sync="showMenu = false; showSync = true" />
    <WelcomeScreen v-if="welcome" :first="welcome.first" @close="closeWelcome" />
    <BackupModal v-if="transfer" :key="transfer" :section="transfer" @close="transfer = null" />
    <SyncModal v-if="showSync" @close="showSync = false" />
    <HelpModal :open="showHelp" :initial-doc="helpDoc" @close="showHelp = false" @tutorials="showHelp = false; showTutorials = true" />
    <TutorialsPanel v-if="showTutorials" @close="showTutorials = false" @start="(id) => ((showTutorials = false), tour.start(id))" />
    <TutorialGuide v-if="loaded" />
  </main>
</template>

<style scoped>
.app {
  max-width: 60rem;
  margin: 0 auto;
  /* a gap below the status bar too: iOS's soft top-edge blur reaches a little past it */
  padding: calc(env(safe-area-inset-top, 0px) + 0.75rem) max(1rem, env(safe-area-inset-right))
    calc(8rem + env(safe-area-inset-bottom, 0px)) max(1rem, env(safe-area-inset-left));
}

.status-shade {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 40;
  height: env(safe-area-inset-top, 0px);
  background: var(--bg);
}

/* The one top bar: menu · tabs · help. Sticky, just below the status bar. */
.bar {
  position: sticky;
  top: env(safe-area-inset-top, 0px);
  z-index: 30;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.4rem;
  padding: 0.35rem 0;
  margin-bottom: 0.6rem;
  /* each look's --bar-bg is the page's colour at the top, so the bar matches it but hides the pattern */
  background: var(--bar-bg, var(--bg));
}

.bar-left {
  position: relative;
}

/* the Update chip hangs just below the menu button, so the tabs keep their width */

.tabs {
  min-width: 0;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

/* Segmented control: a neutral track with a card-coloured pill that slides to the open tab. */
.seg {
  --pad: 4px;
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  padding: var(--pad);
  border: 1px solid var(--line);
  border-radius: 0.75rem;
  background: color-mix(in srgb, var(--bg) 88%, #000);
}

.pill {
  /* width of one tab; the pill's left and right edges sit on tab boundaries */
  --w: calc((100% - 2 * var(--pad)) / 3);
  position: absolute;
  top: var(--pad);
  bottom: var(--pad);
  left: calc(var(--pad) + var(--i) * var(--w));
  right: calc(var(--pad) + (2 - var(--i)) * var(--w));
  border-radius: 0.55rem;
  background: var(--panel);
  box-shadow:
    0 1px 2px rgba(var(--shadow-rgb), 0.25),
    0 0 0 1px var(--line);
  --lead: 0.32s cubic-bezier(0.3, 0, 0.2, 1);
  --follow: 0.5s cubic-bezier(0.4, 0, 0.1, 1) 0.06s;
}

/* moving right: the right edge leads; moving left: the left edge leads */
.seg.fwd .pill {
  transition:
    right var(--lead),
    left var(--follow);
}

.seg.back .pill {
  transition:
    left var(--lead),
    right var(--follow);
}

.seg button {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  min-height: 32px;
  min-width: 0;
  border: none;
  background: none;
  color: var(--mute);
  font-weight: 650;
  font-size: 0.86rem;
  padding: 0 0.2rem;
  white-space: nowrap;
  transition: color 0.2s;
}

.seg button:hover {
  color: var(--ink);
}

.seg button.on {
  color: var(--accent);
}

.tab-ic {
  flex: none;
  width: 16px;
  height: 16px;
  stroke-width: 1.75;
}

/* page content: fades in, sliding a little from the side of travel */
.page-fwd-enter-active,
.page-back-enter-active {
  transition:
    opacity 0.22s ease-out,
    transform 0.22s ease-out;
}

.page-fwd-leave-active,
.page-back-leave-active {
  transition: opacity 0.12s ease-in;
}

.page-fwd-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.page-back-enter-from {
  opacity: 0;
  transform: translateY(-10px);
}

.page-fwd-leave-to,
.page-back-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .seg.fwd .pill,
  .seg.back .pill,
  .seg button,
  .page-fwd-enter-active,
  .page-back-enter-active,
  .page-fwd-leave-active,
  .page-back-leave-active {
    transition: none;
  }
}

.store-error {
  margin: 0 0 1rem;
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--negative);
  border-radius: 0.6rem;
  color: var(--ink);
  background: color-mix(in srgb, var(--negative) 15%, transparent);
  font-size: 0.9rem;
}

.storage-warn {
  margin: 0.4rem 0 0;
  font-size: 0.75rem;
  color: var(--projection);
}

.save-state.saving {
  color: var(--projection);
}

.save-state.error {
  color: var(--negative);
  font-weight: 700;
}

.loading {
  padding: 3rem 0;
  text-align: center;
}

.title-row {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.6rem;
}

.app-title {
  grid-column: 2;
  justify-self: center;
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: clamp(1.15rem, 4.5vw, 1.5rem);
  line-height: 1.1;
  white-space: nowrap;
}

.head-left {
  grid-column: 1;
  justify-self: start;
  align-self: start;
  display: flex;
  align-items: flex-start;
  gap: 0.35rem;
  min-width: 0;
}






/* Header controls: matte icon buttons, as in the editor's top bar. */
.head-right {
  grid-column: 3;
  justify-self: end;
  align-self: start;
  display: flex;
  gap: 0.35rem;
}





.pop-option:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.ic {
  width: 1.15rem;
  height: 1.15rem;
  stroke-width: 1.75;
}

.split-group {
  position: relative;
  display: inline-flex;
  gap: 1px;
}

.split-group > .head-btn:first-child {
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}

.split-group > .head-btn:nth-child(2) {
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
}

.pop-menu {
  position: absolute;
  z-index: 80;
  top: calc(100% + 4px);
  right: 0;
  display: grid;
  gap: 0.3rem;
  min-width: 13rem;
  padding: 0.45rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-elev);
  box-shadow: var(--shadow);
}

.pop-menu-title {
  padding: 0.2rem 0.2rem 0.1rem;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.pop-option {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 40px;
  padding: 0 0.6rem;
  border: 1px solid var(--btn-border);
  border-radius: var(--btn-radius);
  background: var(--btn-bg);
  color: var(--btn-text);
  font-size: 0.88rem;
  font-weight: 550;
  text-align: left;
}

.pop-option:hover {
  background: var(--btn-bg-hover);
}

.pop-option.active {
  background: var(--btn-primary-bg);
  border-color: var(--btn-primary-bg);
  color: var(--btn-primary-text);
}

.swatch {
  display: inline-grid;
  place-items: center;
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  font-size: 0.55rem;
  line-height: 1;
  box-shadow: 0 0 0 1px var(--btn-border);
}

.content {
  padding: 1rem 0;
  min-height: 60vh;
}

.muted {
  color: var(--text-muted);
  font-weight: 400;
  font-size: 0.85rem;
}

/* The footer is docked to the bottom of the screen; the page leaves room for it
   (padding-bottom on .app). The log opens upward inside it and scrolls. */
.debug {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 35;
  /* no overflow clip here: the status pop-ups open above the footer (the log scrolls itself) */
  padding: 0.4rem max(1rem, env(safe-area-inset-right)) max(0.45rem, env(safe-area-inset-bottom))
    max(1rem, env(safe-area-inset-left));
  border-top: 1px solid var(--border);
  background: color-mix(in srgb, var(--bg) 94%, transparent);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.debug > * {
  max-width: 60rem;
  margin-left: auto;
  margin-right: auto;
}

/* the update dot on the menu button */
.menu-btn {
  position: relative;
}

.update-dot {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: var(--accent);
  box-shadow: 0 0 0 2px var(--bg);
}

.status-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem 0.75rem;
  color: var(--text-muted);
  font-size: 0.72rem;
}

/* A group of footer items (left: build + reload; right: logs + app/tab), divided by thin lines. */
.foot-group {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-width: 0;
}

.foot-sep {
  width: 1px;
  height: 14px;
  background: var(--border);
  flex-shrink: 0;
}

.sync-mark {
  color: var(--pos);
}

.status-row .dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--accent);
}

/* An error the user can't notice is an error they won't report — so the
   button that opens the log carries the count, in the danger colour. */
.logs-btn.has-errors {
  border-color: var(--danger);
  color: var(--danger);
  font-weight: 600;
}

.err-count {
  display: inline-block;
  min-width: 1.05rem;
  margin-left: 0.3rem;
  padding: 0 0.25rem;
  border-radius: 999px;
  background: var(--danger);
  color: #fff;
  font-size: 0.65rem;
  line-height: 1.05rem;
  text-align: center;
}

.log-window {
  margin-top: 0.5rem;
  max-height: 55dvh;
  overflow-y: auto;
}

.log-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.log-hint {
  margin: 0.25rem 0 0;
  font-size: 0.7rem;
}

.repeat {
  margin-left: 0.35rem;
  opacity: 0.65;
}


/* footer actions: small rounded pills (not .pill: that's the tab bar's slider) */



.debug-log {
  list-style: none;
  padding: 0.5rem;
  margin: 0.4rem 0 0;
  background: var(--paper-code-bg);
  color: var(--paper-text);
  border: 1px solid var(--border);
  border-radius: 0.4rem;
  font-family: ui-monospace, monospace;
  font-size: 0.7rem;
  line-height: 1.5;
  max-height: 12rem;
  overflow: auto;
}

.debug-log .error {
  color: var(--danger);
}

.debug-log .warn {
  color: var(--warn);
}


</style>
