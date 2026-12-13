import { validDay } from '../../shared/calendar.ts'
import type { Activity, Game, PlayerProfile } from '../../shared/library.ts'

// Nintendo Account and Store Play Activity. Undocumented interface, see README.
export const clientId = '5c38e31cd085304b'
export const accounts = 'https://accounts.nintendo.com/connect/1.0.0'
export const historyUrl = 'https://app-api.znej.nintendo.com/api/v2.0/users/me/play_histories'
export const headers = { Accept: 'application/json', 'User-Agent': 'Switchlog/1.0' }

export class SignInRequired extends Error {}

function iso(value: unknown): string | null {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null
  return new Date(value).toISOString()
}
function number(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}
function platform(value: unknown) {
  const key = String(value ?? '')
    .replace(/[ _-]/g, '')
    .toLowerCase()
  if (['nintendoswitch2', 'switch2', 'bee', 'nx2'].includes(key)) return 'Switch 2'
  if (['nintendoswitch', 'switch', 'hac', 'nx'].includes(key)) return 'Switch'
  return null
}
function artwork(value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
}

export function parseHistory(payload: unknown) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('playHistories' in payload) ||
    !Array.isArray(payload.playHistories)
  ) {
    throw Error('Invalid Nintendo response')
  }
  const games: Game[] = []
  const known = new Map<string, Game[]>()
  for (const row of payload.playHistories) {
    const system = platform(row.platform || row.deviceType)
    if (!system) continue
    const minutes = number(row.totalPlayedMinutes)
    if (!row.titleId || typeof row.titleName !== 'string' || !row.titleName.trim() || minutes === null) {
      throw Error('Incomplete game data')
    }
    const id = String(row.titleId)
    const game: Game = {
      id: system + '/' + id,
      title: row.titleName.trim(),
      platform: system,
      minutes,
      first: iso(row.firstPlayedAt),
      played: iso(row.lastPlayedAt),
      days: number(row.totalPlayedDays),
      image: artwork(row.imageUrl)
    }
    games.push(game)
    known.set(id, [...(known.get(id) || []), game])
  }
  if (!games.length || new Set(games.map((g) => g.id)).size !== games.length)
    throw Error('Empty or duplicate library')
  const daily: Record<string, Activity[]> = {}
  if ('recentPlayHistories' in payload && Array.isArray(payload.recentPlayHistories)) {
    for (const day of payload.recentPlayHistories) {
      const date = day.playedDate
      if (!validDay(date) || !Array.isArray(day.dailyPlayHistories)) continue
      for (const row of day.dailyPlayHistories) {
        const source = row.platform || row.deviceType
        const system = platform(source)
        const minutes = number(row.totalPlayedMinutes)
        if (!minutes || (source && !system)) continue
        const matches = known.get(String(row.titleId)) || []
        const game = system
          ? matches.find((game) => game.platform === system)
          : matches.length === 1
            ? matches[0]
            : undefined
        const title =
          game?.title || (typeof row.titleName === 'string' && row.titleName.trim()) || matches[0]?.title
        if (!title || (!game && !system && !matches.length)) continue
        const item: Activity = { title, date, minutes }
        if (game) item.gameId = game.id
        else if (system && row.titleId) {
          item.gameId = system + '/' + row.titleId
          item.image = artwork(row.imageUrl)
        }
        const list = (daily[date] ??= [])
        list.push(item)
      }
    }
  }
  return { games, daily, updated: 'lastUpdatedAt' in payload ? iso(payload.lastUpdatedAt) : null }
}

export async function mint(session: string, request = fetch, client = clientId) {
  if (!session) throw new SignInRequired()
  const signal = AbortSignal.timeout(20_000)
  const auth = await request(accounts + '/api/token', {
    method: 'POST',
    signal,
    redirect: 'error',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: client,
      session_token: session,
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token'
    })
  })
  if ([400, 401, 403].includes(auth.status)) throw new SignInRequired()
  if (!auth.ok) throw Error('Nintendo authentication unavailable')
  const token = await auth.json()
  if (!token.access_token) throw new SignInRequired()
  return { access: String(token.access_token), identity: token.id_token as string | undefined }
}

function nintendoImage(value: unknown) {
  const image = artwork(value)
  if (!image || image.length > 2048) return null
  const url = new URL(image)
  return !url.port && /\.nintendo\.(com|net)$/.test(url.hostname) ? image : null
}

function miiImage(mii: { imageOrigin?: unknown; id?: unknown; etag?: unknown } | null) {
  if (
    !mii ||
    typeof mii.id !== 'string' ||
    typeof mii.etag !== 'string' ||
    !/^[a-zA-Z0-9_-]+$/.test(mii.id) ||
    !/^[a-zA-Z0-9_-]+$/.test(mii.etag)
  )
    return null
  const origin = mii.imageOrigin || 'cdn-mii.accounts.nintendo.com'
  if (typeof origin !== 'string' || !/^[a-z0-9.-]+$/.test(origin)) return null
  return nintendoImage(`https://${origin}/2.0.0/mii_images/${mii.id}/${mii.etag}.png?type=face&width=128`)
}

async function readAccount(access: string, request: typeof fetch) {
  const response = await request('https://api.accounts.nintendo.com/2.0.0/users/me', {
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
    headers: { ...headers, Authorization: 'Bearer ' + access }
  })
  if (!response.ok) throw new SignInRequired()
  const { id, nickname, imageUri, imageUrl, mii } = await response.json()
  if (typeof id !== 'string' || !id) throw new SignInRequired()
  const profile: PlayerProfile = {
    name: typeof nickname === 'string' ? nickname.trim().slice(0, 40) || null : null,
    avatar:
      nintendoImage(imageUri) ?? nintendoImage(imageUrl) ?? nintendoImage(mii?.imageUri) ?? miiImage(mii)
  }
  return { id, profile }
}

export async function account(session: string, request = fetch) {
  const { access } = await mint(session, request)
  return readAccount(access, request)
}

export async function pull(session: string, request = fetch) {
  const token = await mint(session, request)
  // Profile service outages must not block a successful play history refresh.
  const accountResult = readAccount(token.access, request).catch(() => null)
  const signal = AbortSignal.timeout(15_000)
  const read = (bearer: string) =>
    request(historyUrl, {
      signal,
      redirect: 'error',
      headers: { ...headers, Authorization: 'Bearer ' + bearer, 'Gentry-Locale': 'en-GB' }
    })
  let response = await read(token.access)
  if ([401, 403].includes(response.status) && token.identity) response = await read(token.identity)
  if ([401, 403].includes(response.status)) throw new SignInRequired()
  if (!response.ok) throw Error('Nintendo history unavailable')
  const history = parseHistory(await response.json())
  const player = await accountResult
  return player ? { ...history, profile: player.profile } : history
}
