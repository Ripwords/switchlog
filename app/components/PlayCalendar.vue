<script setup lang="ts">
import { calendarDate, calendarMonth, monthOffset, type CalendarPage } from '../../shared/calendar'
import type { createCalendarPages } from '../utils/calendar-pages'
import { duration } from '../../shared/insights'
import type { Game, ExtendedStatus } from '../../shared/library'

const props = defineProps<{
  pages: ReturnType<typeof createCalendarPages>
  games: Game[]
  initialDay?: string
  demo?: boolean
  extended?: ExtendedStatus
}>()
const emit = defineEmits<{ changed: [] }>()
const today = calendarDate()
const newest = [today, props.initialDay || ''].sort().at(-1)!.slice(0, 7)
const month = ref((props.initialDay || today).slice(0, 7))
const earliest = ref(month.value)
const months = computed(() => {
  const list = []
  for (let cursor = newest; cursor >= earliest.value; cursor = monthOffset(cursor, -1)) list.push(cursor)
  return list
})
const monthLabel = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dayLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC'
})
const page = shallowRef<CalendarPage>()
const loading = ref(true)
const failed = ref(false)
const retry = ref(0)
const selected = ref('')
const calendar = computed(() => calendarMonth(month.value, page.value?.activity || [], props.games))
const day = computed(() => calendar.value.days.find((item) => item.date === selected.value))

// On an Extended History change, wait for the refreshed library before opening
// the requested month. Otherwise the old snapshot can overwrite the new report.
let pendingMonth: string | undefined
function onHistoryChanged(date: string | null) {
  pendingMonth = (date || props.initialDay || today).slice(0, 7)
  emit('changed')
}
watch(
  () => props.pages,
  () => {
    if (pendingMonth) month.value = pendingMonth
    pendingMonth = undefined
  }
)

watch(
  [month, retry, () => props.pages],
  async ([value, , pages], _, onCleanup) => {
    const cached = pages.get(value)
    failed.value = false
    loading.value = !cached
    const previous = selected.value
    page.value = cached
    selected.value = ''
    if (!cached) {
      const controller = new AbortController()
      onCleanup(() => controller.abort())
      try {
        const result = await $fetch('/api/calendar', {
          query: { month: value },
          retry: 0,
          signal: controller.signal
        })
        if (controller.signal.aborted) return
        pages.set(value, result)
        page.value = result
      } catch {
        if (!controller.signal.aborted) failed.value = true
        return
      } finally {
        if (!controller.signal.aborted) loading.value = false
      }
    }
    earliest.value = page.value?.first?.slice(0, 7) ?? value
    const desired = previous.startsWith(value) ? previous : props.initialDay
    selected.value =
      calendar.value.days.find((item) => item.date === desired && item.minutes)?.date ||
      calendar.value.latest ||
      ''
  },
  { immediate: true }
)

function intensity(minutes: number) {
  return minutes >= 180 ? 4 : minutes >= 90 ? 3 : minutes >= 30 ? 2 : minutes > 0 ? 1 : 0
}
</script>

