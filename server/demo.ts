import type { Library } from '../shared/library'
import { windowMinutes } from './utils/store.ts'

export function demo(): Library {
  const names = [
    'Ember Peak',
    'Tidal Drift',
    'Harvest Hollow',
    'Lunar Echoes',
    'Sunset Circuit',
    'Frostbound',
    'Copperwood',
    'Sea of Stars',
    'Skyreach',
    'Twin Peaks',
    'Blue Hour',
    'Evergreen'
  ]
  const times = [3810, 750, 12390, 8344, 1430, 5200, 38, 1420, 2750, 2070, 560, 284]
  const games = names.map((title, i) => ({
    title,
    id: String(i),
    platform: i % 3 ? 'Switch' : 'Switch 2',
    minutes: times[i]!,
    played: new Date(Date.now() - (i * i + 1) * 86400000).toISOString(),
    image: '/demo/' + i + '.png',
    first: String(2019 + (i % 6)) + '-05-02',
    days: 18 + i
  }))
  const activity = sampleHistory(games)
  return {
    state: 'demo',
    name: 'Sample player',
    synced: null,
    updated: null,
    windowMinutes: windowMinutes(),
    games,
    activity,
    calendarFirst: activity.at(-1)?.date ?? null
  }
}

export function sampleHistory(games = demo().games) {
  const minutes = [
    67, 48, 84, 0, 123, 42, 56, 110, 0, 76, 108, 34, 56, 95, 0, 158, 117, 55, 102, 69, 31, 0, 98, 67, 122, 83,
    21, 57, 93, 36
  ]
  return minutes.flatMap((value, i) => {
    if (!value) return []
    const date = new Date(Date.now() - (i + 1) * 86400000).toISOString().slice(0, 10)
    const primary = Math.floor(Math.sqrt(i))
    const row = (index: number, minutes: number) => ({
      date,
      gameId: games[index]!.id,
      title: games[index]!.title,
      minutes
    })
    if (i && (value <= 45 || i % 3)) return [row(primary, value)]
    const other = Math.round(value * 0.32)
    return [row(primary, value - other), row(primary ? 0 : 1, other)]
  })
}
