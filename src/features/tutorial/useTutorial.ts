// The guided tour: a list of steps, each pointing at one part of the screen
// (found by its data-tour attribute) with a short line of text. TutorialGuide.vue
// draws the rotating ring around it and the dialog at the top right.
//
// A step moves on by itself when the thing it asks for happens (a record saved,
// a tab opened, two projections added), checked every frame against the app's
// state and the page; steps that only show something have Next. Where you are is
// kept on this device, so a reload carries on from the same step. The words,
// shown and spoken, are in tour-text.json.
import { computed, reactive, ref } from 'vue'
import { useTracker } from '../tracker/useTracker'
import tourText from './tour-text.json'

export type TourTab = 'past' | 'present' | 'future'

/** What the app looked like when a step began (to tell "one more record" etc.). */
export interface TourContext {
  records: number
  projections: number
  picks: number
}

/** What a step says: on screen (`body`) and aloud (`speech`, written to be heard). */
export interface TourWords {
  body: string
  speech: string
}

export interface TourStep extends TourWords {
  id: string
  /** Which of the 7 parts it belongs to (shown as "3 of 7"); none for the welcome and the end. */
  part?: number
  title: string
  /** The tab it happens on: elsewhere, the tour points at that tab first. */
  tab?: TourTab
  /** Where to point, first one on screen wins (e.g. the editor's Save while it's open, else the button that opens it). */
  targets?: string[]
  /**
   * What stays sharp while the line plays (first one on screen wins), when it's more
   * than the ring's target: an open editor, the whole tab bar. Else the target.
   */
  focus?: string[]
  /** Different words while something is on screen (the first match wins). */
  hints?: (TourWords & { when: string })[]
  /** Moves on by itself once this is true. */
  done?: (start: TourContext, now: TourContext) => boolean
  /** Passed over, going forward or back, when this is true as the tour reaches it. */
  skip?: (now: TourContext) => boolean
}

export const TOUR_PARTS = 8
const t = (name: string) => `[data-tour="${name}"]`
const on = (sel: string) => {
  const el = document.querySelector(sel)
  if (!el) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

// The words live in tour-text.json (each spoken script has a recorded clip, see scripts/tour-voice.mjs).
type TextStep = { title: string; body: string; speech: string; hints?: Record<string, TourWords> }
const TEXT = tourText as unknown as { steps: Record<string, TextStep>; openTab: Record<TourTab, TourWords> }
function words(id: string) {
  const w = TEXT.steps[id]
  if (!w) throw new Error(`tour-text.json has no step "${id}"`)
  return { id, title: w.title, body: w.body, speech: w.speech }
}
function hint(id: string, name: string, when: string): TourWords & { when: string } {
  const h = TEXT.steps[id]?.hints?.[name]
  if (!h) throw new Error(`tour-text.json has no hint "${id}.${name}"`)
  return { ...h, when }
}
/** "Open Past to carry on" and its spoken version. */
export const openTabWords = (tab: TourTab): TourWords => TEXT.openTab[tab]

export const STEPS: TourStep[] = [
  words('welcome'),
  {
    ...words('new-record'),
    part: 1,
    tab: 'present',
    targets: [t('record-save'), t('new-record')],
    focus: [t('record-editor')],
    hints: [hint('new-record', 'editor', t('record-save'))],
    done: (s, n) => n.records > s.records,
  },
  {
    ...words('balance-sheet'),
    part: 2,
    tab: 'present',
    targets: [t('balance-sheet')],
  },
  {
    // Two records give Past a line to draw; already there, this step is passed over.
    ...words('second-record'),
    part: 3,
    tab: 'present',
    targets: [t('record-save'), t('new-record')],
    focus: [t('record-editor')],
    hints: [hint('second-record', 'editor', t('record-save'))],
    done: (s, n) => n.records > s.records,
    skip: (n) => n.records >= 2,
  },
  {
    ...words('past-tab'),
    part: 4,
    targets: [t('tab-past')],
    focus: [t('tabs')],
    done: () => tab.value === 'past',
  },
  {
    ...words('past-charts'),
    part: 4,
    tab: 'past',
    targets: [t('past-charts')],
  },
  {
    ...words('records'),
    part: 5,
    tab: 'past',
    targets: [t('records')],
    done: () => on(t('record-view')),
  },
  {
    ...words('record-edit'),
    part: 5,
    tab: 'past',
    targets: [`${t('record-view')} ${t('record-edit')}`, t('records')],
    focus: [t('record-view')],
    hints: [hint('record-edit', 'view', t('record-view')), hint('record-edit', 'list', t('records'))],
    done: () => on(t('record-save')),
  },
  {
    ...words('record-save'),
    part: 5,
    tab: 'past',
    targets: [t('record-save')],
    focus: [t('record-editor')],
    done: () => !on(t('record-save')),
  },
  {
    ...words('future-tab'),
    part: 6,
    targets: [t('tab-future')],
    focus: [t('tabs')],
    done: () => tab.value === 'future',
  },
  {
    ...words('projections'),
    part: 7,
    tab: 'future',
    targets: [t('projection-save'), t('projection-add')],
    focus: ['.dock', t('projections')],
    hints: [hint('projections', 'editor', t('projection-save'))],
    done: (s, n) => n.projections > s.projections,
  },
  {
    // The second one: "That's one. Now, add one more."
    ...words('projections-more'),
    part: 7,
    tab: 'future',
    targets: [t('projection-save'), t('projection-add')],
    focus: ['.dock', t('projections')],
    hints: [hint('projections-more', 'editor', t('projection-save'))],
    done: (s, n) => n.projections > s.projections,
  },
  {
    ...words('forecast'),
    part: 8,
    tab: 'future',
    targets: [t('forecast-projections'), t('forecast-edit'), t('forecast-new')],
    focus: ['.dock', t('forecasts')],
    hints: [hint('forecast', 'editor', t('forecast-projections')), hint('forecast', 'edit', t('forecast-edit'))],
    done: (s, n) => n.picks > s.picks,
  },
  words('end'),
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

  function goTo(i: number | null, dir: 1 | -1 = 1) {
    // Pass over steps that don't apply (a second record when there are two already).
    const now = context()
    while (i != null && i > 0 && i < STEPS.length - 1 && STEPS[i].skip?.(now)) i += dir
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
    back: () => goTo(state.index == null ? null : Math.max(0, state.index - 1), -1),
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
