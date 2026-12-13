<script setup lang="ts">
import { defaultRangeExtractor, useWindowVirtualizer, type Range } from '@tanstack/vue-virtual'
import type { Game } from '../../shared/library'
import { duration } from '../../shared/insights'

const props = defineProps<{
  games: Game[]
  mode: 'grid' | 'list'
  formatDate: (value: string | null) => string
}>()
const emit = defineEmits<{ select: [game: Game] }>()
const library = ref<HTMLElement>()
const columns = ref(1)
const height = ref(0)
const gap = ref(0)
const offset = ref(0)
const focused = ref<number>()

// Render a small, deterministic first set for SSR and hydration. Short libraries
// can stay in normal flow without a window scroll listener.
const initialCount = 24
const virtual = computed(() => height.value > 0 && props.games.length > initialCount)
const virtualizer = useWindowVirtualizer(
  computed(() => {
    const current = focused.value
    return {
      enabled: virtual.value,
      count: Math.ceil(props.games.length / columns.value),
      estimateSize: () => height.value,
      gap: gap.value,
      scrollMargin: offset.value,
      overscan: 3,
      rangeExtractor(range: Range) {
        const indices = defaultRangeExtractor(range)
        // Keep the active button mounted when scrolling with a keyboard or trackpad.
        if (current !== undefined && current < range.count && !indices.includes(current)) {
          if (current < range.startIndex) indices.unshift(current)
          else indices.push(current)
        }
        return indices
      }
    }
  })
)

const rows = computed(() => {
  if (!virtual.value) return [{ index: 0, top: undefined, games: props.games.slice(0, initialCount) }]
  return virtualizer.value.getVirtualItems().map(({ index, start }) => ({
    index,
    top: start - offset.value + 'px',
    games: props.games.slice(index * columns.value, (index + 1) * columns.value)
  }))
})

// CSS owns the breakpoints. Cards have square covers and single-line titles,
// so one measured card supplies the row height for the entire current view.
function measure() {
  const root = library.value
  const card = root?.querySelector('.game')
  if (!root || !card) return
  const style = getComputedStyle(root)
  columns.value = Number(style.getPropertyValue('--columns')) || 1
  gap.value = parseFloat(style.rowGap) || 0
  offset.value = root.getBoundingClientRect().top + window.scrollY
  const size = card.getBoundingClientRect().height
  if (height.value !== size) {
    height.value = size
    virtualizer.value.measure()
  }
}

let observer: ResizeObserver | undefined
onMounted(() => {
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(library.value!)
  // The charts and toolbar can change the distance from the top of the page.
  observer.observe(library.value!.parentElement!)
})
watch([() => props.mode, () => props.games], measure, { flush: 'post' })
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div
    ref="library"
    class="library"
    :class="mode === 'list' ? 'rows' : 'tiles'"
    :style="virtual ? { height: virtualizer.getTotalSize() + 'px' } : undefined"
    role="list"
    aria-labelledby="library-heading"
  >
    <div
      v-for="row in rows"
      :key="row.index"
      class="library-row"
      role="presentation"
      :data-virtual="virtual || undefined"
      :style="{ top: row.top }"
    >
      <div
        v-for="(game, index) in row.games"
        :key="game.id"
        role="listitem"
        :aria-setsize="games.length"
        :aria-posinset="row.index * columns + index + 1"
      >
        <button
          class="game"
          @focus="focused = row.index"
          @blur="focused = undefined"
          @click="emit('select', game)"
        >
          <Cover :game="game" />
          <b>{{ game.title }}</b>
          <span class="playtime"><UIcon name="i-lucide-clock-3" />{{ duration(game.minutes) }}</span>
          <span class="played">{{ formatDate(game.played) }}</span>
        </button>
      </div>
    </div>
  </div>
</template>