<template>
  <div class="play-calendar" :aria-busy="loading">
    <section>
      <div class="calendar-nav">
        <label>
          {{ monthLabel.format(new Date(month + '-01')) }}
          <UIcon name="i-lucide-chevron-down" />
          <select v-model="month" aria-label="Choose month">
            <option v-for="value in months" :key="value" :value="value">
              {{ monthLabel.format(new Date(value + '-01')) }}
            </option>
          </select>
        </label>
        <button
          aria-label="Previous month"
          :disabled="month <= earliest"
          @click="month = monthOffset(month, -1)"
        >
          <UIcon name="i-lucide-chevron-left" />
        </button>
        <button aria-label="Next month" :disabled="month >= newest" @click="month = monthOffset(month, 1)">
          <UIcon name="i-lucide-chevron-right" />
        </button>
      </div>
      <div v-if="failed" class="calendar-error" role="alert">
        <p>Couldn’t load this month’s records.</p>
        <button class="control" @click="retry++">Retry</button>
      </div>
      <template v-else>
        <div class="month-total" role="status">
          <span v-if="loading">Loading play history…</span>
          <span v-else-if="!calendar.active">No activity recorded this month</span>
          <template v-else>
            <b>{{ duration(calendar.total) }}</b>
            <span>{{ calendar.active }} {{ calendar.active === 1 ? 'day' : 'days' }} played</span>
            <span>{{ calendar.games }} {{ calendar.games === 1 ? 'game' : 'games' }}</span>
          </template>
        </div>
        <div class="dates">
          <span v-for="weekday in ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']" :key="weekday">{{
            weekday
          }}</span>
          <button
            v-for="cell in calendar.days"
            :key="cell.date"
            :style="cell.number === 1 ? { gridColumnStart: calendar.offset + 1 } : undefined"
            :data-level="intensity(cell.minutes)"
            :aria-label="
              dayLabel.format(new Date(cell.date)) +
              ', ' +
              (cell.minutes ? duration(cell.minutes) : 'No record')
            "
            :aria-pressed="selected === cell.date"
            :disabled="!cell.minutes"
            @click="selected = cell.date"
          >
            <span>{{ cell.number }}</span>
            <b v-if="cell.minutes">{{ duration(cell.minutes) }}</b>
          </button>
        </div>
        <div class="key">
          <span>Less</span>
          <i
            v-for="(range, i) in ['Under 30m', '30–89m', '90–179m', '3h or more']"
            :key="range"
            :data-level="i + 1"
            :title="range"
          />
          <span>More</span>
        </div>
      </template>
    </section>
    <section class="day-details" aria-live="polite">
      <template v-if="day">
        <h3>{{ dayLabel.format(new Date(day.date)) }}</h3>
        <div class="day-duration">{{ duration(day.minutes) }}</div>
        <small v-if="day.extended">Extended History</small>
        <small v-else-if="day.imported">Imported from Parental Controls</small>
        <div v-for="entry in day.entries" :key="entry.key" class="day-game">
          <Cover :game="entry" />
          <div>
            <b>{{ entry.title }}</b>
            <small v-if="entry.platform">{{ entry.platform }}</small>
            <div class="track"><i :style="{ width: (entry.minutes / day.minutes) * 100 + '%' }" /></div>
          </div>
          <strong>{{ duration(entry.minutes) }}</strong>
        </div>
      </template>
      <p v-else-if="!loading && !failed">Choose a highlighted date to see what you played.</p>
      <p class="record-note">
        Only days reported by Nintendo and saved by Switchlog appear here. A blank day may have missing data.
      </p>
      <ExtendedHistory v-if="!demo" :connection="extended" :earliest="earliest" @changed="onHistoryChanged" />
    </section>
  </div>
</template>

