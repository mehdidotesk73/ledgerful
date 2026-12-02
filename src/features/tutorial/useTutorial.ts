// The guided tours: steps, each pointing at one part of the screen (found by its
// data-tour attribute) with a short line of text, grouped into tutorials
// (TUTORIALS: Present 101, Past 101, …; "Welcome to Ledgerful" plays the three 101s
// in a row). TutorialGuide.vue draws the rotating ring around the target and the
// dialog at the top right; Help → Tutorials lists them.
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
  /** Steps with the same group count as one part ("3 of 8", counted in the running tutorial); none for intros and ends. */
  group?: string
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

const STEP_LIST: TourStep[] = [
  words('welcome'),
  {
    ...words('new-record'),
    group: 'save',
    tab: 'present',
    targets: [t('record-save'), t('new-record')],
    focus: [t('record-editor')],
    hints: [hint('new-record', 'editor', t('record-save'))],
    done: (s, n) => n.records > s.records,
  },
  {
    ...words('balance-sheet'),
    group: 'balance',
    tab: 'present',
    targets: [t('balance-sheet')],
  },
  {
    // Two records give Past a line to draw; already there, this step is passed over.
    ...words('second-record'),
    group: 'second',
    tab: 'present',
    targets: [t('record-save'), t('new-record')],
    focus: [t('record-editor')],
    hints: [hint('second-record', 'editor', t('record-save'))],
    done: (s, n) => n.records > s.records,
    skip: (n) => n.records >= 2,
  },
  {
    ...words('past-tab'),
    group: 'past',
    targets: [t('tab-past')],
    focus: [t('tabs')],
    done: () => tab.value === 'past',
  },
  {
    ...words('past-charts'),
    group: 'past',
    tab: 'past',
    targets: [t('past-charts')],
  },
  {
    ...words('records'),
    group: 'records',
    tab: 'past',
    targets: [t('records')],
    done: () => on(t('record-view')),
  },
  {
    ...words('record-edit'),
    group: 'records',
    tab: 'past',
    targets: [`${t('record-view')} ${t('record-edit')}`, t('records')],
    focus: [t('record-view')],
    hints: [hint('record-edit', 'view', t('record-view')), hint('record-edit', 'list', t('records'))],
    done: () => on(t('record-save')),
  },
  {
    ...words('record-save'),
    group: 'records',
    tab: 'past',
    targets: [t('record-save')],
    focus: [t('record-editor')],
    done: () => !on(t('record-save')),
  },
  {
    ...words('future-tab'),
    group: 'future',
    targets: [t('tab-future')],
    focus: [t('tabs')],
    done: () => tab.value === 'future',
  },
  {
    ...words('projections'),
    group: 'projections',
    tab: 'future',
    targets: [t('projection-save'), t('projection-add')],
    focus: ['.dock', t('projections')],
    hints: [hint('projections', 'editor', t('projection-save'))],
    done: (s, n) => n.projections > s.projections,
  },
  {
    // The second one: "That's one. Now, add one more."
    ...words('projections-more'),
    group: 'projections',
    tab: 'future',
    targets: [t('projection-save'), t('projection-add')],
    focus: ['.dock', t('projections')],
    hints: [hint('projections-more', 'editor', t('projection-save'))],
    done: (s, n) => n.projections > s.projections,
  },
  {
    ...words('forecast'),
    group: 'forecast',
    tab: 'future',
    targets: [t('forecast-projections'), t('forecast-edit'), t('forecast-new')],
    focus: ['.dock', t('forecasts')],
    hints: [hint('forecast', 'editor', t('forecast-projections')), hint('forecast', 'edit', t('forecast-edit'))],
    done: (s, n) => n.picks > s.picks,
  },
  words('end'),
  words('module-end'),

  // ---- Data Transfer & Backup
  { ...words('data-menu'), group: 'export', targets: [t('menu')], done: () => on(t('menu-drawer')) },
  { ...words('data-export'), group: 'export', targets: [t('export'), t('menu')], focus: [t('data-section')], done: () => on(t('backup-export')) },
  { ...words('data-export-panel'), group: 'export', targets: [t('backup-export')] },
  {
    // the export panel may still be open: point at its ✕, then the menu, then Import
    ...words('data-import'),
    group: 'import',
    targets: [t('import'), t('backup-close'), t('menu')],
    focus: [t('data-section')],
    done: () => on(t('backup-import')),
  },
  { ...words('data-import-panel'), group: 'import', targets: [t('backup-import')] },
  { ...words('data-end'), group: 'move' },

  // ---- Syncing Devices
  { ...words('sync-menu'), group: 'open', targets: [t('menu')], done: () => on(t('menu-drawer')) },
  { ...words('sync-pair'), group: 'open', targets: [t('pair'), t('menu')], focus: [t('sync-section')], done: () => on(t('sync-panel')) },
  { ...words('sync-panel'), group: 'pair', targets: [t('sync-panel')] },
  { ...words('sync-after'), group: 'after', targets: [t('footer')] },

  // ---- Past-driven Forecasts
  { ...words('pd-past'), group: 'averages', targets: [t('tab-past')], focus: [t('tabs')], done: () => tab.value === 'past' },
  {
    ...words('pd-averages'),
    group: 'averages',
    tab: 'past',
    targets: [t('view-mix')],
    focus: [t('past-charts')],
    done: () => on(`${t('view-mix')}[aria-selected="true"]`),
  },
  { ...words('pd-donut'), group: 'averages', tab: 'past', targets: [t('past-charts')] },
  {
    ...words('pd-project'),
    group: 'link',
    tab: 'past',
    targets: [t('project-this')],
    focus: [t('past-charts')],
    done: () => on('.dock[aria-label="Project this"]'),
  },
  {
    ...words('pd-panel'),
    group: 'link',
    tab: 'past',
    targets: [t('project-add')],
    focus: ['.dock'],
    done: (s, n) => n.projections > s.projections,
  },
  {
    ...words('pd-future'),
    group: 'see',
    tab: 'future',
    targets: [`${t('projections')} .item:has(.linked)`, t('projections')],
    focus: [t('projections')],
  },
]
const STEPS: Record<string, TourStep> = Object.fromEntries(STEP_LIST.map((s) => [s.id, s]))

