<script setup lang="ts">
import { breakdowns, duration, timeline, type Breakdown } from '../../shared/insights'
import type { Activity, Game } from '../../shared/library'

const emit = defineEmits<{ day: [date: string] }>()
const props = defineProps<{ games: Game[]; activity: Activity[] }>()
const filter = defineModel<Breakdown | null>({ required: true })
const range = ref<7 | 30 | 'years'>(30)
const years = computed(() => range.value === 'years' || !props.activity.length)
const points = computed(() => timeline(props.games, props.activity, years.value ? 'years' : range.value))
const sum = computed(() => points.value.reduce((total, p) => total + p.value, 0))
const scale = computed(() => {
  const max = Math.max(...points.value.map((p) => p.value), 1)
  const step = years.value ? 2 : max > 120 ? 120 : 30
  return Math.ceil(max / step) * step
})
const selected = ref<number | null>(null)
function setRange(period: 7 | 30 | 'years') {
  range.value = period
  selected.value = null
}
const point = computed(() => (selected.value === null ? undefined : points.value[selected.value]))
function format(value: number) {
  return years.value ? value + (value === 1 ? ' game' : ' games') : duration(value)
}
function showLabel(i: number) {
  const length = points.value.length
  if (length <= 7) return true
  return [0, 0.25, 0.5, 0.75, 1].some((fraction) => i === Math.round(fraction * (length - 1)))
}
const grouping = ref<keyof typeof breakdowns>('hours')
const hovered = shallowRef<Breakdown | null>(null)
const focus = computed(() => hovered.value || filter.value)
const parts = computed(() => {
  let offset = 0
  const colors = ['#fa4857', '#8874e7', '#f5ac46', '#30b5a3']
  return breakdowns[grouping.value].map((group, i) => {
    const count = props.games.filter(group.matches).length
    const size = (count * 100) / props.games.length
    const part = { group, count, size, offset, color: colors[i] }
    offset += size
    return part
  })
})
const highlighted = computed(() => parts.value.find((p) => p.group === focus.value))
function choose(group: Breakdown) {
  filter.value = filter.value === group ? null : group
}
function changeGrouping(key: keyof typeof breakdowns) {
  if (grouping.value === key) return
  grouping.value = key
  hovered.value = null
  filter.value = null
}
</script>

