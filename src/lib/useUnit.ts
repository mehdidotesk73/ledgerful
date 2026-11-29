// The money unit, remembered on this device (like the look). Loaded when this
// module is imported (main.ts imports it before mounting), so the first paint
// already shows the right unit. It's a display label only: see money.ts.
import { watch } from 'vue'
import { normalizeUnit, setUnit, unit, type MoneyUnit } from './money'

const KEY = 'pocket-master:unit'

try {
  const raw = localStorage.getItem(KEY)
  if (raw) setUnit(normalizeUnit(JSON.parse(raw) as Partial<MoneyUnit>))
} catch {
  /* storage blocked or bad JSON: keep $ */
}

watch(
  () => ({ ...unit }),
  (u) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(u))
    } catch {
      /* private mode */
    }
  },
)

/** The presets offered in Settings; anything else is "Custom". */
export const UNIT_PRESETS: { id: string; label: string; unit: MoneyUnit }[] = [
  { id: 'usd', label: 'Dollar ($)', unit: { symbol: '$', after: false } },
  { id: 'eur', label: 'Euro (€)', unit: { symbol: '€', after: false } },
]

export function presetOf(u: MoneyUnit): string {
  return UNIT_PRESETS.find((p) => p.unit.symbol === u.symbol && p.unit.after === u.after)?.id ?? 'custom'
}

export { unit, setUnit }
