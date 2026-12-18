import type { Activity, Game, PlayStreak } from './library.ts'

export interface CalendarPage {
  first: string | null
  activity: Activity[]
}

const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' })
export function calendarDate(time = Date.now()) {
  return dayFormat.format(time)
}

// Today's report can still arrive. Wait for a full missed day before resetting.
export function currentStreak(latest: PlayStreak, today: string) {
  const elapsed = Date.parse(today) - Date.parse(latest.last)
  return elapsed === 0 || elapsed === 86_400_000 ? latest : null
}

// playedDate is a calendar day supplied by Nintendo, not a timestamp.
export function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^20\d\d-\d{2}-\d{2}$/.test(value)) return false
  const day = new Date(value)
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value
}

export function validMonth(value: unknown): value is string {
  return typeof value === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(value)
}
export function monthOffset(month: string, offset: number) {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 7)
}

// Activity and calendar share the same title matching, artwork and per-game totals.
export function playDays(activity: Activity[], games: Game[]) {
  const byId = new Map(games.map((game) => [game.id, game]))
  const byApplication = new Map<string, Game | null>()
  const byTitle = new Map<string, Game | null>()
  for (const game of games) {
    const app = game.id.split('/')[1]?.toUpperCase()
    if (app) byApplication.set(app, byApplication.has(app) ? null : game)
    byTitle.set(game.title, byTitle.has(game.title) ? null : game)
  }
  const records = new Map<string, Activity[]>()
  for (const item of activity) {
    if (item.minutes <= 0) continue
    const day = records.get(item.date)
    if (day) day.push(item)
    else records.set(item.date, [item])
  }
  return Array.from(records, ([date, items]) => {
    const entries = new Map<
      string,
      { key: string; title: string; minutes: number; image: string | null; platform?: string }
    >()
    let minutes = 0
    for (const item of items) {
      // Older snapshots have titles only. Avoid guessing when editions share a name.
      const game = item.gameId
        ? byId.get(item.gameId)
        : (item.applicationId && byApplication.get(item.applicationId)) || byTitle.get(item.title)
      const key = item.gameId ?? game?.id ?? item.applicationId ?? item.title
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
      extended: items.some((item) => item.extended),
      imported: items.some((item) => !!item.applicationId),
      minutes,
      entries: [...entries.values()].sort((a, b) => b.minutes - a.minutes)
    }
  }).sort((a, b) => b.date.localeCompare(a.date))
}

export function calendarMonth(month: string, activity: Activity[], games: Game[]) {
  const start = new Date(month + '-01T00:00:00Z')
  const offset = (start.getUTCDay() + 6) % 7
  const end = new Date(monthOffset(month, 1) + '-01T00:00:00Z')
  end.setUTCDate(0)
  const recorded = new Map(playDays(activity, games).map((day) => [day.date, day]))
  const days = Array.from({ length: end.getUTCDate() }, (_, i) => {
    const date = month + '-' + String(i + 1).padStart(2, '0')
    const record = recorded.get(date) ?? { date, minutes: 0, entries: [], extended: false, imported: false }
    return { ...record, number: i + 1 }
  })
  const played = days.filter((day) => day.minutes)
  return {
    offset,
    days,
    games: new Set(played.flatMap((day) => day.entries.map((entry) => entry.key))).size,
    active: played.length,
    latest: played.at(-1)?.date,
    total: played.reduce((sum, day) => sum + day.minutes, 0)
  }
}
