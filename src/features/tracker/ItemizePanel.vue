<script setup lang="ts">
// Break one record line down by category ("Amex −804.15 = Groceries −210 +
// Dining −95 + …"). A DockPanel draft: nothing changes until Save. The line
// keeps its own amount; the items explain it, and the rest shows as
// "Not itemized". Items take the line's sign unless toggled (a refund on a card).
import { computed, nextTick, reactive, ref } from 'vue'
import { newId } from '../../lib/finance'
import { type LineItem, MAX_CATEGORY_CHARS, itemsGap, itemsTotal } from '../../lib/itemize'
import { fmtMoney, roundMoney } from '../../lib/money'
import DockPanel from './DockPanel.vue'
import SignedMoneyInput from './SignedMoneyInput.vue'

const props = defineProps<{ lineName: string; lineAmount: number; items?: LineItem[]; suggestions: string[] }>()
const emit = defineEmits<{ (e: 'save', items: LineItem[] | undefined): void; (e: 'close'): void }>()

const owed = props.lineAmount < 0
const rows = reactive<LineItem[]>(props.items?.length ? props.items.map((i) => ({ ...i })) : [blank()])
const error = ref('')
const confirmClear = ref(false)
const list = ref<HTMLElement>()

function blank(): LineItem {
  return { id: newId(), category: '', amount: 0 }
}

async function add() {
  rows.push(blank())
  await nextTick()
  const inputs = list.value?.querySelectorAll<HTMLInputElement>('input.category')
  inputs?.[inputs.length - 1]?.focus()
}
function removeRow(id: string) {
  const i = rows.findIndex((r) => r.id === id)
  if (i >= 0) rows.splice(i, 1)
}

/** Rows that count: a category, or an amount (an empty row is just ignored). */
const filled = computed(() => rows.filter((r) => r.category.trim() || r.amount))
const total = computed(() => itemsTotal(filled.value))
const gap = computed(() => itemsGap({ amount: props.lineAmount, items: filled.value }))
/** Suggestions not already used in this breakdown. */
const options = computed(() => {
  const used = new Set(rows.map((r) => r.category.trim().toLowerCase()))
  return props.suggestions.filter((s) => !used.has(s.toLowerCase()))
})
const listId = `cat-${newId()}`

function save() {
  error.value = ''
  if (filled.value.some((r) => !r.category.trim())) {
    error.value = 'Give each item a category, or clear its amount.'
    return
  }
  const items = filled.value.map((r): LineItem => ({ id: r.id, category: r.category.trim().slice(0, MAX_CATEGORY_CHARS), amount: roundMoney(r.amount) }))
  emit('save', items.length ? items : undefined)
}

function clearAll() {
  if (!confirmClear.value) {
    confirmClear.value = true
    return
  }
  emit('save', undefined)
}
</script>

<template>
  <DockPanel :title="`Itemize ${lineName}`" draft-key="itemize" @close="emit('close')">
    <p class="intro small muted">
      Split {{ fmtMoney(lineAmount) }} by category. It doesn’t have to add up: whatever’s left shows as
      <i>not itemized</i>.
    </p>
    <datalist :id="listId">
      <option v-for="s in options" :key="s" :value="s" />
    </datalist>
    <ul ref="list" class="items">
      <li v-for="r in rows" :key="r.id" class="item">
        <input
          v-model="r.category"
          class="input category"
          :list="listId"
          :maxlength="MAX_CATEGORY_CHARS"
          placeholder="Category, e.g. Groceries"
          aria-label="Category"
          enterkeyhint="next"
        />
        <SignedMoneyInput v-model="r.amount" :default-negative="owed" :aria-label="`${r.category || 'Item'} amount`" />
        <button class="rm" :aria-label="`Remove ${r.category || 'item'}`" @click="removeRow(r.id)">✕</button>
      </li>
    </ul>
    <button class="btn btn-sm btn-tag add" @click="add">+ Add item</button>
    <p v-if="error" class="err small" role="alert">{{ error }}</p>

    <template #summary>
      <dl class="sums small">
        <dt>{{ lineName }}</dt>
        <dd class="money">{{ fmtMoney(lineAmount) }}</dd>
        <dt>Itemized</dt>
        <dd class="money">{{ fmtMoney(total) }}</dd>
        <dt>Not itemized</dt>
        <dd class="money" :class="{ done: gap === 0 }">{{ gap === 0 ? 'nothing, it adds up' : fmtMoney(gap) }}</dd>
      </dl>
    </template>

    <template #footer>
      <button v-if="items?.length" class="btn btn-tag danger clear" @click="clearAll">{{ confirmClear ? 'Tap again' : 'Clear' }}</button>
      <button class="btn btn-ghost" @click="emit('close')">Cancel</button>
      <button class="btn btn-prominent" @click="save">Save</button>
    </template>
  </DockPanel>
</template>

<style scoped>
:deep(.input) {
  min-height: 38px;
}

.intro {
  margin: 0 0 0.5rem;
}

.items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.4rem;
}

.item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 8.5rem 32px;
  gap: 0.35rem;
  align-items: center;
}

.category {
  width: 100%;
  min-width: 0;
}

.rm {
  width: 32px;
  height: 38px;
  border: none;
  background: none;
  color: var(--mute);
  padding: 0;
}

.add {
  margin-top: 0.55rem;
}

.err {
  color: var(--negative);
  margin: 0.5rem 0 0;
}

.sums {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.15rem 0.8rem;
  margin: 0;
}

.sums dt {
  color: var(--mute);
}

.sums dd {
  margin: 0;
  text-align: right;
  font-weight: 600;
}

.sums dd.done {
  color: var(--pos);
  font-weight: 500;
}

.clear {
  margin-right: auto;
}
</style>
