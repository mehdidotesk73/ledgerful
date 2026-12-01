// One colour per record line and per itemization category, the same on every
// chart (Past's Timeseries and Averages, a record's balance sheet). Categories
// take the colours after the lines', so the two don't start on the same colour.
import { computed } from 'vue'
import { categoryNames } from '../../lib/analysis'
import { lineNames } from '../../lib/finance'
import { colorFor } from './projectionText'
import { useTracker } from './useTracker'

const key = (s: string) => s.trim().toLowerCase()

export function useChartColors() {
  const { records } = useTracker()
  const lines = computed(() => lineNames(records.value))
  const categories = computed(() => categoryNames(records.value))
  const lineMap = computed(() => new Map(lines.value.map((n, i) => [key(n), colorFor(i)])))
  const catMap = computed(() => new Map(categories.value.map((n, i) => [key(n), colorFor(lines.value.length + i)])))
  return {
    lines,
    categories,
    lineColor: (name: string) => lineMap.value.get(key(name)) ?? 'var(--mute)',
    categoryColor: (name: string) => catMap.value.get(key(name)) ?? 'var(--mute)',
  }
}
