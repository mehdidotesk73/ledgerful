// Follow one pointer (a finger, the mouse) from pointerdown until it lifts, at the
// window rather than on the element it started on. Drag-to-reorder moves rows in
// the page while the finger is down; Safari can then stop sending that finger's
// events to the grip it pressed (its pointer capture is lost when the row moves),
// which left the row frozen mid-drag. Window listeners hear the finger wherever
// the row has gone. Returns a stop function (call it if the view goes away mid-drag).
export function followPointer(
  down: PointerEvent,
  onMove: (e: PointerEvent) => void,
  onEnd: (e: PointerEvent | null) => void,
): () => void {
  const id = down.pointerId
  let done = false
  const move = (e: PointerEvent) => {
    if (e.pointerId === id) onMove(e)
  }
  const end = (e: PointerEvent) => {
    if (e.pointerId === id) finish(e)
  }
  const lost = () => finish(null)
  function stop() {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    window.removeEventListener('blur', lost)
    document.removeEventListener('visibilitychange', lost)
  }
  function finish(e: PointerEvent | null) {
    if (done) return
    done = true
    stop()
    onEnd(e)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
  window.addEventListener('blur', lost) // the app was left mid-drag: drop the row where it is
  document.addEventListener('visibilitychange', lost)
  return () => {
    done = true
    stop()
  }
}
