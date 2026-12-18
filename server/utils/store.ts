import { extendedSchema, fetchHistory, historyProgress, saveHistories, type HistoryProgress } from './extended.ts'
import { calendarDate, monthOffset, playDays, type CalendarPage } from '../../shared/calendar.ts'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { attachDatabasePool } from '@vercel/functions'
import type { Activity, Game, Library, PlayerProfile, RecentPlay } from '../../shared/library.ts'
import { pull, SignInRequired } from './nintendo.ts'
import { digest, seal, unseal } from './vault.ts'

export function windowMinutes() {
  const value = Number(process.env.SYNC_WINDOW_MINUTES)
  return Number.isInteger(value) && value >= 5 && value <= 1440 ? value : 360
}

export interface Database {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>
}

export function pooledUrl(value: string) {
  const url = new URL(value.trim())
  if (url.hostname.endsWith('.neon.tech')) {
    const endpoint = url.hostname.split('.')[0]!
    if (endpoint.startsWith('ep-') && !endpoint.endsWith('-pooler')) {
      url.hostname = endpoint + '-pooler' + url.hostname.slice(endpoint.length)
    }
    url.searchParams.set('sslmode', 'verify-full')
  }
  return url.href
}

// Initialize once per warm instance. Pool.query releases the client after each statement.
let connection: Pool | undefined
export function database() {
  if (connection) return connection
  const pool = new Pool({
    connectionString: pooledUrl(process.env.DATABASE_URL!),
    max: 4,
    min: 0,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 8000,
    enableChannelBinding: true
  })
  pool.on('error', () => console.warn('Idle Postgres connection closed'))
  attachDatabasePool(pool)
  connection = pool
  return connection
}

export async function initialize(db: Database) {
  await db.query(`CREATE TABLE IF NOT EXISTS players (
    id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
    nintendo text UNIQUE NOT NULL, credential text NOT NULL,
    games jsonb NOT NULL DEFAULT '[]', synced timestamptz, updated timestamptz,
    lease uuid, lease_until timestamptz, retry_after timestamptz,
    reconnect boolean NOT NULL DEFAULT false
  )`)
  await db.query('ALTER TABLE players ADD COLUMN IF NOT EXISTS profile jsonb')
  await db.query('ALTER TABLE players ADD COLUMN IF NOT EXISTS manual_after timestamptz')
  await db.query('ALTER TABLE players ADD COLUMN IF NOT EXISTS recent_play jsonb')
  await db.query(`CREATE TABLE IF NOT EXISTS play_days (
    player text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    played date NOT NULL, activity jsonb NOT NULL, PRIMARY KEY (player, played)
  )`)
  await db.query(`CREATE INDEX IF NOT EXISTS players_sync_idx
    ON players (coalesce(synced,'-infinity'::timestamptz), id) WHERE NOT reconnect`)
  await extendedSchema(db)
  await db.query(`CREATE INDEX IF NOT EXISTS play_days_imports_idx
    ON play_days (player) WHERE extension IS NULL AND activity->0 ? 'applicationId'`)
}

export async function linkPlayer(
  db: Database,
  id: string,
  nintendoId: string,
  credential: string,
  profile?: PlayerProfile
) {
  const { rows } = await db.query(
    `INSERT INTO players(id,nintendo,credential,profile) VALUES ($1,$2,$3,$4)
    ON CONFLICT (id) DO UPDATE SET credential=excluded.credential, profile=excluded.profile,
      reconnect=false, retry_after=NULL, lease=NULL, lease_until=NULL, recent_play=NULL
    WHERE players.nintendo=excluded.nintendo RETURNING id`,
    [id, digest('nintendo:' + nintendoId), seal(credential, id), profile ? JSON.stringify(profile) : null]
  )
  if (!rows.length) throw Error('Disconnect the previous Nintendo account first')
}

// The primary key (player, played) serves the first date, newest days and month ranges.
const firstDay = '(SELECT min(played)::text FROM play_days WHERE player=$1)'
const recentDays = 'SELECT played, activity FROM play_days WHERE player=$1 ORDER BY played DESC LIMIT 30'

