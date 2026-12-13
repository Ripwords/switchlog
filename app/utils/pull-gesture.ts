export const pullThreshold = 72
const slop = 8

type PullActions = {
  available: () => boolean
  progress: (pixels: number) => void
  release: () => void
}

export function bindPullGesture(surface: HTMLElement, actions: PullActions) {
  const doc = surface.ownerDocument
  const viewport = doc.defaultView!
  const controller = new AbortController()
  const { signal } = controller
  let origin: { id: number; x: number; y: number } | undefined
  let distance = 0

  function cancel() {
    origin = undefined
    if (distance) actions.progress(0)
    distance = 0
  }

  function eligible() {
    // Safari reports fractional offsets and negative values during top-edge bounce.
    return viewport.scrollY <= 1 && (viewport.visualViewport?.scale ?? 1) <= 1.01 && actions.available()
  }

  function start(event: TouchEvent) {
    cancel()
    const finger = event.touches[0]
    if (!finger || event.touches.length !== 1 || !eligible()) return
    const target = event.target as Element
    if (target.closest('input, select, textarea, [contenteditable], [role="dialog"], [inert]')) return
    origin = { id: finger.identifier, x: finger.clientX, y: finger.clientY }
  }

  function update(finger: Touch) {
    if (!origin || finger.identifier !== origin.id || !eligible()) return cancel()
    const dy = finger.clientY - origin.y
    const dx = Math.abs(finger.clientX - origin.x)
    // Ignore initial jitter. Once pulling, allow a diagonal drift or a reversal.
    if (!distance && Math.max(dx, Math.abs(dy)) < slop) return
    if (dy <= 0 || (!distance && dx >= dy)) return cancel()
    distance = dy
    actions.progress(distance)
  }

  function move(event: TouchEvent) {
    if (!origin) return
    const finger = event.touches[0]
    if (!finger || event.touches.length !== 1) return cancel()
    update(finger)
    // WebKit can send non-cancelable moves even while the page stays at the top.
    if (distance && event.cancelable) event.preventDefault()
  }

  function end(event: TouchEvent) {
    if (!origin) return
    if (event.touches.length) return cancel()
    // A quick pull can pass the threshold between the final move and lift-off.
    const finger = event.changedTouches[0]
    if (finger) update(finger)
    const ready = distance >= pullThreshold && eligible()
    cancel()
    if (ready) actions.release()
  }

  // WebKit needs the non-passive listener in place before the touch starts.
  // Scope it to the dashboard so portaled dialogs keep their native scrolling.
  surface.addEventListener('touchstart', start, { passive: true, signal })
  surface.addEventListener('touchmove', move, { passive: false, signal })
  surface.addEventListener('touchend', end, { signal })
  surface.addEventListener('touchcancel', cancel, { signal })
  viewport.addEventListener('blur', cancel, { signal })
  viewport.addEventListener('pagehide', cancel, { signal })
  doc.addEventListener('visibilitychange', cancel, { signal })
  return () => controller.abort()
}
