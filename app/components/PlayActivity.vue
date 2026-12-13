<script setup lang="ts">
import type { Activity, Game } from '../../shared/library'
import { playDays } from '../../shared/calendar'
import { duration } from '../../shared/insights'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ games: Game[]; activity: Activity[]; first?: string | null }>()
const emit = defineEmits<{ day: [date: string] }>()
const earlier = shallowRef<Activity[]>([])
const loading = ref(false)
const failed = ref(false)
const exhausted = ref(false)
let request: AbortController | undefined
const days = computed(() => playDays([...props.activity, ...earlier.value], props.games))
const oldest = computed(() => days.value.at(-1)?.date)
const hasEarlier = computed(
  () => !exhausted.value && props.first && oldest.value && props.first < oldest.value
)
async function loadEarlier() {
  if (loading.value || !hasEarlier.value) return
  const controller = new AbortController()
  request = controller
  failed.value = false
  loading.value = true
  try {
    const page = await $fetch('/api/history', {
      query: { before: oldest.value },
      signal: controller.signal,
      retry: 0
    })
    if (controller.signal.aborted) return
    exhausted.value = !page.length
    earlier.value = [...earlier.value, ...page]
  } catch {
    if (!controller.signal.aborted) failed.value = true
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}
function reset() {
  request?.abort()
  earlier.value = []
  loading.value = failed.value = exhausted.value = false
}
watch([open, () => props.activity], reset)
onBeforeUnmount(() => request?.abort())
const total = computed(() => days.value.reduce((sum, day) => sum + day.minutes, 0))
const dateLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC'
})
// Keep the edition visible without repeating the full suffix in the game title.
const edition = /\s+[–—-]\s+(Nintendo Switch 2 Edition)$/i
</script>

<template>
  <USlideover
    v-model:open="open"
    title="Activity"
    :ui="{ content: 'activity-panel', body: 'p-0 sm:p-0', header: 'activity-header' }"
  >
    <template #description>
      <span v-if="days.length" class="activity-summary">
        <UIcon name="i-lucide-clock-3" />
        <strong>{{ duration(total) }}</strong>
        {{ days.length === 1 ? 'on your last play day' : 'over your last ' + days.length + ' play days' }}
      </span>
      <span v-else>Recent play days</span>
    </template>
    <template #body>
      <div v-if="!days.length" class="empty">
        <UIcon name="i-lucide-history" />
        <p>Nintendo hasn’t reported any daily activity yet.</p>
      </div>
      <div v-else class="activity-feed">
        <section v-for="day in days" :key="day.date" class="activity-day">
          <h3>
            <button
              :aria-label="
                'Open ' + dateLabel.format(new Date(day.date)) + ' in calendar, ' + duration(day.minutes)
              "
              @click="emit('day', day.date)"
            >
              <time :datetime="day.date">{{ dateLabel.format(new Date(day.date)) }}</time>
              <span>{{ duration(day.minutes) }}</span>
              <UIcon name="i-lucide-chevron-right" />
            </button>
          </h3>
          <ul>
            <li v-for="entry in day.entries" :key="entry.key">
              <Cover :game="entry" />
              <div>
                <b>{{ entry.title.replace(edition, '') }}</b>
                <small v-if="entry.platform || edition.test(entry.title)">
                  {{ entry.title.match(edition)?.[1] || entry.platform }}
                </small>
              </div>
              <span>{{ duration(entry.minutes) }}</span>
            </li>
          </ul>
        </section>
        <div v-if="hasEarlier" class="page-controls">
          <button class="control" :disabled="loading" @click="loadEarlier">
            {{ loading ? 'Loading…' : failed ? 'Retry loading earlier days' : 'Load earlier days' }}
          </button>
        </div>
      </div>
    </template>
  </USlideover>
</template>

<style scoped>
:global(.activity-panel [data-slot='body']) {
  background: var(--subtle);
}
:global(.activity-header) {
  position: relative;
  isolation: isolate;
}
:global(.activity-header::before) {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: url('/controls.svg') right center / 235px auto;
  opacity: var(--pattern-opacity);
  mask-image: linear-gradient(90deg, transparent 35%, black 87%, transparent);
}
.activity-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 5px;
  font-size: 13px;
}
.activity-summary strong {
  color: var(--ink);
  font-weight: 600;
}
.activity-feed {
  padding: 4px clamp(14px, 4vw, 22px) 24px;
  font-variant-numeric: tabular-nums;
}
.activity-day + .activity-day {
  margin-top: 6px;
}
h3 button {
  display: flex;
  width: 100%;
  align-items: center;
  text-align: left;
  gap: 6px;
  padding: 12px 2px 8px;
  min-height: 46px;
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.02em;
  border-radius: 6px;
}
h3 time {
  margin-right: auto;
}
h3 .iconify {
  color: var(--dim);
  font-size: 16px;
}
h3 button:hover {
  color: var(--ui-primary);
}
ul {
  border: 1px solid var(--stroke);
  border-radius: 15px;
  background: var(--paper);
  padding: 0 13px;
}
li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
  padding: 12px 0;
}
li + li {
  border-top: 1px solid var(--stroke);
}
.cover {
  width: clamp(38px, 11vw, 46px);
}
li b {
  display: block;
  font-size: 14px;
  font-weight: 580;
  line-height: 1.35;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
li small {
  display: block;
  margin-top: 3px;
  font-size: 12px;
  color: var(--dim);
}
li > span:last-child {
  color: var(--secondary-ink);
  font-size: 13px;
  font-weight: 560;
  white-space: nowrap;
}
.empty {
  text-align: center;
  padding-inline: 26px;
  color: var(--dim);
}
@media (max-width: 365px) {
  li {
    gap: 8px;
  }
  ul {
    padding: 0 10px;
  }
}
</style>