// Each saved day has playtime and occurs once per player. Subtracting its position
// gives consecutive dates the same key, even across months. Only read the date index.
const streaks = `(
  WITH runs AS (
    SELECT min(played) AS first, max(played) AS last, count(*) AS days
    FROM (
      SELECT played, played - (row_number() OVER (ORDER BY played))::int AS run
      FROM play_days WHERE player=h.player AND played <= $4::date
    ) dates GROUP BY run
  )
  SELECT json_build_object('latest', latest, 'longest', longest)
  FROM (SELECT * FROM runs ORDER BY last DESC LIMIT 1) latest
  CROSS JOIN (SELECT * FROM runs ORDER BY days DESC, last DESC LIMIT 1) longest
)`

export async function historyFor(db: Database, id: string, before?: string): Promise<Activity[]> {
  const { rows } = await db.query(
    `SELECT activity FROM play_days WHERE player=$1 AND played < $2::date ORDER BY played DESC LIMIT 30`,
    [id, before ?? 'infinity']
  )
  return rows.flatMap((row) => row.activity as Activity[])
}

// The Store's own daily records always win, regardless of sync/import order.
export async function addCalendarDays(db: Database, id: string, days: Record<string, Activity[]>) {
  const { rows } = await db.query(
    `WITH inserted AS (
       INSERT INTO play_days(player,played,activity)
       SELECT p.id, d.key::date, d.value FROM players p CROSS JOIN jsonb_each($2::jsonb) d
       WHERE p.id=$1
       ON CONFLICT (player,played) DO NOTHING
       RETURNING played
     ) SELECT count(*)::int AS added, min(played)::text AS first FROM inserted`,
    [id, JSON.stringify(days)]
  )
  return { added: Number(rows[0]!.added), first: rows[0]!.first as string | null }
}

export async function calendarFor(db: Database, id: string, month: string): Promise<CalendarPage> {
  // The month is the page key. Limit *dates* before aggregating, never individual games.
  const { rows } = await db.query(
    `SELECT ${firstDay} AS first, json_agg(activity ORDER BY played DESC) AS days
     FROM (
       SELECT played, activity FROM play_days
       WHERE player=$1 AND played >= $2::date AND played < $3::date
       ORDER BY played DESC LIMIT 31
     ) page`,
    [id, month + '-01', monthOffset(month, 1) + '-01']
  )
  const row = rows[0]!
  return { first: row.first as string | null, activity: (row.days as Activity[][] | null)?.flat() ?? [] }
}

// Pick the newest timestamp before considering duration. A tie cannot tell
// us which title was last, and a short play must never promote an older game.
function latestGame(games: Game[]) {
  let latest: Game | undefined
  let tied = false
  for (const game of games) {
    if (!game.played) continue
    // The Store parser normalizes timestamps to UTC ISO strings.
    if (!latest?.played || game.played > latest.played) {
      latest = game
      tied = false
    } else if (game.played === latest.played) tied = true
  }
  return tied ? undefined : latest
}

async function fetchStore(id: string, credential: string, fetchGames: typeof pull) {
  try {
    const result = await fetchGames(unseal(credential, id))
    const latest = latestGame(result.games)
    return {
      id,
      state: 'ready',
      ...result,
      latest_id: latest?.id,
      latest_minutes: latest?.minutes,
      latest_played: latest?.played,
      latest_first: latest?.first
    }
  } catch (error) {
    return { id, state: error instanceof SignInRequired ? 'reconnect' : 'failed' }
  }
}

