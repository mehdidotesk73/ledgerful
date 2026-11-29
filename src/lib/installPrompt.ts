// Chromium's install offer (beforeinstallprompt) fires once, early in the page
// load, and is gone if nobody is listening. The install banner only mounts once
// the store has loaded, which can be later, so the offer is caught here, at
// import time (main.ts imports this before mounting), and kept for whoever
// shows an Install button: the banner and the side menu.
import { computed, shallowRef } from 'vue'

type BIPEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

const offer = shallowRef<BIPEvent | null>(null)
/** True once the browser has offered to install the app (Chromium only; never on iOS). */
export const canInstall = computed(() => !!offer.value)

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // keep it for our own button instead of the mini-infobar
    offer.value = e as BIPEvent
  })
  window.addEventListener('appinstalled', () => (offer.value = null))
}

/** Show the browser's install dialog. The offer can be used once. */
export async function promptInstall(): Promise<void> {
  const ev = offer.value
  if (!ev) return
  offer.value = null
  await ev.prompt()
  await ev.userChoice.catch(() => null)
}
