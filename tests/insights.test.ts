import test from 'node:test'
import assert from 'node:assert/strict'
import { breakdowns, timeline } from '../shared/insights.ts'
import type { Game } from '../shared/library.ts'

const games: Game[] = [0, 59, 60, 599, 600, 2999, 3000].map((minutes, i) => ({
  id: String(i),
  title: 'Game ' + i,
  minutes,
  platform: i % 2 ? 'Switch' : 'Switch 2',
  days: null,
  first: i ? '2025-12-31T18:00:00Z' : null,
  played: null,
  image: null
}))

test('counts a game once across duration boundaries and console groups', () => {
  assert.deepEqual(
    breakdowns.hours.map((g) => games.filter(g.matches).length),
    [2, 2, 2, 1]
  )
  assert.deepEqual(
    breakdowns.system.map((g) => games.filter(g.matches).length),
    [3, 4]
  )
  assert.deepEqual(timeline(games, [], 'years'), [{ label: '2026', value: 6, title: '', date: null }])
})
test('totals same-day games, preserves missing dates and spans year boundaries', () => {
  const days = timeline(
    [],
    [
      { date: '2026-01-01', title: 'Game A', minutes: 20 },
      { date: '2025-12-30', title: 'Game C', minutes: 5 },
      { date: '2026-01-01', title: 'Game B', minutes: 45 },
      { date: '2025-12-25', title: 'Old', minutes: 101 }
    ],
    7
  )
  assert.equal(days.length, 7)
  assert.deepEqual(
    days.map((d) => d.value),
    [0, 0, 0, 0, 5, 0, 65]
  )
  assert.equal(days.at(-1)?.date, '2026-01-01')
  assert.deepEqual(timeline([], [], 30), [])
})