// Commit snapshots and their daily records together. A replaced lease cannot
// write any part of the old response, even after a disconnect and relink.
async function saveStores(db: Database, lease: string, results: Awaited<ReturnType<typeof fetchStore>>[]) {
  // Compare against the old snapshot in the lease-guarded update. A title
  // missing from it can start at zero only when its first play is new too.
  await db.query(
    `WITH saved AS (
      UPDATE players p SET games=coalesce(i.games,p.games),
        recent_play=CASE WHEN i.latest_played>p.synced AND i.latest_played<=now()
          AND i.latest_played>=now()-interval '24 hours' THEN
          jsonb_build_object('gameId',i.latest_id,'minutes',i.latest_minutes-coalesce(
            (SELECT (g->>'minutes')::bigint FROM jsonb_array_elements(p.games) g
              WHERE g->>'id'=i.latest_id LIMIT 1),
            CASE WHEN i.latest_first>p.synced THEN 0 END
          ))
        END,
        updated=CASE WHEN i.state='ready' THEN i.updated ELSE p.updated END,
        synced=CASE WHEN i.state='ready' THEN now() ELSE p.synced END,
        profile=CASE WHEN i.state='ready' THEN coalesce(i.profile,p.profile,'{}'::jsonb) ELSE p.profile END,
        reconnect=i.state='reconnect', lease=NULL, lease_until=NULL,
        retry_after=CASE WHEN i.state!='ready' THEN now()+interval '15 minutes' END
      FROM jsonb_to_recordset($2::jsonb) AS i(
        id text,state text,games jsonb,daily jsonb,updated timestamptz,profile jsonb,
        latest_id text,latest_minutes bigint,latest_played timestamptz,latest_first timestamptz
      )
      WHERE p.id=i.id AND p.lease=$1 RETURNING p.id,i.daily
    ) INSERT INTO play_days(player,played,activity)
      SELECT s.id,d.key::date,d.value FROM saved s CROSS JOIN jsonb_each(s.daily) d
      ON CONFLICT (player,played) DO UPDATE SET activity=excluded.activity, extension=NULL
      WHERE play_days.extension IS NOT NULL OR play_days.activity IS DISTINCT FROM excluded.activity`,
    [lease, JSON.stringify(results)]
  )
}

export function sync(db: Database, id: string, fetchGames = pull) {
  return loadLibrary(db, id, fetchGames)
}

// A manual request reserves its own minute and the same leases used by
// visits and cron. Only the winning Store claim can start a report pull.
export async function manualSync(
  db: Database,
  id: string,
  fetchGames = pull
): Promise<Library | { retryAfter: number }> {
  const lease = randomUUID()
  const { rows } = await db.query(
    `WITH target AS (
      SELECT id, manual_after, lease_until, reconnect FROM players WHERE id=$1 FOR UPDATE
    ), store_job AS (
      UPDATE players p SET lease=$2, lease_until=now()+interval '60 seconds',
        manual_after=now()+interval '60 seconds'
      FROM target t WHERE p.id=t.id AND NOT t.reconnect
        AND (t.lease_until IS NULL OR t.lease_until<=now())
        AND (t.manual_after IS NULL OR t.manual_after<=now())
      RETURNING p.id,p.credential
    ), history_job AS (
      UPDATE extended_history h SET lease=$2, lease_until=now()+interval '60 seconds'
      FROM store_job s WHERE h.player=s.id AND h.state!='reconnect'
        AND (h.lease_until IS NULL OR h.lease_until<=now())
      RETURNING h.credential,${historyProgress},
        ARRAY(SELECT DISTINCT left(played::text,7) FROM play_days WHERE player=h.player) AS recorded
    )
    SELECT s.credential,h.credential AS history,h.progress,h.recorded,
      ceil(extract(epoch FROM t.manual_after-now()))::int AS wait_seconds
    FROM target t LEFT JOIN store_job s ON true LEFT JOIN history_job h ON true`,
    [id, lease]
  )
  const job = rows[0]
  if (job?.credential) {
    const [store, history] = await Promise.all([
      fetchStore(id, String(job.credential), fetchGames),
      job.history
        ? fetchHistory(id, String(job.history), job.progress as HistoryProgress, {
            recorded: job.recorded as string[]
          })
        : undefined
    ])
    await saveStores(db, lease, [store])
    if (history) await saveHistories(db, lease, windowMinutes(), [history])
  } else if (Number(job?.wait_seconds) > 0) {
    return { retryAfter: Number(job!.wait_seconds) }
  }
  // Read without triggering a second pull, even on failure or disconnect.
  return loadLibrary(db, id)
}

