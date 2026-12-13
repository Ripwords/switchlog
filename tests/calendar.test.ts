import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarMonth, monthOffset, playDays, validMonth } from '../shared/calendar.ts'
import type { Game } from '../shared/library.ts'

const games: Game[] = ['Switch', 'Switch 2'].map((platform, i) => ({
  title: 'Lake',
  platform,
  id: platform + '/123',
  image: 'image-' + i,
  minutes: 500,
  days: 2,
  first: null,
  played: null
}))

test('month boundaries, Monday alignment, leap years and no records', () => {
  assert.equal(monthOffset('2026-01', -1), '2025-12')
  assert.equal(monthOffset('2025-12', 1), '2026-01')
  for (const invalid of ['2025-13', '2025-00', '2025-1', '2026-01-01', [], null])
    assert.equal(validMonth(invalid), false)
  const feb = calendarMonth('2024-02', [], games)
  assert.equal(feb.days.length, 29)
  assert.equal(feb.offset, 3)
  assert.equal(feb.latest, undefined)
  assert.equal(calendarMonth('2025-02', [], games).days.length, 28)
  assert.equal(calendarMonth('2026-02', [], games).offset, 6)
  assert.equal(calendarMonth('2026-06', [], games).offset, 0)
})
test('calendar groups daily games without merging editions or inventing playtime', () => {
  const entry = { date: '2026-01-31', title: 'Lake', minutes: 10, gameId: 'Switch/123' }
  const month = calendarMonth(
    '2026-01',
    [
      entry,
      entry,
      { ...entry, gameId: 'Switch 2/123', minutes: 65 },
      { date: '2026-01-04', title: 'Lake', minutes: 25 },
      { ...entry, date: '2026-02-01' }
    ],
    games
  )
  assert.equal(month.total, 110)
  assert.equal(month.active, 2)
  assert.equal(month.latest, entry.date)
  assert.equal(month.days[30]?.minutes, 85)
  assert.deepEqual(
    month.days[30]?.entries.map((e) => [e.image, e.minutes]),
    [
      ['image-1', 65],
      ['image-0', 20]
    ]
  )
  assert.equal(month.days[3]?.entries[0]?.image, null)
  assert.equal(month.days[1]?.entries.length, 0)
})

test('Activity groups by recorded date across month boundaries and matches the calendar', () => {
  const records = [
    { date: '2025-12-31', title: 'Earlier', minutes: 30, image: 'old' },
    { date: '2026-01-01', title: 'Lake', gameId: 'Switch/123', minutes: 10 },
    { date: '2026-01-01', title: 'Lake', gameId: 'Switch 2/123', minutes: 65 },
    { date: '2026-01-01', title: 'Lake', gameId: 'Switch/123', minutes: 5 }
  ]
  const days = playDays(records, games)
  assert.deepEqual(
    days.map((d) => [d.date, d.minutes]),
    [
      ['2026-01-01', 80],
      ['2025-12-31', 30]
    ]
  )
  assert.deepEqual(
    days[0]?.entries.map((e) => [e.image, e.minutes]),
    [
      ['image-1', 65],
      ['image-0', 15]
    ]
  )
  assert.equal(days[1]?.entries[0]?.image, 'old')
  assert.deepEqual(days[0]?.entries, calendarMonth('2026-01', records, games).days[0]?.entries)
  assert.deepEqual(playDays([], games), [])
})
