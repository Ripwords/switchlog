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
  const times = [3810, 750, 12390, 8344, 1430, 5200, 380, 1420, 2750, 2070, 560, 284]
  return {
    state: 'demo',
    name: 'Sample player',
    synced: null,
    updated: null,
    windowMinutes: windowMinutes(),
    games: names.map((title, i) => ({
      title,
      id: String(i),
      platform: 'Switch',
      minutes: times[i]!,
      played: new Date(Date.now() - (i * i + 1) * 86400000).toISOString(),
      image: '/demo/' + i + '.png',
      first: '2025-05-02',
      days: 18 + i
    }))
  }
}

export function sampleHistory() {
  return demo()
    .games.slice(0, 6)
    .map((game, i) => ({
      date: game.played!.slice(0, 10),
      title: game.title,
      minutes: 22 + i * 17
    }))
}
