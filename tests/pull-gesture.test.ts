import assert from 'node:assert/strict'
import test from 'node:test'
import { bindPullGesture, pullThreshold } from '../app/utils/pull-gesture.ts'

function dashboard() {
  const viewport = Object.assign(new EventTarget(), { scrollY: 0, visualViewport: { scale: 1 } })
  const doc = Object.assign(new EventTarget(), { defaultView: viewport })
  const surface = Object.assign(new EventTarget(), { ownerDocument: doc, closest: () => null })
  const state = { available: true, distance: 0, syncs: 0 }
  const unbind = bindPullGesture(surface as unknown as HTMLElement, {
    available: () => state.available,
    progress: (d) => {
      state.distance = d
    },
    release: () => {
      state.syncs++
    }
  })
  function touch(type: string, y = 0, x = 0, cancelable = true, id = 1) {
    const finger = { identifier: id, clientX: x, clientY: y }
    const event = Object.assign(new Event('touch' + type, { cancelable }), {
      touches: type === 'end' || type === 'cancel' ? [] : [finger],
      changedTouches: [finger]
    })
    surface.dispatchEvent(event)
    return event.defaultPrevented
  }
  return { touch, state, viewport, doc, unbind }
}

test('a pull survives iOS top-edge bounce, initial jitter and non-cancelable moves', () => {
  const { touch, state, viewport } = dashboard()
  viewport.scrollY = 0.5
  touch('start')
  assert.equal(touch('move', -1, 3), false)
  viewport.scrollY = -12
  assert.equal(touch('move', 28, 4, false), false)
  assert.equal(state.distance, 28)
  assert.equal(touch('move', 80), true)
  touch('end', 80)
  assert.equal(state.syncs, 1)
  assert.equal(state.distance, 0)
})

test('fast releases use the actual lift position and each gesture syncs at most once', () => {
  const { touch, state, unbind } = dashboard()
  touch('start')
  touch('move', 36)
  touch('end', pullThreshold)
  touch('end', 100)
  assert.equal(state.syncs, 1)
  touch('start')
  touch('move', 100)
  touch('end', 30)
  assert.equal(state.syncs, 1)
  touch('start')
  touch('move', 100)
  touch('end', 100)
  assert.equal(state.syncs, 2)
  unbind()
  touch('start')
  touch('move', 100)
  touch('end', 100)
  assert.equal(state.syncs, 2)
})

test('scrolling, horizontal motion, pinch zoom, and interrupted gestures never trigger sync', () => {
  const { touch, state, viewport, doc } = dashboard()
  viewport.scrollY = 40
  touch('start')
  viewport.scrollY = 0
  touch('move', 110)
  touch('end', 110)
  for (const stop of [
    () => touch('move', 4, 40),
    () => touch('move', -35),
    () => touch('move', 90, 0, true, 2),
    () => touch('cancel'),
    () => viewport.dispatchEvent(new Event('pagehide')),
    () => doc.dispatchEvent(new Event('visibilitychange'))
  ]) {
    touch('start')
    stop()
    assert.equal(touch('move', 100), false)
    touch('end', 100)
  }
  for (const change of [
    () => {
      viewport.scrollY = 12
    },
    () => {
      viewport.visualViewport.scale = 1.5
    },
    () => {
      state.available = false
    }
  ]) {
    touch('start')
    touch('move', 90)
    change()
    touch('end', 90)
    viewport.scrollY = 0
    viewport.visualViewport.scale = 1
  }
  assert.equal(state.syncs, 0)
  assert.equal(state.distance, 0)
})
