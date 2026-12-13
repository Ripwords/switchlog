import { randomUUID } from 'node:crypto'
import type { Database } from './store.ts'
import { digest, seal, unseal } from './vault.ts'
import { monthlyDays, recentDays, reportClient, type Connection } from './reports.ts'
import { SignInRequired } from './nintendo.ts'
import type { Activity } from '../../shared/library.ts'

export async function extendedSchema(db: Database) {
  await db.query(`CREATE TABLE IF NOT EXISTS history_setup (
    player text PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    nonce text NOT NULL, payload text NOT NULL, expires timestamptz NOT NULL
  )`)
  await db.query(`CREATE TABLE IF NOT EXISTS extended_history (
    player text PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    credential text NOT NULL, selection text UNIQUE NOT NULL,
    completed jsonb NOT NULL DEFAULT '[]', synced timestamptz,
    state text NOT NULL DEFAULT 'pending', due timestamptz DEFAULT now(),
    lease uuid, lease_until timestamptz, manual_after timestamptz
  )`)
  await db.query(
    'ALTER TABLE play_days ADD COLUMN IF NOT EXISTS extension text REFERENCES extended_history(player) ON DELETE CASCADE'
  )
  // Cascading a disconnect only needs to find days owned by that history connection.
  await db.query(`CREATE INDEX IF NOT EXISTS play_days_extension_idx
    ON play_days (extension) WHERE extension IS NOT NULL`)
}

export async function connectHistory(db: Database, id: string, connection: Connection) {
  const secret = seal(JSON.stringify(connection), 'history:' + id)
  const selection = digest(JSON.stringify([connection.device, connection.profile]))
  const { rows } = await db.query(
    `INSERT INTO extended_history (player,credential,selection) VALUES ($1,$2,$3)
    ON CONFLICT (player) DO UPDATE SET credential=excluded.credential, lease=NULL,
      lease_until=NULL, state='pending', due=now()
    WHERE extended_history.selection=excluded.selection RETURNING player`,
    [id, secret, selection]
  )
  if (!rows.length) throw Error('Disconnect the previous profile first')
}

export async function syncHistory(
  db: Database,
  id: string,
  minutes: number,
  month?: string,
  request = fetch
) {
  const lease = randomUUID()
  // Allow six consecutive checks, replenishing one every ten seconds.
  // Reserve capacity atomically with the lease, including across serverless instances.
  const burstWindow = '50 seconds'
  const { rows } = await db.query(
    `UPDATE extended_history SET lease=$2,lease_until=now()+interval '60 seconds',
      manual_after=CASE WHEN $3 THEN GREATEST(now(),manual_after)+interval '10 seconds' ELSE manual_after END
    WHERE player=$1 AND state!='reconnect' AND (lease_until IS NULL OR lease_until<=now())
      AND (CASE WHEN $3 THEN (manual_after IS NULL OR manual_after<=now()+$4::interval) ELSE due<=now() END)
    RETURNING credential,completed`,
    [id, lease, !!month, burstWindow]
  )
  if (!rows.length) {
    const {
      rows: [history]
    } = await db.query(
      `SELECT state, lease_until>now() AS active,
        ceil(extract(epoch FROM manual_after-now()-$2::interval))::int AS wait_seconds
        FROM extended_history WHERE player=$1`,
      [id, burstWindow]
    )
    const empty = { saved: 0, found: false }
    if (!history) return { ...empty, state: 'disconnected' }
    if (history.state === 'reconnect') return { ...empty, state: 'reconnect' }
    if (history.active) return { ...empty, state: 'busy' }
    if (!month) return { ...empty, state: 'not_due' }
    return { ...empty, state: 'limited', retryAfter: Math.max(1, Number(history.wait_seconds)) }
  }
  try {
    const { session, device, profile } = JSON.parse(
      unseal(String(rows[0]!.credential), 'history:' + id)
    ) as Connection
    const api = await reportClient(session, request)
    const done = new Set(rows[0]!.completed as string[])
    let pending = false
    let days: Record<string, Activity[]> = {}
    let found = false
    if (month) {
      const report = await api.monthly(device, month)
      if (report) days = monthlyDays(report, profile, month)
      found = !!Object.keys(days).length
    } else {
      const [daily, catalog] = await Promise.all([api.daily(device), api.catalog(device)])
      days = recentDays(daily, profile)
      const todo = catalog.months.filter((m) => !done.has(m))
      // Bound each invocation. Persist the cursor with the dates so another visit or cron can resume.
      const batch = todo.slice(0, 3)
      for (const value of batch) {
        const report = await api.monthly(device, value)
        if (!report) throw Error('Listed report unavailable')
        Object.assign(days, monthlyDays(report, profile, value))
        done.add(value)
      }
      pending = todo.length > batch.length
    }
    const state = pending ? 'pending' : 'ready'
    const saved = await db.query(
      `WITH owner AS (
        UPDATE extended_history SET lease=NULL, lease_until=NULL,completed=$3::jsonb,
          state=CASE WHEN $6 THEN state ELSE $4 END,
          due=CASE WHEN $6 THEN due WHEN $4='pending' THEN now() ELSE now()+$5 * interval '1 minute' END,
          synced=CASE WHEN $6 THEN synced ELSE now() END
        WHERE player=$1 AND lease=$2 RETURNING player
      ) INSERT INTO play_days(player,played,activity,extension)
        SELECT owner.player,j.key::date,j.value,owner.player FROM owner CROSS JOIN jsonb_each($7::jsonb) j
        ON CONFLICT (player,played) DO UPDATE SET activity=excluded.activity
        WHERE play_days.extension=excluded.extension RETURNING played`,
      [id, lease, JSON.stringify([...done]), state, minutes, !!month, JSON.stringify(days)]
    )
    return { state, saved: saved.rows.length, found }
  } catch (error) {
    const reconnect = error instanceof SignInRequired
    const state = reconnect ? 'reconnect' : 'failed'
    await db.query(
      `UPDATE extended_history SET lease=NULL,lease_until=NULL,
      state=CASE WHEN $4 AND NOT $3 THEN state ELSE $5 END,
      due=CASE WHEN $3 THEN NULL WHEN $4 THEN due ELSE now()+interval '15 minutes' END
      WHERE player=$1 AND lease=$2`,
      [id, lease, reconnect, !!month, state]
    )
    return { state, saved: 0, found: false }
  }
}
