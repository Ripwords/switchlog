export function useCooldown(initial = 0) {
  const remaining = ref(initial)
  let countdown: ReturnType<typeof setInterval> | undefined
  function startCooldown(seconds: number) {
    clearInterval(countdown)
    remaining.value = seconds
    if (!seconds) return
    // Recompute from the deadline so background tabs can catch up.
    const deadline = Date.now() + seconds * 1000
    countdown = setInterval(() => {
      remaining.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      if (!remaining.value) clearInterval(countdown)
    }, 1000)
  }
  onMounted(() => startCooldown(initial))
  onUnmounted(() => clearInterval(countdown))
  return { remaining, startCooldown }
}
