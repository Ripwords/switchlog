import type { Activity, Game } from './library.ts'

export function duration(value: number | null) {
  if (value === null) return 'Unreported'
  return [
    value >= 60 && Math.floor(value / 60).toLocaleString('en-US') + 'h',
    (value < 60 || value % 60 !== 0) && (value % 60) + 'm'
  ]
    .filter(Boolean)
    .join(' ')
}

const dayLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const yearLabel = new Intl.DateTimeFormat('en-GB', { year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' })

export function timeline(games: Game[], activity: Activity[], range: 7 | 30 | 'years') {
  if (range === 'years') {
    const years = new Map<string, number>()
    for (const game of games) {
      if (!game.first) continue
      const year = yearLabel.format(new Date(game.first))
      years.set(year, (years.get(year) || 0) + 1)
    }
    return Array.from(years, ([label, value]) => ({ label, value, title: '', date: null })).sort((a, b) =>
      a.label.localeCompare(b.label)
    )
  }
  if (!activity.length) return []
  // Nintendo supplies calendar dates. Leave gaps in the series, even between two reported days.
  const totals = new Map<string, { minutes: number; count: number; title: string }>()
  let latest = ''
  for (const item of activity) {
    if (item.date > latest) latest = item.date
    const day = totals.get(item.date) ?? { minutes: 0, count: 0, title: item.title }
    day.minutes += item.minutes
    day.count++
    totals.set(item.date, day)
  }
  const last = Date.parse(latest)
  return Array.from({ length: range }, (_, i) => {
    const day = new Date(last - (range - 1 - i) * 86400000)
    const date = day.toISOString().slice(0, 10)
    const record = totals.get(date)
    return {
      date,
      label: dayLabel.format(day),
      value: record?.minutes ?? 0,
      title: record && record.count > 1 ? record.count + ' game records' : (record?.title ?? '')
    }
  })
}

export const breakdowns = {
  // Group by completed hours, so 9h 59m is in the 1–9h group.
  hours: [
    { label: 'Under 1h', matches: (g: Game) => g.minutes < 60 },
    { label: '1–9h', matches: (g: Game) => g.minutes >= 60 && g.minutes < 600 },
    { label: '10–49h', matches: (g: Game) => g.minutes >= 600 && g.minutes < 3000 },
    { label: '50h+', matches: (g: Game) => g.minutes >= 3000 }
  ],
  system: [
    { label: 'Switch', matches: (g: Game) => g.platform === 'Switch' },
    { label: 'Switch 2', matches: (g: Game) => g.platform === 'Switch 2' }
  ]
}
export type Breakdown = (typeof breakdowns)[keyof typeof breakdowns][number]