// ---- the tutorials: which steps each one plays, in order

/** A step in a tutorial, sometimes passed over there (Past 101 asks for a first record only if there's none). */
type RunEntry = string | { id: string; skip: (now: TourContext) => boolean }

export interface Tutorial {
  id: string
  title: string
  /** One line for the Tutorials list. */
  about: string
  /** Its steps. Empty: not written yet (listed as coming). */
  run: RunEntry[]
}

const PRESENT_101: RunEntry[] = ['new-record', 'balance-sheet']
const PAST_101: RunEntry[] = [
  { id: 'new-record', skip: (n) => n.records >= 1 },
  'second-record',
  'past-tab',
  'past-charts',
  'records',
  'record-edit',
  'record-save',
]
const FORECAST_101: RunEntry[] = ['future-tab', 'projections', 'projections-more', 'forecast']

const ABOUT = (TEXT as unknown as { tutorials: Record<string, { title: string; about: string }> }).tutorials
const tutorial = (id: string, run: RunEntry[]): Tutorial => ({ id, title: ABOUT[id].title, about: ABOUT[id].about, run })

export const TUTORIALS: Tutorial[] = [
  tutorial('welcome', ['welcome', ...PRESENT_101, ...PAST_101.slice(1), ...FORECAST_101, 'end']),
  tutorial('present-101', [...PRESENT_101, 'module-end']),
  tutorial('past-101', [...PAST_101, 'module-end']),
  tutorial('forecast-101', [...FORECAST_101, 'module-end']),
  tutorial('data', ['data-menu', 'data-export', 'data-export-panel', 'data-import', 'data-import-panel', 'data-end', 'module-end']),
  tutorial('sync', ['sync-menu', 'sync-pair', 'sync-panel', 'sync-after', 'module-end']),
  tutorial('past-forecasts', [
    // Averages need records: ask for one, then a second, only if they're missing
    { id: 'new-record', skip: (n) => n.records >= 1 },
    'second-record',
    'pd-past',
    'pd-averages',
    'pd-donut',
    'pd-project',
    'pd-panel',
    'pd-future',
    'module-end',
  ]),
]
const byId = (id: string) => TUTORIALS.find((x) => x.id === id && x.run.length) ?? null

