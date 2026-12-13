import type { Activity, Game } from './library.ts'
import { duration } from './insights.ts'

export const themes = ['rail', 'cinema', 'orbit', 'music', 'favorites', 'peak'] as const
export type Theme = (typeof themes)[number] | 'game'
export interface PlayFact {
  theme: Theme
  lead: string
  highlight: string
  end: string
  bars?: number[]
  game?: Game
}

const number = new Intl.NumberFormat('en-US')
const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC'
})

export function playFacts(total: number, top: Game[], count: number, activity: Activity[]): PlayFact[] {
  if (!total)
    return [{ theme: 'rail', lead: 'Your first ', highlight: 'minute of play', end: ' starts the journey.' }]
  const facts: PlayFact[] = [
    {
      theme: 'rail',
      lead: 'On a train at 240 km/h, you’d travel ',
      highlight: number.format(total * 4) + ' km',
      end: ' in that time.'
    }
  ]
  const films = Math.floor(total / 120)
  if (films)
    facts.push({
      theme: 'cinema',
      lead: 'You could watch ',
      highlight: number.format(films) + (films === 1 ? ' two-hour movie' : ' two-hour movies'),
      end:
        total % 120
          ? ' and still have ' + duration(total % 120) + ' left.'
          : films === 1
            ? '.'
            : ' back to back.'
    })
  const orbits = Math.floor(total / 90)
  if (orbits)
    facts.push({
      theme: 'orbit',
      lead: 'At 90 minutes per orbit, you’d circle Earth ',
      highlight: orbits === 1 ? 'once' : number.format(orbits) + ' times',
      end: '.'
    })
  const songs = Math.floor(total / 3)
  facts.push(
    songs
      ? {
          theme: 'music',
          lead: 'You could listen to ',
          highlight: number.format(songs) + (songs === 1 ? ' three-minute song' : ' three-minute songs'),
          end: songs === 1 ? '.' : ' in a row.'
        }
      : {
          theme: 'music',
          lead: 'That’s enough for ',
          highlight: number.format(total * 2) + ' song previews',
          end: ' at 30 seconds each.'
        }
  )
  if (count > 3 && top.length === 3 && top.every((game) => game.minutes > 0)) {
    const percent = (top.reduce((sum, game) => sum + game.minutes, 0) / total) * 100
    facts.push({
      theme: 'favorites',
      lead: 'Just three of your ' + number.format(count) + ' games account for ',
      highlight:
        percent > 99 && percent < 100 ? 'over 99%' : percent < 1 ? 'less than 1%' : Math.round(percent) + '%',
      end: ' of your playtime.'
    })
  }
  const days = new Map<string, number>()
  for (const item of activity) days.set(item.date, (days.get(item.date) ?? 0) + item.minutes)
  if (days.size >= 2) {
    const recent = [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-30)
    const [day, minutes] = recent.reduce((best, current) => (current[1] >= best[1] ? current : best))
    facts.push({
      theme: 'peak',
      lead: 'Your peak across the last ' + recent.length + ' play days was ',
      highlight: duration(minutes) + ' on ' + date.format(new Date(day)),
      end: '.',
      bars: recent.map(([, value]) => value)
    })
  }
  return facts
}

// Choose only facts supported by this game's snapshot. A play day may contain many sessions.
export function gameFact(game: Game, total: number, variant: number): PlayFact {
  const minutes = game.minutes
  const percent = (minutes / total) * 100
  const nextHour =
    [1, 5, 10, 25, 50, 100].find((hour) => hour * 60 > minutes) ?? (Math.floor(minutes / 6000) + 1) * 100
  const choices = [
    {
      lead: 'Another ',
      highlight: duration(nextHour * 60 - minutes),
      end: ' would bring you to ' + number.format(nextHour) + (nextHour === 1 ? ' hour.' : ' hours.')
    }
  ]
  if (total > minutes)
    choices.unshift({
      lead: 'This game accounts for ',
      highlight: percent < 1 ? 'less than 1%' : percent > 99 ? 'over 99%' : Math.round(percent) + '%',
      end: ' of your playtime.'
    })
  if (game.days && game.days > 1 && minutes >= game.days) {
    choices.unshift({
      lead: 'You averaged ',
      highlight: duration(Math.round(minutes / game.days)),
      end: ' across ' + number.format(game.days) + ' play days.'
    })
  }
  if (minutes >= 240) {
    choices.push({
      lead: 'In ' + duration(minutes) + ', you could watch ',
      highlight: number.format(Math.floor(minutes / 120)) + ' two-hour movies',
      end: '.'
    })
  }
  if (game.first && game.played) {
    // Match the calendar dates shown in game details (MYT, UTC+8).
    const day = (time: string) => Math.floor((Date.parse(time) + 8 * 3600000) / 86400000)
    const elapsed = day(game.played) - day(game.first)
    if (elapsed >= 30)
      choices.push({
        lead: 'Your first and last plays were ',
        highlight: number.format(elapsed) + ' days',
        end: ' apart.'
      })
  }
  return { theme: 'game', game, ...choices[variant % choices.length]! }
}

// Interleave the shuffled comparisons with every played title before repeating.
export function factForTurn(facts: PlayFact[], played: Game[], total: number, turn: number, seed: number) {
  const round = Math.floor(turn / 2)
  if (played.length && turn % 2) {
    const index = (Math.floor(seed * played.length) + round) % played.length
    const variant = index + Math.floor(seed * 1000) + Math.floor(round / played.length)
    return gameFact(played[index]!, total, variant)
  }
  return facts[round % facts.length]!
}

export function shuffleThemes(): Theme[] {
  const order = [...themes]
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const other = order[j]!
    order[j] = order[i]!
    order[i] = other
  }
  return order
}