const highlightWindow = 15 * 60_000
const minimumMinutes = 15

function recentHighlight(row: Record<string, unknown>, synced: string | null): RecentPlay | undefined {
  const recent = row.recent_play as { gameId: string; minutes: number | null } | null
  if (!recent || !synced || row.failed || row.reconnect || row.busy) return
  const { gameId } = recent
  const now = Date.now()
  const expiresAt = Date.parse(synced) + highlightWindow
  if (expiresAt <= now) return
  const history = row.extended as Library['extended']
  if (!history) {
    if (recent.minutes === null || recent.minutes < minimumMinutes) return
    return { gameId, minutes: recent.minutes, basis: 'sinceSync', expiresAt }
  }

  // The Store identifies the latest game. Only the selected player's fresh
  // daily report can supply its total, even if the Store owns the calendar day.
  if (!history.synced || !['ready', 'pending'].includes(history.state)) return
  const reported = Date.parse(history.synced)
  const games = row.games as Game[]
  const played = games.find((game) => game.id === gameId)?.played
  const today = calendarDate(now)
  if (!played || Date.parse(played) > reported || calendarDate(Date.parse(played)) !== today) return
  const midnight = Date.parse(today + 'T00:00:00+08:00') + 86_400_000
  const until = Math.min(expiresAt, reported + highlightWindow, midnight)
  if (until <= now) return
  const activity = (row.today_activity as Activity[] | null) ?? []
  const day = playDays(activity, games).find((day) => day.date === today)
  const entry = day?.entries.find((entry) => entry.key === gameId)
  if (!entry || entry.minutes < minimumMinutes) return
  return { gameId, minutes: entry.minutes, basis: 'today', expiresAt: until }
}

async function loadLibrary(db: Database, id: string, fetchGames?: typeof pull): Promise<Library> {
  const minutes = windowMinutes()
  // Return either the work claim or the dashboard. A due visit skips loading
  // the old games and activity, and the final read cannot claim another pull.
  async function current(lease: string | null) {
    const { rows } = await db.query(
      `WITH claimed AS (
        UPDATE players SET lease=$3, lease_until=now()+interval '60 seconds'
        WHERE id=$1 AND $3::uuid IS NOT NULL AND NOT reconnect
          AND (profile IS NULL OR synced IS NULL OR synced<=now()-$2 * interval '1 minute')
          AND (lease_until IS NULL OR lease_until<=now())
          AND (retry_after IS NULL OR retry_after<=now())
        RETURNING credential
      )
      SELECT c.credential, CASE WHEN c.credential IS NULL THEN games END AS games,
        p.synced, updated, reconnect, profile, recent_play,
        greatest(0,ceil(extract(epoch FROM p.manual_after-now())))::int AS wait_seconds,
        CASE WHEN c.credential IS NULL THEN ${firstDay} END AS first,
        CASE WHEN c.credential IS NULL THEN (
          SELECT json_agg(activity ORDER BY played DESC) FROM (${recentDays}) recent
        ) END AS days,
        CASE WHEN h.player IS NOT NULL THEN
          json_build_object('state',CASE WHEN h.lease_until>now() THEN 'syncing'
            WHEN h.due<=now() THEN 'pending' ELSE h.state END,
            'months',jsonb_array_length(h.completed),'synced',h.synced,'streaks',${streaks})
        END AS extended,
        CASE WHEN recent_play IS NOT NULL THEN h.today_activity END AS today_activity,
        p.lease_until > now() AS busy, retry_after IS NOT NULL AS failed
      FROM players p LEFT JOIN claimed c ON true
      LEFT JOIN extended_history h ON h.player=p.id AND c.credential IS NULL WHERE p.id=$1`,
      [id, minutes, lease, calendarDate()]
    )
    return rows[0]
  }
  const lease = randomUUID()
  let row = await current(fetchGames ? lease : null)
  if (fetchGames && row?.credential) {
    const result = await fetchStore(id, String(row.credential), fetchGames)
    await saveStores(db, lease, [result])
    row = await current(null)
  }
  if (!row) return { state: 'unlinked', games: [], synced: null, updated: null, windowMinutes: minutes }
  const profile = row.profile as PlayerProfile | null
  const synced = row.synced ? new Date(String(row.synced)).toISOString() : null
  return {
    recentPlay: recentHighlight(row, synced),
    extended: (row.extended || undefined) as Library['extended'],
    name: profile?.name || undefined,
    avatar: profile?.avatar ?? null,
    games: row.games as Game[],
    calendarFirst: row.first as string | null,
    activity: (row.days as Activity[][] | null)?.flat() ?? [],
    synced,
    updated: row.updated ? new Date(String(row.updated)).toISOString() : null,
    windowMinutes: minutes,
    manualRetryAfter: Number(row.wait_seconds),
    state: row.reconnect ? 'reconnect' : row.busy ? 'syncing' : row.failed ? 'failed' : 'ready'
  }
}

