import { historyClient } from './login.ts'
import { mint, SignInRequired } from './nintendo.ts'
import { validDay, validMonth } from '../../shared/calendar.ts'
import type { Activity } from '../../shared/library.ts'

// Only these fixed, read-only operations are used. Never forward user-supplied URLs or query strings.
const root = 'https://app.lp1.znma.srv.nintendo.net/v2/actions/'
const paths = {
  devices: 'user/fetchOwnedDevices',
  catalog: 'playSummary/fetchLatestMonthlySummary',
  monthly: 'playSummary/fetchMonthlySummary',
  daily: 'playSummary/fetchDailySummaries'
}
type Json = Record<string, unknown>
function object(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid Nintendo report')
  return value as Json
}
function list(value: unknown) {
  if (!Array.isArray(value)) throw Error('Invalid Nintendo list')
  return value.map(object)
}
function key(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 256) throw Error('Invalid identifier')
  return value
}
function label(value: unknown, fallback: string) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback
}
export type ReportChoice = { id: string; name: string }
export type Connection = { session: string; device: string; profile: string }
type Reports = Record<string, Activity[]>

export async function reportClient(session: string, request = fetch) {
  const signal = AbortSignal.timeout(38000)
  const { identity } = await mint(session, request, historyClient)
  if (!identity) throw new SignInRequired()
  async function read(route: keyof typeof paths, device?: string, month?: string) {
    const url = new URL(paths[route], root)
    if (device) url.searchParams.set('deviceId', device)
    if (month) {
      if (!validMonth(month)) throw Error('Invalid month')
      url.searchParams.set('year', month.slice(0, 4))
      url.searchParams.set('month', month.slice(5))
      url.searchParams.set('containLatest', 'false')
    }
    const response = await request(url.href, {
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      headers: {
        Accept: 'application/json',
        Authorization: 'Bearer ' + identity,
        'User-Agent': 'Switchlog/1.0',
        'X-Moon-App-Id': 'com.nintendo.znma',
        'X-Moon-App-Display-Version': '2.7.0',
        'X-Moon-App-Internal-Version': '740',
        'X-Moon-Os': 'ANDROID',
        'X-Moon-Os-Version': '34',
        'X-Moon-TimeZone': 'Asia/Kuala_Lumpur',
        'X-Moon-App-Language': 'en-GB',
        'X-Moon-Os-Language': 'en-GB'
      }
    })
    if ([401, 403].includes(response.status)) throw new SignInRequired()
    if (route === 'monthly' && [204, 404].includes(response.status)) return { summary: null } as Json
    if (!response.ok) throw Error('Nintendo report unavailable')
    return object(await response.json())
  }
  return {
    async devices(): Promise<ReportChoice[]> {
      return list((await read('devices')).ownedDevices).map((row) => ({
        id: key(row.deviceId),
        name: label(row.label, 'Switch')
      }))
    },
    async catalog(device: string) {
      const data = await read('catalog', device)
      const months = list(data.available).map(
        (row) => String(row.year) + '-' + String(row.month).padStart(2, '0')
      )
      if (months.some((m) => !validMonth(m))) throw Error('Invalid calendar')
      return {
        months: [...new Set(months)].sort().reverse(),
        latest: data.summary ? object(data.summary) : null
      }
    },
    async monthly(device: string, month: string) {
      const data = await read('monthly', device, month)
      return data.summary === null ? null : object(data.summary)
    },
    async daily(device: string) {
      return list((await read('daily', device)).dailySummaries)
    }
  }
}

function players(report: Json) {
  return list(report.players).flatMap((person) => {
    if (!person.profile) return []
    const profile = object(person.profile)
    return profile.playerId
      ? [{ id: key(profile.playerId), name: label(profile.nickname, 'Unnamed player'), person }]
      : []
  })
}

export async function reportProfiles(client: Awaited<ReturnType<typeof reportClient>>, device: string) {
  const [catalog, daily] = await Promise.all([client.catalog(device), client.daily(device)])
  const names = new Map<string, string>()
  const recent =
    catalog.latest ?? (catalog.months[0] ? await client.monthly(device, catalog.months[0]) : null)
  for (const report of [recent, ...daily]) {
    if (report) for (const { id, name } of players(report)) if (!names.has(id)) names.set(id, name)
  }
  return [...names].map(([id, name]) => ({ id, name }))
}

// Daily and monthly v2 reports give minutes per game. Ignore household and system totals.
function game(date: unknown, application: unknown, title: unknown, minutes: unknown): Activity | null {
  if (!minutes) return null
  if (
    !validDay(date) ||
    typeof application !== 'string' ||
    !/^[\da-f]{16}$/i.test(application) ||
    typeof minutes !== 'number' ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 1440
  )
    throw Error('Invalid daily game')
  const applicationId = application.toUpperCase()
  return {
    date,
    applicationId,
    title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 300) : 'Game ' + applicationId,
    minutes,
    extended: true
  }
}
export function monthlyDays(report: Json, profile: string, month: string): Reports {
  const person = players(report).find((p) => p.id === profile)?.person
  if (!person) return {}
  const data = object(person.summary)
  const titles = new Map<string, unknown>()
  for (const row of list(data.ranking ?? [])) {
    if (!row.stat) continue
    const meta = object(object(row.stat).meta ?? {})
    if (typeof meta.applicationId === 'string') titles.set(meta.applicationId.toUpperCase(), meta.title)
  }
  const result: Reports = {}
  for (const day of list(data.dailyStats)) {
    if (typeof day.date !== 'string' || !day.date.startsWith(month + '-')) throw Error('Wrong report month')
    for (const [id, value] of Object.entries(object(day.games ?? {}))) {
      const item = game(day.date, id, titles.get(id.toUpperCase()), object(value).totalTime)
      if (item) (result[item.date] ??= []).push(item)
    }
  }
  return result
}
function playerGames(day: Json, profile: string): Activity[] {
  const person = players(day).find((p) => p.id === profile)?.person
  return list(person?.playedGames ?? []).flatMap((row) => {
    const meta = object(row.meta)
    const item = game(day.date, meta.applicationId, meta.title, row.playingTime)
    return item ? [item] : []
  })
}

// An in-progress day can already have per-game times. Keep those out of
// the permanent calendar, and tolerate an incomplete provisional response.
export function todayGames(daily: Json[], profile: string, today: string, days: Reports) {
  if (days[today]) return days[today]
  const pending = daily.find((day) => day.date === today && day.result === 'CALCULATING')
  if (!pending) return []
  try {
    return playerGames(pending, profile)
  } catch {
    return []
  }
}

export function recentDays(daily: Json[], profile: string): Reports {
  const result: Reports = {}
  for (const day of daily) {
    if (day.result === 'CALCULATING') continue
    for (const item of playerGames(day, profile)) (result[item.date] ??= []).push(item)
  }
  return result
}