interface RunStep {
  step: TourStep
  skip?: (now: TourContext) => boolean
}
function runOf(tut: Tutorial): RunStep[] {
  return tut.run.map((e) => {
    const id = typeof e === 'string' ? e : e.id
    const step = STEPS[id]
    if (!step) throw new Error(`No tour step "${id}"`)
    return typeof e === 'string' ? { step } : { step, skip: e.skip }
  })
}

const KEY = 'pocket-master:tutorial'

/** The open tab, kept in step by App.vue. */
export const tab = ref<TourTab>('present')

const state = reactive<{ tutorial: string; index: number | null; start: TourContext; first: TourContext }>({
  ...readSaved(),
  start: { records: 0, projections: 0, picks: 0 },
  /** The app as the tutorial began: which steps it passes over, for counting its parts. */
  first: { records: 0, projections: 0, picks: 0 },
})

/** Where the open tutorial is: { tutorial, index }. An older build stored just the welcome tour's index. */
function readSaved(): { tutorial: string; index: number | null } {
  const none = { tutorial: 'welcome', index: null }
  try {
    const v = localStorage.getItem(KEY)
    if (v == null) return none
    const o = /^\d+$/.test(v) ? { t: 'welcome', i: Number(v) } : (JSON.parse(v) as { t?: string; i?: number })
    const tut = byId(String(o.t))
    if (!tut || !Number.isInteger(o.i) || o.i! < 0 || o.i! >= tut.run.length) return none
    return { tutorial: tut.id, index: o.i! }
  } catch {
    return none
  }
}
function save() {
  try {
    if (state.index == null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify({ t: state.tutorial, i: state.index }))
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

  const run = computed(() => runOf(byId(state.tutorial) ?? TUTORIALS[0]))
  /** The parts of the open tutorial, in order (for "3 of 8"), leaving out steps passed over as it started. */
  const groups = computed(() => {
    const at = state.first
    return [...new Set(run.value.filter((r) => !(r.skip?.(at) || r.step.skip?.(at))).map((r) => r.step.group).filter((g): g is string => !!g))]
  })

  function goTo(i: number | null, dir: 1 | -1 = 1) {
    // Pass over steps that don't apply (a second record when there are two already).
    const now = context()
    const steps = run.value
    const skipped = (k: number) => !!(steps[k].skip?.(now) || steps[k].step.skip?.(now))
    while (i != null && i >= 0 && i < steps.length && skipped(i)) {
      if (i + dir < 0 || i + dir >= steps.length) break
      i += dir
    }
    state.index = i != null && i >= 0 && i < steps.length ? i : null
    state.start = context()
    save()
  }

  const step = computed(() => (state.index == null ? null : (run.value[state.index]?.step ?? null)))

  return {
    step,
    index: computed(() => state.index),
    active: computed(() => state.index != null),
    /** The running tutorial and how many steps it has. */
    tutorial: computed(() => byId(state.tutorial) ?? TUTORIALS[0]),
    length: computed(() => run.value.length),
    /** This step's part number in the running tutorial, and how many there are. */
    part: computed(() => {
      const g = step.value?.group
      return g ? { n: groups.value.indexOf(g) + 1, of: groups.value.length } : null
    }),
    context,
    /** Start a tutorial from its first step (the welcome tour unless named). */
    start: (id = 'welcome') => {
      if (!byId(id)) return
      state.tutorial = id
      state.first = context()
      goTo(0)
    },
    exit: () => goTo(null),
    next: () => goTo(state.index == null || state.index >= run.value.length - 1 ? null : state.index + 1),
    back: () => goTo(state.index == null ? null : Math.max(0, state.index - 1), -1),
    /** Has the open step's action happened? */
    isDone: () => {
      const s = step.value
      return !!s?.done && s.done(state.start, context())
    },
    /** The step's start snapshot (resumed after a reload: counted from then). */
    resume: () => {
      if (state.index != null) state.start = state.first = context()
    },
  }
}
