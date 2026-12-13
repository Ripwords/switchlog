import { extendedSchema, syncHistory } from './extended.ts'
import { monthOffset, type CalendarPage } from '../../shared/calendar.ts'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { attachDatabasePool } from '@vercel/functions'
import type { Activity, Game, Library, PlayerProfile } from '../../shared/library.ts'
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
  await db.query(`CREATE TABLE IF NOT EXISTS play_days (
    player text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    played date NOT NULL, activity jsonb NOT NULL, PRIMARY KEY (player, played)
  )`)
  await extendedSchema(db)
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
      reconnect=false, retry_after=NULL, lease=NULL, lease_until=NULL
    WHERE players.nintendo=excluded.nintendo RETURNING id`,
    [id, digest('nintendo:' + nintendoId), seal(credential, id), profile ? JSON.stringify(profile) : null]
  )
  if (!rows.length) throw Error('Disconnect the previous Nintendo account first')
}

// The primary key (player, played) serves the first date, newest days and month ranges.
const firstDay = '(SELECT min(played)::text FROM play_days WHERE player=$1)'
const recentDays = 'SELECT played, activity FROM play_days WHERE player=$1 ORDER BY played DESC LIMIT 30'

export async function historyFor(db: Database, id: string): Promise<Activity[]> {
  const { rows } = await db.query(recentDays, [id])
  return rows.flatMap((row) => row.activity as Activity[])
}

// The Store's own daily records always win, regardless of sync/import order.
export async function addCalendarDays(db: Database, id: string, days: Record<string, Activity[]>) {
  const { rows } = await db.query(
    `INSERT INTO play_days(player,played,activity)
     SELECT p.id, d.key::date, d.value FROM players p CROSS JOIN jsonb_each($2::jsonb) d
     WHERE p.id=$1
     ON CONFLICT (player,played) DO NOTHING
     RETURNING played::text AS date`,
    [id, JSON.stringify(days)]
  )
  return { added: rows.length, first: rows.map((row) => String(row.date)).sort()[0] ?? null }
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

export async function sync(
  db: Database,
  id: string,
  fetchGames = pull,
  includeActivity = true
): Promise<Library> {
  const minutes = windowMinutes()
  async function current() {
    const { rows } = await db.query(
      `SELECT games, synced, updated, reconnect, profile,
      CASE WHEN $3 THEN ${firstDay} END AS first,
      CASE WHEN $3 THEN (
        SELECT json_agg(activity ORDER BY played DESC) FROM (${recentDays}) recent
      ) END AS days,
      (SELECT json_build_object('state',CASE WHEN h.lease_until>now() THEN 'syncing'
        WHEN h.due<=now() THEN 'pending' ELSE h.state END,
        'months',jsonb_array_length(h.completed),'synced',h.synced)
       FROM extended_history h WHERE h.player=$1) AS extended,
      COALESCE(lease_until > now(), false) AS busy, retry_after IS NOT NULL AS failed,
      (profile IS NULL OR synced IS NULL OR synced <= now() - $2 * interval '1 minute')
        AND (retry_after IS NULL OR retry_after <= now()) AS due
      FROM players WHERE id=$1`,
      [id, minutes, includeActivity]
    )
    const row = rows[0]
    if (!row)
      return {
        due: false,
        library: {
          state: 'unlinked',
          games: [],
          synced: null,
          updated: null,
          windowMinutes: minutes
        } as Library
      }
    const profile = row.profile as PlayerProfile | null
    const library: Library = {
      extended: (row.extended || undefined) as Library['extended'],
      name: profile?.name || undefined,
      avatar: profile?.avatar ?? null,
      games: row.games as Game[],
      calendarFirst: row.first as string | null,
      activity: (row.days as Activity[][] | null)?.flat() ?? [],
      synced: row.synced ? new Date(String(row.synced)).toISOString() : null,
      updated: row.updated ? new Date(String(row.updated)).toISOString() : null,
      windowMinutes: minutes,
      state: row.reconnect ? 'reconnect' : row.busy ? 'syncing' : row.failed ? 'failed' : 'ready'
    }
    return { library, due: row.due && !row.busy && !row.reconnect }
  }
  const snapshot = await current()
  if (!snapshot.due) return snapshot.library

  const lease = randomUUID()
  const { rows } = await db.query(
    `UPDATE players SET lease=$3, lease_until=now()+interval '60 seconds'
    WHERE id=$1 AND NOT reconnect AND (profile IS NULL OR synced IS NULL OR synced <= now() - $2 * interval '1 minute')
      AND (lease_until IS NULL OR lease_until <= now())
      AND (retry_after IS NULL OR retry_after <= now())
    RETURNING credential`,
    [id, minutes, lease]
  )
  if (!rows.length) return (await current()).library

  try {
    const result = await fetchGames(unseal(String(rows[0]!.credential), id))
    const { games, daily, updated } = result
    const profile = 'profile' in result ? result.profile : null
    // Persist Nintendo's own day buckets atomically with the snapshot. A replaced
    // lease (including a reconnect) cannot commit any part of the old response.
    await db.query(
      `WITH saved AS (
      UPDATE players SET games=$3::jsonb, updated=$4, synced=now(),
        profile=COALESCE($6::jsonb, profile, '{}'::jsonb),
        lease=NULL, lease_until=NULL, retry_after=NULL
      WHERE id=$1 AND lease=$2 RETURNING id
    ) INSERT INTO play_days(player,played,activity)
      SELECT saved.id, d.key::date, d.value FROM saved CROSS JOIN jsonb_each($5::jsonb) d
      ON CONFLICT (player,played) DO UPDATE SET activity=excluded.activity, extension=NULL`,
      [
        id,
        lease,
        JSON.stringify(games),
        updated,
        JSON.stringify(daily),
        profile ? JSON.stringify(profile) : null
      ]
    )
  } catch (err) {
    await db.query(
      `UPDATE players SET lease=NULL, lease_until=NULL, reconnect=$3,
      retry_after=now()+interval '15 minutes' WHERE id=$1 AND lease=$2`,
      [id, lease, err instanceof SignInRequired]
    )
  }
  return (await current()).library
}

export async function scheduled(db: Database, fetchGames = pull) {
  await db.query('DELETE FROM history_setup WHERE expires <= now()')
  const stop = Date.now() + 225_000
  const result = { checked: 0, failed: 0, reconnect: 0, remaining: false }
  while (Date.now() < stop) {
    const { rows } = await db.query(
      `SELECT id, false AS history, synced AS priority FROM players WHERE NOT reconnect
      AND (synced IS NULL OR synced <= now()-$1 * interval '1 minute')
      AND (lease_until IS NULL OR lease_until<=now()) AND (retry_after IS NULL OR retry_after<=now())
      UNION ALL
      SELECT player, true, due FROM extended_history WHERE due<=now()
      AND (lease_until IS NULL OR lease_until<=now())
      ORDER BY priority NULLS FIRST, id LIMIT 4`,
      [windowMinutes()]
    )
    if (!rows.length) return result
    await Promise.all(
      rows.map(async (row) => {
        const { state } = row.history
          ? await syncHistory(db, String(row.id), windowMinutes())
          : await sync(db, String(row.id), fetchGames, false)
        result.checked++
        if (state === 'failed' || state === 'reconnect') result[state]++
      })
    )
  }
  return { ...result, remaining: true }
}
