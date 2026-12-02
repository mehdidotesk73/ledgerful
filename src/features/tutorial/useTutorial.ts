// The guided tour: a list of steps, each pointing at one part of the screen
// (found by its data-tour attribute) with a short line of text. TutorialGuide.vue
// draws the rotating ring around it and the dialog at the top right.
//
// A step moves on by itself when the thing it asks for happens (a record saved,
// a tab opened, two projections added), checked every frame against the app's
// state and the page; steps that only show something have Next. Where you are is
// kept on this device, so a reload carries on from the same step.
import { computed, reactive, ref } from 'vue'
import { useTracker } from '../tracker/useTracker'

export type TourTab = 'past' | 'present' | 'future'

/** What the app looked like when a step began (to tell "one more record" etc.). */
export interface TourContext {
  records: number
  projections: number
  picks: number
}

export interface TourStep {
  id: string
  /** Which of the 7 parts it belongs to (shown as "3 of 7"); none for the welcome and the end. */
  part?: number
  title: string
  /** One or two short sentences; empty when the highlight says it all. */
  body: string
  /** The tab it happens on: elsewhere, the tour points at that tab first. */
  tab?: TourTab
  /** Where to point, first one on screen wins (e.g. the editor's Save while it's open, else the button that opens it). */
  targets?: string[]
  /** Different words while something is on screen (the first match wins). */
  hints?: { when: string; body: string }[]
  /** Moves on by itself once this is true. */
  done?: (start: TourContext, now: TourContext) => boolean
}

export const TOUR_PARTS = 7
const t = (name: string) => `[data-tour="${name}"]`
const on = (sel: string) => {
  const el = document.querySelector(sel)
  if (!el) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

export const STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'A quick tour',
    body: 'Seven short steps, from your first record to a forecast. Leave any time with Exit tutorial, and start it again from Help (?), top right.',
  },
  {
    id: 'new-record',
    part: 1,
    title: 'Save a record',
    body: 'Tap + New record and list your accounts: what you have as positive amounts, what you owe as negative ones.',
    tab: 'present',
    targets: [t('record-save'), t('new-record')],
    hints: [{ when: t('record-save'), body: 'Fill in a few lines, then save it.' }],
    done: (s, n) => n.records > s.records,
  },
  {
    id: 'balance-sheet',
    part: 2,
    title: 'Your balance sheet',
    body: 'What you own, what you owe, and the difference: your net equity. The donuts below show how it splits.',
    tab: 'present',
    targets: [t('balance-sheet')],
  },
  {
    id: 'past-tab',
    part: 3,
    title: 'The past',
    body: 'Every record you save becomes your history.',
    targets: [t('tab-past')],
    done: () => tab.value === 'past',
  },
  {
    id: 'past-charts',
    part: 3,
    title: 'Charts',
    body: 'Switch between Totals, Timeseries, Averages and Rates. Tap ⓘ under a chart for how to read it.',
    tab: 'past',
    targets: [t('past-charts')],
  },
  {
    id: 'records',
    part: 4,
    title: 'Your records',
    body: 'Tap a record to open it.',
    tab: 'past',
    targets: [t('records')],
    done: () => on(t('record-view')),
  },
  {
    id: 'record-edit',
    part: 4,
    title: 'Edit a record',
    body: 'This is that record as it was saved. Tap Edit to change it.',
    tab: 'past',
    targets: [`${t('record-view')} ${t('record-edit')}`, t('records')],
    hints: [
      { when: t('record-view'), body: 'This is that record as it was saved. Tap Edit to change it.' },
      { when: t('records'), body: 'Open a record again, then tap Edit.' },
    ],
    done: () => on(t('record-save')),
  },
  {
    id: 'record-save',
    part: 4,
    title: 'Change it',
    body: 'Change an amount, the date or the time, then update it. Or close the editor to leave it as it was.',
    tab: 'past',
    targets: [t('record-save')],
    done: () => !on(t('record-save')),
  },
  {
    id: 'future-tab',
    part: 5,
    title: 'The future',
    body: 'Future looks ahead from your latest record.',
    targets: [t('tab-future')],
    done: () => tab.value === 'future',
  },
  {
    id: 'projections',
    part: 6,
    title: 'Add two projections',
    body: 'A projection is an amount you expect: pay, rent, card spending. Add two.',
    tab: 'future',
    targets: [t('projection-save'), t('projection-add')],
    hints: [{ when: t('projection-save'), body: 'Name it, pick Recurring or One-time, set the amount and when, then save.' }],
    done: (s, n) => n.projections >= s.projections + 2,
  },
  {
    id: 'forecast',
    part: 7,
    title: 'Put them in a forecast',
    body: '',
    tab: 'future',
    targets: [t('forecast-projections'), t('forecast-edit'), t('forecast-new')],
    hints: [
      { when: t('forecast-projections'), body: 'Tick your projections, then save.' },
      { when: t('forecast-edit'), body: 'Tap Edit and tick your projections.' },
    ],
    done: (s, n) => n.picks > s.picks,
  },
  {
    id: 'end',
    title: 'That’s the tour',
    body: 'The chart shows where things are heading, and it’s on Present too. Start the tour again any time from Help (?).',
  },
]

const KEY = 'pocket-master:tutorial'

/** The open tab, kept in step by App.vue. */
export const tab = ref<TourTab>('present')

const state = reactive<{ index: number | null; start: TourContext }>({
  index: readSaved(),
  start: { records: 0, projections: 0, picks: 0 },
})

function readSaved(): number | null {
  try {
    const v = localStorage.getItem(KEY)
    const i = v == null ? NaN : Number(v)
    return Number.isInteger(i) && i >= 0 && i < STEPS.length ? i : null
  } catch {
    return null
  }
}
function save(i: number | null) {
  try {
    if (i == null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(i))
  } catch {
    /* private mode: just this time */
  }
}

export function useTutorial() {
  const { records, library, projections } = useTracker()

  const context = (): TourContext => ({
    records: records.value.length,
    projections: library.value.length,
    picks: projections.value.reduce((n, f) => n + f.itemIds.length, 0),
  })

  function goTo(i: number | null) {
    state.index = i != null && i >= 0 && i < STEPS.length ? i : null
    state.start = context()
    save(state.index)
  }

  const step = computed(() => (state.index == null ? null : STEPS[state.index]))

  return {
    step,
    index: computed(() => state.index),
    active: computed(() => state.index != null),
    context,
    start: () => goTo(0),
    exit: () => goTo(null),
    next: () => goTo(state.index == null || state.index >= STEPS.length - 1 ? null : state.index + 1),
    back: () => goTo(state.index == null ? null : Math.max(0, state.index - 1)),
    /** Has the open step's action happened? */
    isDone: () => {
      const s = step.value
      return !!s?.done && s.done(state.start, context())
    },
    /** The step's start snapshot (resumed after a reload: counted from then). */
    resume: () => {
      if (state.index != null) state.start = context()
    },
  }
}