// Take only the four oldest jobs across both queues. Locks are released at
// statement end, before any Nintendo requests. The lease still guards writes.
async function claimBatch(db: Database, minutes: number, lease: string) {
  const { rows } = await db.query(
    `WITH store_due AS (
      SELECT id,coalesce(synced,'-infinity'::timestamptz) AS priority FROM players
      WHERE NOT reconnect AND coalesce(synced,'-infinity'::timestamptz)<=now()-$1 * interval '1 minute'
        AND (lease_until IS NULL OR lease_until<=now()) AND (retry_after IS NULL OR retry_after<=now())
      ORDER BY priority,id LIMIT 4 FOR UPDATE SKIP LOCKED
    ), history_due AS (
      SELECT player AS id,due AS priority FROM extended_history
      WHERE state!='reconnect' AND due<=now() AND (lease_until IS NULL OR lease_until<=now())
      ORDER BY due,player LIMIT 4 FOR UPDATE SKIP LOCKED
    ), batch AS (
      SELECT id,priority,false AS history FROM store_due
      UNION ALL SELECT id,priority,true FROM history_due
      ORDER BY priority,id,history LIMIT 4
    ), stores AS (
      UPDATE players p SET lease=$2,lease_until=now()+interval '60 seconds'
      FROM batch b WHERE p.id=b.id AND NOT b.history RETURNING p.id,p.credential
    ), reports AS (
      UPDATE extended_history h SET lease=$2,lease_until=now()+interval '60 seconds'
      FROM batch b WHERE h.player=b.id AND b.history RETURNING h.player AS id,h.credential,${historyProgress}
    )
    SELECT id,credential,NULL::jsonb AS progress,false AS history FROM stores
    UNION ALL SELECT id,credential,progress,true FROM reports`,
    [minutes, lease]
  )
  return rows
}

export async function scheduled(db: Database, fetchGames = pull) {
  await db.query('DELETE FROM history_setup WHERE expires <= now()')
  const stop = Date.now() + 225_000
  const minutes = windowMinutes()
  const result = { checked: 0, failed: 0, reconnect: 0, remaining: false }
  while (Date.now() < stop) {
    const lease = randomUUID()
    const jobs = await claimBatch(db, minutes, lease)
    if (!jobs.length) return result
    const [stores, reports] = await Promise.all([
      Promise.all(
        jobs
          .filter((job) => !job.history)
          .map((job) => fetchStore(String(job.id), String(job.credential), fetchGames))
      ),
      Promise.all(
        jobs
          .filter((job) => job.history)
          .map((job) => fetchHistory(String(job.id), String(job.credential), job.progress as HistoryProgress))
      )
    ])
    if (stores.length) await saveStores(db, lease, stores)
    if (reports.length) await saveHistories(db, lease, minutes, reports)
    for (const { state } of [...stores, ...reports]) {
      result.checked++
      if (state === 'failed' || state === 'reconnect') result[state]++
    }
  }
  return { ...result, remaining: true }
}
