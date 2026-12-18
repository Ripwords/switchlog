<script setup lang="ts">
import { calendarDate, currentStreak } from '../../shared/calendar'
import type { Activity, ExtendedStatus, PlayStreak } from '../../shared/library'

const props = defineProps<{ streaks: NonNullable<ExtendedStatus['streaks']>; activity: Activity[] }>()
const emit = defineEmits<{ day: [date: string] }>()
const today = useState('streak-day', () => calendarDate())
let timer: ReturnType<typeof setTimeout>
function updateDay() {
  clearTimeout(timer)
  today.value = calendarDate()
  const midnight = Date.parse(today.value + 'T00:00:00+08:00') + 86_400_000
  timer = setTimeout(updateDay, midnight - Date.now())
}
onMounted(() => {
  updateDay()
  document.addEventListener('visibilitychange', updateDay)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', updateDay)
})

const stats = computed(() => [
  { label: 'Current streak', icon: 'i-lucide-flame', run: currentStreak(props.streaks.latest, today.value) },
  { label: 'Longest streak', icon: 'i-lucide-trophy', run: props.streaks.longest }
])
const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const fullDates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })
function period(run: PlayStreak) {
  const format = run.first.slice(0, 4) === today.value.slice(0, 4) ? dates : fullDates
  return format.formatRange(new Date(run.first), new Date(run.last))
}
const week = computed(() => {
  // The latest 30 play days always cover this week, including any gaps.
  const played = new Set(props.activity.filter((item) => item.minutes > 0).map((item) => item.date))
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(Date.parse(today.value) - (6 - i) * 86_400_000)
    const date = day.toISOString().slice(0, 10)
    return { date, played: played.has(date), label: i === 6 ? 'Today' : weekday.format(day) }
  })
})
</script>

<template>
  <section class="streaks" aria-label="Gaming streaks">
    <div v-for="{ label, icon, run } in stats" :key="label" class="stat">
      <h2><UIcon :name="icon" />{{ label }}</h2>
      <strong>{{ run?.days ?? 0 }} {{ run?.days === 1 ? 'day' : 'days' }}</strong>
      <button
        v-if="run"
        :aria-label="'Open ' + label + ' in calendar, ' + period(run)"
        @click="emit('day', run.last)"
      >
        {{ period(run) }} <UIcon name="i-lucide-chevron-right" />
      </button>
      <span v-else>Last played {{ fullDates.format(new Date(streaks.latest.last)) }}</span>
    </div>
    <div class="week" role="group" aria-label="Last seven days of play">
      <button
        v-for="day in week"
        :key="day.date"
        :disabled="!day.played"
        :aria-current="day.date === today ? 'date' : undefined"
        :aria-label="
          fullDates.format(new Date(day.date)) + (day.played ? ', played, open calendar' : ', no record')
        "
        @click="emit('day', day.date)"
      >
        {{ day.label }}
        <span class="marker"><UIcon v-if="day.played" name="i-lucide-check" /></span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.streaks {
  display: grid;
  grid-template-columns: 1fr 1fr 1.35fr;
  align-items: center;
  margin-top: 22px;
  padding: 18px 26px;
  border-radius: 19px;
  border: 1px solid var(--stroke);
  background: var(--paper);
  color: var(--dim);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.stat + .stat {
  padding-left: 9%;
  border-left: 1px solid var(--stroke);
}
h2,
.stat button {
  display: flex;
  align-items: center;
}
h2 {
  gap: 6px;
  font-size: 14px;
  letter-spacing: -0.015em;
  font-weight: 600;
}
h2 .iconify {
  color: var(--ui-primary);
  font-size: 17px;
}
strong {
  display: block;
  color: var(--ink);
  font-size: 24px;
  letter-spacing: -0.04em;
  font-weight: 660;
}
.stat button {
  gap: 3px;
  color: var(--link);
  text-align: left;
  padding-block: 8px;
  margin-block: -8px;
}
.stat button:hover {
  text-decoration: underline;
}
.week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
}
.week button {
  display: grid;
  justify-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 520;
}
.week button:disabled {
  cursor: default;
}
.marker {
  display: grid;
  place-items: center;
  width: 32px;
  aspect-ratio: 1;
  border-radius: 50%;
  background: var(--tint);
}
.week button:enabled .marker {
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: 18px;
}
.week [aria-current],
.week button:enabled:hover {
  color: var(--accent-text);
}
.week [aria-current] .marker,
.week button:enabled:hover .marker {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}
@media (max-width: 1050px) {
  .streaks {
    margin-top: 16px;
    padding: 16px 18px;
    grid-template-columns: 1fr 1fr 1.6fr;
  }
}
@media (max-width: 760px) {
  .streaks {
    grid-template-columns: 1fr 1fr;
    align-items: start;
    gap: 18px 8px;
    padding: 16px;
    font-size: 12px;
  }
  .week {
    grid-column: 1 / -1;
  }
  .marker {
    width: 26px;
  }
  .week button {
    font-size: 11px;
  }
  h2 {
    font-size: 13px;
  }
  strong {
    font-size: 21px;
  }
}
@media (max-width: 365px) {
  .streaks {
    padding-inline: 12px;
  }
  h2 {
    gap: 4px;
    font-size: 12px;
  }
}
</style>