<template>
  <div class="summary insights">
    <section class="chart">
      <div class="chart-head">
        <h2>{{ years ? 'Games started' : 'Daily playtime' }}</h2>
        <div v-if="activity.length" class="segments" role="group" aria-label="Time range">
          <button
            v-for="period in [7, 30, 'years'] as const"
            :key="period"
            :aria-pressed="range === period"
            @click="setRange(period)"
          >
            {{ period === 'years' ? 'Years' : period + 'D' }}
          </button>
        </div>
      </div>
      <template v-if="points.length">
        <div class="reading" aria-live="polite">
          <template v-if="point">
            <strong>{{ point.label }}</strong>
            <span>{{ point.value ? format(point.value) : 'No play reported' }}</span>
            <span v-if="point.title" class="point-title">{{ point.title }}</span>
          </template>
          <template v-else>
            <strong>{{ format(sum) }}</strong>
            <span>{{
              years ? 'by year first played' : points[0]?.label + ' – ' + points.at(-1)?.label
            }}</span>
          </template>
        </div>
        <div class="plot" :class="{ dense: points.length > 7 }">
          <div
            v-for="fraction in [1, 0.5, 0]"
            :key="fraction"
            class="grid-line"
            :style="{ bottom: fraction * 100 + '%' }"
          >
            <span>{{ years ? fraction * scale : duration(fraction * scale) }}</span>
          </div>
          <button
            v-for="(p, i) in points"
            :key="p.label"
            class="column"
            :aria-label="p.label + ', ' + (p.value ? format(p.value) : 'No play reported') + ' ' + p.title"
            :class="{ active: selected === i }"
            @pointerenter="selected = i"
            @pointerleave="selected = null"
            @focus="selected = i"
            @blur="selected = null"
            @click="p.date ? emit('day', p.date) : (selected = i)"
            :disabled="!p.value"
            @keydown.esc="selected = null"
          >
            <i v-if="p.value" :style="{ height: (p.value / scale) * 100 + '%' }" />
            <span v-if="showLabel(i)">{{ p.label }}</span>
          </button>
        </div>
      </template>
      <p v-else class="no-data">Nintendo hasn’t reported any play dates yet.</p>
    </section>
    <section class="chart">
      <div class="chart-head">
        <h2>Game mix</h2>
        <div class="segments" role="group" aria-label="Group games by">
          <button :aria-pressed="grouping === 'hours'" @click="changeGrouping('hours')">Hours</button>
          <button :aria-pressed="grouping === 'system'" @click="changeGrouping('system')">System</button>
        </div>
      </div>
      <div class="breakdown">
        <div class="donut" aria-hidden="true">
          <svg viewBox="0 0 120 120">
            <circle
              v-for="p in parts"
              :key="p.group.label"
              cx="60"
              cy="60"
              r="50"
              pathLength="100"
              fill="none"
              transform="rotate(-90 60 60)"
              :stroke="p.color"
              :stroke-width="focus === p.group ? 17 : 14"
              :opacity="focus && focus !== p.group ? 0.35 : 1"
              :stroke-dasharray="(p.size === 100 ? 100 : Math.max(p.size * 0.85, p.size - 0.65)) + ' 100'"
              :stroke-dashoffset="-p.offset"
              @pointerenter="hovered = p.group"
              @pointerleave="hovered = null"
              @click="choose(p.group)"
            />
          </svg>
          <strong>{{ highlighted ? Math.round(highlighted.size) + '%' : games.length }}</strong>
          <span>{{ highlighted?.group.label ?? (games.length === 1 ? 'game' : 'games') }}</span>
        </div>
        <div class="legend" role="group" aria-label="Filter the game library">
          <button
            v-for="p in parts"
            :key="p.group.label"
            :aria-pressed="filter === p.group"
            :disabled="!p.count"
            @pointerenter="hovered = p.group"
            @pointerleave="hovered = null"
            @focus="hovered = p.group"
            @blur="hovered = null"
            @click="choose(p.group)"
          >
            <i :style="{ background: p.color }" />{{ p.group.label }}<b>{{ p.count }}</b>
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.insights {
  margin-top: 22px;
}
.chart {
  min-width: 0;
  padding: 19px 26px 21px;
  background: var(--paper);
  border: 1px solid var(--stroke);
  border-radius: 19px;
  font-variant-numeric: tabular-nums;
}
.chart-head,
.segments,
.reading,
.legend button,
.breakdown {
  display: flex;
  align-items: center;
}
.chart-head {
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
}
.chart h2 {
  font-size: 19px;
  letter-spacing: -0.025em;
}
.segments {
  padding: 3px;
  background: var(--tint);
  border-radius: 9px;
  gap: 2px;
}
.segments button {
  padding: 4px 10px;
  font-size: 12px;
  color: var(--dim);
  font-weight: 560;
  border-radius: 6px;
}
.segments button[aria-pressed='true'] {
  color: var(--ink);
  background: var(--paper);
  box-shadow: 0 1px 3px #2320501f;
}
.reading {
  gap: 10px;
  margin: 6px 0 20px;
  font-size: 13px;
  color: var(--dim);
  white-space: nowrap;
}
.reading strong {
  color: var(--ink);
  font-size: 16px;
  letter-spacing: -0.025em;
  font-weight: 620;
}
.point-title {
  text-overflow: ellipsis;
  overflow: hidden;
  border-left: 1px solid var(--stroke);
  padding-left: 10px;
}
.plot {
  position: relative;
  display: flex;
  height: 92px;
  margin: 0 12px 26px 41px;
}
.grid-line {
  position: absolute;
  width: 100%;
  border-top: 1px dashed var(--stroke);
  pointer-events: none;
}
.grid-line span,
.column span {
  position: absolute;
  font-size: 11px;
  color: var(--dim);
  white-space: nowrap;
}
.grid-line span {
  right: calc(100% + 10px);
  transform: translateY(-50%);
}
.column {
  position: relative;
  display: flex;
  flex: 1;
  align-items: flex-end;
  justify-content: center;
  border-radius: 5px;
}
.column:disabled {
  cursor: default;
}
.column span {
  top: calc(100% + 9px);
}
.column i {
  width: 64%;
  max-width: 38px;
  border-radius: 5px 5px 2px 2px;
  min-height: 3px;
  background: linear-gradient(#fb4959, #ff8b81);
}
.column.active {
  background: var(--accent-soft);
}
.column.active i {
  background: var(--ui-primary);
}
.breakdown {
  margin-top: 18px;
  gap: 8%;
}
.donut {
  width: 42%;
  max-width: 150px;
  flex: none;
  position: relative;
  display: grid;
  place-content: center;
  aspect-ratio: 1;
  text-align: center;
}
.donut svg {
  position: absolute;
  inset: 0;
  width: 100%;
}
.donut circle {
  cursor: pointer;
}
.donut strong {
  font-size: 26px;
  line-height: 1.2;
  font-weight: 660;
  letter-spacing: -0.04em;
}
.donut span {
  font-size: 12px;
  color: var(--dim);
}
.legend {
  flex: 1;
  display: grid;
  gap: 3px;
}
.legend button {
  gap: 9px;
  padding: 7px 9px;
  font-size: 13px;
  font-weight: 500;
  border-radius: 8px;
  white-space: nowrap;
}
.legend button:hover,
.legend button[aria-pressed='true'] {
  background: var(--tint);
}
.legend button:disabled {
  opacity: 0.6;
  cursor: default;
}
.legend i {
  width: 10px;
  height: 10px;
  border-radius: 4px;
}
.legend b {
  margin-left: auto;
  font-weight: 620;
}
.no-data {
  margin-top: 28px;
  color: var(--dim);
}
@media (max-width: 1050px) {
  .insights {
    margin-top: 16px;
  }
  .chart {
    padding: 18px;
  }
  .breakdown {
    gap: 4%;
  }
}
@media (max-width: 850px) {
  .breakdown {
    justify-content: space-evenly;
  }
  .legend {
    max-width: 240px;
  }
}
@media (max-width: 620px) {
  .chart h2 {
    font-size: 17px;
  }
  .chart {
    padding: 16px;
  }
  .segments button {
    min-height: 36px;
    min-width: 38px;
    padding-inline: 7px;
  }
  .plot {
    margin-inline: 35px 16px;
  }
  .plot:not(.dense) .column:nth-child(2n + 5) span {
    display: none;
  }
  .column span,
  .grid-line span {
    font-size: 10px;
  }
  .donut strong {
    font-size: 21px;
  }
  .donut span {
    font-size: 10px;
  }
  .legend button {
    min-height: 40px;
    padding-inline: 4px;
  }
}
@media (max-width: 375px) {
  .plot.dense .column:nth-child(11) span,
  .plot.dense .column:nth-child(26) span {
    display: none;
  }

  .chart {
    padding: 12px;
  }
  .segments button {
    padding-inline: 5px;
  }
  .legend button {
    font-size: 12px;
  }
}
</style>
