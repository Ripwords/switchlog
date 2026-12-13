import assert from 'node:assert/strict'
import test from 'node:test'
import {
  factForTurn,
  gameFact,
  playFacts,
  shuffleThemes,
  themes,
  type PlayFact
} from '../shared/play-facts.ts'
import type { Game } from '../shared/library.ts'

const game: Game = {
  id: '1',
  title: 'Sunset',
  platform: 'Switch',
  minutes: 125,
  days: null,
  image: null,
  first: null,
  played: null
}
const line = (fact: PlayFact) => fact.lead + fact.highlight + fact.end

test('time comparisons use whole units and account for leftover movie time', () => {
  const facts = playFacts(1027 * 60 + 30, [], 1, [])
  const find = (theme: string) => facts.find((f) => f.theme === theme)!
  assert.equal(find('rail').highlight, '246,600 km')
  assert.equal(find('orbit').highlight, '685 times')
  assert.equal(find('music').highlight, '20,550 three-minute songs')
  assert.equal(line(find('cinema')), 'You could watch 513 two-hour movies and still have 1h 30m left.')
  assert.equal(
    line(playFacts(120, [], 1, []).find((f) => f.theme === 'cinema')!),
    'You could watch 1 two-hour movie.'
  )
  assert.deepEqual(
    playFacts(1, [], 1, []).map((f) => f.highlight),
    ['4 km', '2 song previews']
  )
  assert.equal(playFacts(0, [], 1, []).length, 1)
})

test('recent peak sums games on a day and never treats a partial history as a lifetime record', () => {
  const rows = Array.from({ length: 31 }, (_, i) => ({
    date: '2026-01-' + String(i + 1).padStart(2, '0'),
    title: 'Rain',
    minutes: i === 0 ? 200 : 30
  }))
  rows.push({ date: '2026-01-20', title: 'Sun', minutes: 35 })
  const fact = playFacts(2000, [], 2, rows).find((f) => f.theme === 'peak')!
  assert.equal(fact.bars?.length, 30)
  assert.equal(fact.bars?.[18], 65)
  assert.equal(fact.highlight, '1h 5m on 20 Jan 2026')
})

test('game facts handle unavailable fields, rounding, milestones and dates in Malaysia', () => {
  assert.equal(line(gameFact(game, 125, 0)), 'Another 2h 55m would bring you to 5 hours.')
  assert.equal(gameFact({ ...game, days: 0 }, 50000, 0).highlight, 'less than 1%')
  assert.equal(gameFact({ ...game, days: 5 }, 500, 0).highlight, '25m')
  assert.equal(gameFact({ ...game, minutes: 6000 }, 6000, 0).highlight, '100h')
  const dates = { ...game, first: '2026-01-01T15:00:00Z', played: '2026-01-30T16:00:00Z' }
  assert.equal(gameFact(dates, 125, 1).highlight, '30 days')
  assert.equal(gameFact({ ...dates, played: null }, 125, 1).highlight, '2h 55m')
})

test('rotation covers every title and varies its fact on the next pass without changing the game order', () => {
  const games = Array.from({ length: 65 }, (_, i) => ({ ...game, id: String(i) }))
  const total = games.length * game.minutes
  const facts = playFacts(total, games.slice(0, 3), games.length, [])
  const turn = (index: number) => factForTurn(facts, games, total, index, 0.453)
  assert.deepEqual(new Set(shuffleThemes()), new Set(themes))
  assert.equal(turn(0), facts[0])
  assert.equal(turn(2), facts[1])
  assert.equal(new Set(games.map((_, i) => turn(2 * i + 1).game?.id)).size, games.length)
  const next = turn(2 * games.length + 1)
  assert.equal(next.game, turn(1).game)
  assert.notEqual(next.highlight, turn(1).highlight)
  assert.equal(games[0]?.id, '0')
})
