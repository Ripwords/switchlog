import type { Activity, Game } from './library.ts'

export interface CalendarPage {
  first: string | null
  activity: Activity[]
}

// playedDate is a calendar day supplied by Nintendo, not a timestamp.
export function validMonth(value: unknown): value is string {
  return typeof value === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(value)
}
export function monthOffset(month: string, offset: number) {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 7)
}

export function calendarMonth(month: string, activity: Activity[], games: Game[]) {
  const start = new Date(month + '-01T00:00:00Z')
  const offset = (start.getUTCDay() + 6) % 7
  const end = new Date(monthOffset(month, 1) + '-01T00:00:00Z')
  end.setUTCDate(0)
  const byId = new Map(games.map((game) => [game.id, game]))
  const byApplication = new Map<string, Game | null>()
  const byTitle = new Map<string, Game | null>()
  for (const game of games) {
    const app = game.id.split('/')[1]?.toUpperCase()
    if (app) byApplication.set(app, byApplication.has(app) ? null : game)
    byTitle.set(game.title, byTitle.has(game.title) ? null : game)
  }
  const titles = new Set<string>()
  const days = Array.from({ length: end.getUTCDate() }, (_, i) => {
    const date = month + '-' + String(i + 1).padStart(2, '0')
    const entries = new Map<
      string,
      { key: string; title: string; minutes: number; image: string | null; platform?: string }
    >()
    let minutes = 0
    for (const item of activity) {
      if (item.date !== date || item.minutes <= 0) continue
      // Older snapshots have titles only. Avoid guessing when editions share a name.
      const game = item.gameId
        ? byId.get(item.gameId)
        : (item.applicationId && byApplication.get(item.applicationId)) || byTitle.get(item.title)
      const key = item.gameId ?? game?.id ?? item.applicationId ?? item.title
      titles.add(key)
      minutes += item.minutes
      const entry = entries.get(key)
      if (entry) entry.minutes += item.minutes
      else
        entries.set(key, {
          key,
          title: game?.title ?? item.title,
          minutes: item.minutes,
          image: game?.image ?? item.image ?? null,
          platform: game?.platform
        })
    }
    return {
      date,
      number: i + 1,
      extended: activity.some((item) => item.date === date && item.extended),
      imported: activity.some((item) => item.date === date && !!item.applicationId),
      minutes,
      entries: [...entries.values()].sort((a, b) => b.minutes - a.minutes)
    }
  })
  const played = days.filter((day) => day.minutes)
  return {
    offset,
    days,
    games: titles.size,
    active: played.length,
    latest: played.at(-1)?.date,
    total: played.reduce((sum, day) => sum + day.minutes, 0)
  }
}