<style scoped>
.play-calendar {
  --calendar-outline: #52677c;
  display: grid;
  grid-template-columns: minmax(0, 1.56fr) minmax(0, 1fr);
  gap: 26px;
  font-variant-numeric: tabular-nums;
}
.play-calendar > section,
.calendar-nav label,
.calendar-nav select {
  min-width: 0;
}
.calendar-nav,
.calendar-nav label,
.month-total,
.key,
.day-game {
  display: flex;
  align-items: center;
}
.calendar-nav {
  gap: 6px;
}
.calendar-nav label,
h3 {
  font-size: 19px;
  font-weight: 650;
  letter-spacing: -0.03em;
}
.calendar-nav label {
  position: relative;
  overflow: clip;
  gap: 8px;
  margin-right: auto;
}
.calendar-nav label:focus-within {
  outline: 2px solid var(--ui-primary);
  outline-offset: 3px;
}
.calendar-nav label .iconify {
  font-size: 15px;
}
.calendar-nav select {
  position: absolute;
  inset: 0;
  width: 100%;
  max-width: 100%;
  opacity: 0;
}
.calendar-nav button {
  display: grid;
  place-items: center;
  width: 35px;
  height: 35px;
  border: 1px solid var(--stroke);
  border-radius: 10px;
}
.calendar-nav button:disabled {
  opacity: 0.35;
  cursor: default;
}
.calendar-nav button:hover:enabled {
  background: var(--tint);
}
.month-total {
  flex-wrap: wrap;
  gap: 6px 13px;
  color: var(--dim);
  font-size: 13px;
  margin: 8px 0 20px;
  min-height: 24px;
}
.month-total b {
  font-size: 16px;
  color: var(--ink);
  font-weight: 620;
}
.month-total b ~ span {
  border-left: 1px solid var(--stroke);
  padding-left: 13px;
}
.dates {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
}
.dates > span,
.key {
  font-size: 12px;
  color: var(--dim);
  text-align: center;
  padding-bottom: 3px;
}
.dates button {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 4px;
  min-height: 61px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 560;
  line-height: 1.2;
}
.dates b {
  font-size: clamp(10px, 1.37vw, 12px);
  font-weight: 600;
  letter-spacing: -0.025em;
}
.dates button:disabled {
  background: var(--subtle);
  color: var(--dim);
  cursor: default;
}
.dates button[aria-pressed='true'] {
  box-shadow:
    0 0 0 1px var(--paper),
    0 0 0 2.5px var(--calendar-outline);
}
.dates button:enabled:hover:not([aria-pressed='true']) {
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--calendar-outline) 55%, transparent);
}
.dates button:focus-visible {
  outline: 2px solid var(--calendar-outline);
  outline-offset: 2px;
}
[data-level='1'] {
  background: #e8edf2;
  color: #394b5e;
}
[data-level='2'] {
  background: #d4dfe9;
  color: #314458;
}
[data-level='3'] {
  background: #b9cadb;
  color: #25394d;
}
[data-level='4'] {
  background: #99b0c6;
  color: #192e43;
}
:global(html.dark .play-calendar) {
  --calendar-outline: #c4d8f3;
}
:global(html.dark .play-calendar [data-level='1']) {
  background: #242f42;
  color: #c8d6e9;
}
:global(html.dark .play-calendar [data-level='2']) {
  background: #31445d;
  color: #e1ecfa;
}
:global(html.dark .play-calendar [data-level='3']) {
  background: #405976;
  color: #edf4ff;
}
:global(html.dark .play-calendar [data-level='4']) {
  background: #536e90;
  color: #fff;
}
.key {
  justify-content: flex-end;
  gap: 4px;
  margin-top: 15px;
}
.key span {
  margin: 0 3px;
}
.key i {
  display: block;
  width: 13px;
  height: 13px;
  border-radius: 4px;
}
.day-details {
  border-left: 1px solid var(--stroke);
  padding-left: 24px;
}
.day-duration {
  font-weight: 670;
  font-size: 32px;
  letter-spacing: -0.04em;
  margin: 3px 0 14px;
}
.day-game {
  gap: 11px;
  padding: 14px 0;
  border-bottom: 1px solid var(--stroke);
}
.day-game > div {
  flex: 1;
  min-width: 0;
}
.day-game b {
  display: block;
  font-size: 14px;
  line-height: 1.3;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.day-game small {
  font-size: 12px;
  color: var(--dim);
}
.day-game strong {
  font-weight: 600;
  font-size: 13px;
  white-space: nowrap;
}
.track {
  height: 4px;
  margin-top: 7px;
  border-radius: 4px;
  background: var(--tint);
}
.track i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: #7992ab;
}
.record-note,
.calendar-error,
.day-details p {
  color: var(--dim);
  font-size: 13px;
  margin-top: 20px;
}
.calendar-error button {
  margin-top: 12px;
}
@media (max-width: 780px) {
  .play-calendar {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  .day-details {
    border-left: 0;
    border-top: 1px solid var(--stroke);
    padding: 16px 0 0;
  }
  .day-duration {
    margin: 0;
    font-size: 24px;
  }
}
@media (max-width: 540px) {
  .calendar-nav button {
    width: 42px;
    height: 42px;
  }
  .calendar-nav label {
    font-size: 17px;
    min-height: 44px;
  }
  .dates {
    gap: 4px;
  }
  .dates button {
    min-height: 51px;
    border-radius: 7px;
    font-size: 13px;
  }
  .dates b {
    font-size: clamp(10px, 2.65vw, 12px);
    letter-spacing: -0.045em;
  }
  .month-total {
    margin-bottom: 12px;
    gap: 7px;
    font-size: 12px;
  }
  .month-total b ~ span {
    padding-left: 7px;
  }
  .key {
    margin-top: 10px;
  }
}
@media (max-width: 365px) {
  .calendar-nav label {
    font-size: 16px;
    gap: 4px;
  }
  .dates {
    gap: 3px;
  }
  .day-game {
    gap: 8px;
  }
  .day-game .cover {
    width: 38px;
  }
}
</style>
