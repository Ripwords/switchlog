<script setup lang="ts">
const props = defineProps<{ busy: boolean; remaining: number; sync: () => Promise<void> }>()
const threshold = 84
const distance = ref(0)
const pending = ref(false)
const ready = computed(() => distance.value >= threshold)
const label = computed(() => {
  if (pending.value) return 'Syncing with Nintendo…'
  if (!distance.value) return ''
  if (props.remaining) return 'Sync again in ' + props.remaining + 's'
  return ready.value ? 'Release to sync' : 'Pull to sync'
})
const offset = computed(() => {
  if (pending.value) return 0
  // Slow the indicator down as the finger travels past the release point.
  const delta = distance.value - threshold
  return delta < 0 ? delta * 0.7 : 20 * (1 - Math.exp(-delta / 90))
})

let gesture: AbortController | undefined
function cancel() {
  gesture?.abort()
  gesture = undefined
  distance.value = 0
}
async function release(event: TouchEvent) {
  const shouldSync = ready.value && !event.touches.length && !props.busy && !props.remaining
  cancel()
  if (!shouldSync || window.scrollY > 0) return
  pending.value = true
  try {
    await props.sync()
  } finally {
    pending.value = false
  }
}
function start(event: TouchEvent) {
  cancel()
  const origin = event.touches[0]
  const target = event.target
  if (
    !origin ||
    event.touches.length !== 1 ||
    props.busy ||
    pending.value ||
    window.scrollY > 0 ||
    (window.visualViewport?.scale ?? 1) > 1 ||
    !(target instanceof Element) ||
    !target.closest('.mast, main.wrap') ||
    target.closest('input, select, textarea, [contenteditable], [role="dialog"]')
  )
    return

  // Only block native scrolling for an active downward pull. Leave normal
  // scrolling, zoom, horizontal gestures and teleported panels alone.
  gesture = new AbortController()
  const { signal } = gesture
  const move = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (!touch || event.touches.length !== 1 || !event.cancelable || window.scrollY > 0 || props.busy)
      return cancel()
    const dy = touch.clientY - origin.clientY
    const dx = Math.abs(touch.clientX - origin.clientX)
    if (dy <= 0 || dx >= dy) return cancel()
    event.preventDefault()
    distance.value = dy
  }
  document.addEventListener('touchmove', move, { passive: false, signal })
  document.addEventListener('touchend', release, { signal })
  document.addEventListener('touchcancel', cancel, { signal })
  window.addEventListener('blur', cancel, { signal })
}
onMounted(() => document.addEventListener('touchstart', start, { passive: true }))
onBeforeUnmount(() => {
  cancel()
  document.removeEventListener('touchstart', start)
})
</script>

<template>
  <div
    class="pull-sync"
    role="status"
    :class="{ dragging: distance, active: pending || (ready && !remaining) }"
    :style="{
      transform: 'translate(-50%, ' + offset + 'px)',
      opacity: pending ? 1 : Math.min(distance / 42, 1)
    }"
  >
    <UIcon v-if="pending" name="i-lucide-refresh-cw" class="motion-safe:animate-spin" />
    <UIcon v-else-if="remaining" name="i-lucide-clock-3" />
    <UIcon v-else name="i-lucide-arrow-down" class="arrow" />
    {{ label }}
  </div>
</template>

<style scoped>
@media (any-pointer: coarse) {
  :global(html:has(.pull-sync)) {
    overscroll-behavior-y: none;
  }
}
.pull-sync {
  position: fixed;
  top: calc(env(safe-area-inset-top) + 54px);
  left: 50%;
  z-index: 20;
  pointer-events: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 15px;
  border: 1px solid var(--stroke);
  border-radius: 999px;
  color: var(--secondary-ink);
  background: var(--paper);
  box-shadow: 0 4px 14px #1013231a;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.pull-sync .iconify {
  font-size: 16px;
}
.active .iconify {
  color: var(--accent-text);
}
.active .arrow {
  transform: rotate(180deg);
}
@media (prefers-reduced-motion: no-preference) {
  .pull-sync:not(.dragging) {
    transition:
      transform 180ms cubic-bezier(0.23, 1, 0.32, 1),
      opacity 140ms ease-out;
  }
  .arrow {
    transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
  }
}
</style>
