// Tab or app, and how to install. The one place that knows browsers differ.
//
// - isAppWindow(): is the app running in its own app window (installed: Home
//   Screen, Dock, desktop app) rather than a browser tab? Anything the browser
//   reports as not a normal tab counts, plus iOS's Home Screen flag.
// - browserInfo(): which browser, and whether its tab and its installed app
//   share one set of files. Chrome / Edge (and other Chromium browsers) do;
//   Safari, and every browser on iPhone / iPad (all WebKit underneath), keep
//   the installed app's files separate from the tab's.
// - installMethod: how to install from here. 'prompt' when a Chromium browser
//   has offered its own install dialog; otherwise the steps for this browser.
//   runInstall() shows the dialog, or says the steps should be shown.
//
// Chromium's offer (beforeinstallprompt) fires once, early in the load, and is
// gone if nobody listens: so it's caught when this module is imported (main.ts
// imports it before mounting), not by a component that mounts later.
import { computed, ref, shallowRef } from 'vue'

// ---------------------------------------------------------------- tab or app

// Not 'fullscreen': a browser window put into full screen (the Mac's green button,
// F11) reports it for an ordinary tab too. A full-screen app window still counts
// if it also reports standalone; otherwise it reads as a tab, which only means
// the install suggestion shows.
const APP_MODES = ['standalone', 'minimal-ui', 'window-controls-overlay']

const mode = (m: string) => !!window.matchMedia?.(`(display-mode: ${m})`).matches

export function isAppWindow(): boolean {
  if (typeof window === 'undefined') return false
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true
  // "browser" (a normal tab) wins: some browsers also report an app mode in a tab.
  if (mode('browser')) return false
  return APP_MODES.some(mode)
}

/** What the browser reports, for the on-screen log: "display-mode: browser; standalone: no". */
export function windowReport(): string {
  if (typeof window === 'undefined') return ''
  const on = ['browser', 'fullscreen', ...APP_MODES].filter(mode)
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone
  return `display-mode: ${on.join(', ') || 'none'}; iOS standalone: ${standalone === undefined ? 'n/a' : standalone ? 'yes' : 'no'} → ${isAppWindow() ? 'App' : 'Tab'} (${browser.name})`
}

/** Reactive: true in the app window. Updates if the browser moves the page between tab and app. */
export const inApp = ref(isAppWindow())
if (typeof window !== 'undefined') {
  for (const m of ['browser', ...APP_MODES]) {
    window.matchMedia?.(`(display-mode: ${m})`).addEventListener?.('change', () => (inApp.value = isAppWindow()))
  }
}

// ---------------------------------------------------------------- browser

export type BrowserFamily = 'ios' | 'mac-safari' | 'chromium' | 'firefox' | 'other'

export interface BrowserInfo {
  family: BrowserFamily
  /** For people: "Safari", "Chrome on iPhone", "Edge"… */
  name: string
  /** True when the installed app keeps its own files, apart from the browser tab's. */
  separateData: boolean
}

export function browserInfo(ua = navigator.userAgent, platform = navigator.platform, touch = navigator.maxTouchPoints ?? 0): BrowserInfo {
  const iPad = /iPad/.test(ua) || (platform === 'MacIntel' && touch > 1)
  const iOS = iPad || /iPhone|iPod/.test(ua)
  const device = iPad ? 'iPad' : 'iPhone'
  if (iOS) {
    const name = /CriOS/.test(ua) ? `Chrome on ${device}` : /EdgiOS/.test(ua) ? `Edge on ${device}` : /FxiOS/.test(ua) ? `Firefox on ${device}` : 'Safari'
    return { family: 'ios', name, separateData: true }
  }
  if (/Firefox\//.test(ua)) return { family: 'firefox', name: 'Firefox', separateData: false }
  if (/Edg\//.test(ua)) return { family: 'chromium', name: 'Edge', separateData: false }
  if (/OPR\//.test(ua)) return { family: 'chromium', name: 'Opera', separateData: false }
  if (/Chrome\//.test(ua) || /Chromium\//.test(ua)) return { family: 'chromium', name: 'Chrome', separateData: false }
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return { family: 'mac-safari', name: 'Safari', separateData: true }
  return { family: 'other', name: 'this browser', separateData: false }
}

export const browser = typeof navigator === 'undefined' ? browserInfo('', '', 0) : browserInfo()

// ---------------------------------------------------------------- install

type BIPEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
const offer = shallowRef<BIPEvent | null>(null)

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // keep it for our own button instead of the mini-infobar
    offer.value = e as BIPEvent
  })
  window.addEventListener('appinstalled', () => (offer.value = null))
}

/**
 * How to install from here:
 * - prompt: the browser's own dialog (Chromium, when it has offered)
 * - ios-share: Share → Add to Home Screen (any browser on iPhone / iPad)
 * - mac-dock: File → Add to Dock (Safari on a Mac)
 * - chromium-menu: the install icon in the address bar, or the browser menu
 *   (Chromium without an offer: usually already installed, so "Open in app")
 * - none: this browser can't install web apps (Firefox on a computer, others)
 */
export type InstallMethod = 'prompt' | 'ios-share' | 'mac-dock' | 'chromium-menu' | 'none'

export const installMethod = computed<InstallMethod>(() => {
  if (offer.value) return 'prompt'
  switch (browser.family) {
    case 'ios':
      return 'ios-share'
    case 'mac-safari':
      return 'mac-dock'
    case 'chromium':
      return 'chromium-menu'
    default:
      return 'none'
  }
})

/** The browser's install dialog when there is one ('prompted'); otherwise show the steps ('steps'). */
export async function runInstall(): Promise<'prompted' | 'steps'> {
  const ev = offer.value
  if (!ev) return 'steps'
  offer.value = null // an offer can be used once
  await ev.prompt()
  await ev.userChoice.catch(() => null)
  return 'prompted'
}

/**
 * Set when ☰ → App → Install app finds no install dialog: the install banner
 * opens with this browser's steps. Cleared by the banner's "Not now".
 */
export const showSteps = ref(false)
