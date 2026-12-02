<script setup lang="ts">
// Pair a device / manage the pairing (☰ → Sync). One device shows a short
// code, the other types it; after that they sync by themselves whenever both
// are open on the same Wi-Fi (lib/peer/usePeerSync.ts).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { normalizeCode, showCode } from '../../lib/peer/crypto'
import {
  cancelPairing,
  hostPairing,
  joinPairing,
  setDeviceName,
  syncInfo,
  syncNow,
  syncState,
  unpair,
} from '../../lib/peer/usePeerSync'
import { fmtDateTime, localFromISO } from '../../lib/money'

const emit = defineEmits<{ (e: 'close'): void }>()

const info = computed(() => syncInfo())
const refresh = () => {}
const name = ref(info.value.deviceName)
const mode = ref<'choose' | 'show' | 'enter'>('choose')
const code = ref('')
const typed = ref('')
const busy = ref(false)
const err = ref('')
const confirmUnpair = ref(false)

const typedCode = computed(() => normalizeCode(typed.value))
const lastSync = computed(() => {
  const at = info.value.lastSyncAt ? localFromISO(info.value.lastSyncAt) : null
  return at ? fmtDateTime(at, { short: true }) : 'not yet'
})

function saveName() {
  setDeviceName(name.value)
  refresh()
  name.value = info.value.deviceName
}

async function show() {
  saveName()
  err.value = ''
  mode.value = 'show'
  const h = hostPairing()
  code.value = h.code
  try {
    await h.done
    refresh()
    mode.value = 'choose'
  } catch (e) {
    if ((e as Error).message !== 'cancelled') err.value = (e as Error).message
    mode.value = 'choose'
  }
}

async function join() {
  if (!typedCode.value) return
  saveName()
  err.value = ''
  busy.value = true
  try {
    await joinPairing(typedCode.value)
    refresh()
    mode.value = 'choose'
    typed.value = ''
  } catch (e) {
    if ((e as Error).message !== 'cancelled') err.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

function back() {
  cancelPairing()
  mode.value = 'choose'
  busy.value = false
}

function doUnpair() {
  if (!confirmUnpair.value) {
    confirmUnpair.value = true
    return
  }
  unpair()
  confirmUnpair.value = false
  refresh()
}

function close() {
  cancelPairing()
  emit('close')
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}
onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey)
  cancelPairing()
})
</script>

<template>
  <div class="backdrop" @click.self="close">
    <div class="panel" data-tour="sync-panel" role="dialog" aria-modal="true" aria-label="Sync">
      <header class="head">
        <h2>Sync</h2>
        <button class="btn btn-plain btn-icon x" aria-label="Close" @click="close">✕</button>
      </header>

      <div class="body">
        <!-- paired -->
        <template v-if="info.peer">
          <p>
            Paired with <b>{{ info.peer.name }}</b>. Whenever Ledgerful is open on both, on the same Wi-Fi, they
            catch up with each other and stay in sync. The newest change to each record or forecast wins.
          </p>
          <dl class="facts small">
            <dt>Status</dt>
            <dd :class="syncState.status">{{ syncState.note || 'Waiting' }}</dd>
            <dt>Last synced</dt>
            <dd>{{ lastSync }}</dd>
            <template v-if="syncState.lastResult">
              <dt>Last received</dt>
              <dd>{{ syncState.lastResult }}</dd>
            </template>
            <dt>This device</dt>
            <dd>{{ info.deviceName }}</dd>
          </dl>
          <div class="actions">
            <button class="btn btn-prominent" @click="syncNow(); refresh()">Sync now</button>
            <button class="btn btn-tag danger" @click="doUnpair">{{ confirmUnpair ? 'Tap again to unpair' : 'Unpair' }}</button>
          </div>
        </template>

        <!-- pairing -->
        <template v-else-if="mode === 'choose'">
          <p>
            Pair this device with another one, once. After that they sync by themselves whenever Ledgerful is open on
            both, on the same Wi-Fi. Your records go straight from one to the other over your network; Ledgerful’s
            site only passes an encrypted hello so they can find each other.
          </p>
          <label class="field">
            <span class="small muted">This device’s name</span>
            <input v-model="name" class="input" maxlength="40" @change="saveName" />
          </label>
          <div class="actions">
            <button class="btn btn-prominent" @click="show">Show a code</button>
            <button class="btn btn-tag" @click="mode = 'enter'">Enter a code</button>
          </div>
          <p class="small muted">Show the code on one device and enter it on the other.</p>
        </template>

        <template v-else-if="mode === 'show'">
          <p>On your other device: ☰ → Sync → <b>Enter a code</b>, and type:</p>
          <p class="code" aria-live="polite">{{ showCode(code) }}</p>
          <p class="small muted">Waiting for it… (the code works for 3 minutes)</p>
          <div class="actions"><button class="btn btn-ghost" @click="back">Cancel</button></div>
        </template>

        <template v-else>
          <label class="field">
            <span class="small muted">The code shown on your other device</span>
            <input
              v-model="typed"
              class="input code-input"
              maxlength="7"
              placeholder="K7M-4QP"
              autocapitalize="characters"
              autocomplete="off"
              spellcheck="false"
              enterkeyhint="go"
              @keydown.enter="join"
            />
          </label>
          <div class="actions">
            <button class="btn btn-prominent" :disabled="!typedCode || busy" @click="join">{{ busy ? 'Pairing…' : 'Pair' }}</button>
            <button class="btn btn-ghost" @click="back">Cancel</button>
          </div>
        </template>

        <p v-if="err" class="err small" role="alert">{{ err }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 95;
  background: var(--backdrop);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

@media (min-width: 40rem) {
  .backdrop {
    align-items: center;
  }
}

.panel {
  width: min(30rem, 100%);
  max-height: 90dvh;
  overflow-y: auto;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--radius) var(--radius) 0 0;
  padding-bottom: env(safe-area-inset-bottom);
}

@media (min-width: 40rem) {
  .panel {
    border-radius: var(--radius);
  }
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem 0.5rem 0 1rem;
}

.head h2 {
  margin: 0;
  font-size: 1.2rem;
}

.x {
  color: var(--mute);
  font-size: 1.3rem;
}

.body {
  padding: 0 1rem 1rem;
  display: grid;
  gap: 0.75rem;
}

.body p {
  margin: 0;
}

.field {
  display: grid;
  gap: 0.25rem;
}

.input {
  font-size: 16px; /* below 16px iOS zooms in on focus */
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.code {
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 2.2rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-align: center;
  padding: 0.5rem 0;
}

.code-input {
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 1.4rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.3rem 0.8rem;
  margin: 0;
}

.facts dt {
  color: var(--mute);
}

.facts dd {
  margin: 0;
}

.facts dd.connected {
  color: var(--pos);
}

.err {
  color: var(--negative);
}
</style>
