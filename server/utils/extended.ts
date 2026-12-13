import { randomUUID } from 'node:crypto'
import type { Database } from './store.ts'
import { digest, seal, unseal } from './vault.ts'
import { monthlyDays, recentDays, reportClient, todayGames, type Connection } from './reports.ts'
import { calendarDate, monthOffset } from '../../shared/calendar.ts'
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
  await db.query('ALTER TABLE extended_history ADD COLUMN IF NOT EXISTS today_activity jsonb')
  await db.query(`ALTER TABLE extended_history ADD COLUMN IF NOT EXISTS unlisted jsonb NOT NULL DEFAULT '[]'`)
  await db.query(
    'ALTER TABLE play_days ADD COLUMN IF NOT EXISTS extension text REFERENCES extended_history(player) ON DELETE CASCADE'
  )
  await db.query('CREATE INDEX IF NOT EXISTS history_setup_expiry_idx ON history_setup (expires)')
  await db.query(`CREATE INDEX IF NOT EXISTS extended_history_due_idx
    ON extended_history (due, player) WHERE due IS NOT NULL AND state!='reconnect'`)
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
      lease_until=NULL, state='pending', due=now(), today_activity=NULL
    WHERE extended_history.selection=excluded.selection RETURNING player`,
    [id, secret, selection]
  )
  if (!rows.length) throw Error('Disconnect the previous profile first')
}

export interface HistoryProgress {
  completed: string[]
  unlisted: string[]
  firstPlayed: string | null
}

// Include the same bounds in visit, manual refresh and cron claims without loading the entire library.
export const historyProgress = `jsonb_build_object(
  'completed',h.completed,'unlisted',h.unlisted,
  'firstPlayed',(SELECT min(game->>'first') FROM players p CROSS JOIN jsonb_array_elements(p.games) game
    WHERE p.id=h.player)
) AS progress`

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
    `WITH target AS (
      SELECT player,state,lease_until,manual_after,due FROM extended_history WHERE player=$1 FOR UPDATE
    ), claimed AS (
      UPDATE extended_history h SET lease=$2,lease_until=now()+interval '60 seconds',
        manual_after=CASE WHEN $3 THEN GREATEST(now(),t.manual_after)+interval '10 seconds' ELSE t.manual_after END
      FROM target t WHERE h.player=t.player AND t.state!='reconnect'
        AND (t.lease_until IS NULL OR t.lease_until<=now())
        AND (CASE WHEN $3 THEN (t.manual_after IS NULL OR t.manual_after<=now()+$4::interval) ELSE t.due<=now() END)
      RETURNING h.credential,${historyProgress}
    )
    SELECT c.credential,c.progress,t.state,t.lease_until>now() AS active,
      ceil(extract(epoch FROM t.manual_after-now()-$4::interval))::int AS wait_seconds
    FROM target t LEFT JOIN claimed c ON true`,
    [id, lease, !!month, burstWindow]
  )
  const history = rows[0]
  if (!history?.credential) {
    const empty = { saved: 0, found: false }
    if (!history) return { ...empty, state: 'disconnected' }
    if (history.state === 'reconnect') return { ...empty, state: 'reconnect' }
    if (history.active) return { ...empty, state: 'busy' }
    if (!month) return { ...empty, state: 'not_due' }
    return { ...empty, state: 'limited', retryAfter: Math.max(1, Number(history.wait_seconds)) }
  }
  const result = await fetchHistory(id, String(history.credential), history.progress as HistoryProgress, {
    month,
    request
  })
  const saved = await saveHistories(db, lease, minutes, [result], !!month)
  return { state: result.state, saved, found: result.found }
}

function reportBatch(listed: string[], progress: HistoryProgress, current: string, recorded?: string[]) {
  const limit = 3
  const known = [...listed, ...progress.completed].filter((m) => m < current)
  if (progress.firstPlayed) {
    const first = calendarDate(Date.parse(progress.firstPlayed)).slice(0, 7)
    if (first < current) known.push(first, monthOffset(current, -1))
  }
  known.sort()
  const oldest = known[0]
  const latest = known.at(-1)

  // Nintendo can serve reports omitted from the catalog. Check listed reports first,
  // then fill gaps back to the earliest known play, skipping previously empty lookups.
  const candidates = new Set(listed)
  const empty = new Set(progress.unlisted)
  if (oldest && latest) {
    for (let m = latest; m >= oldest && m >= '2017-03'; m = monthOffset(m, -1)) {
      if (!empty.has(m)) candidates.add(m)
    }
  }
  for (const m of progress.completed) candidates.delete(m)
  const eligible = (m: string) => m >= '2017-03' && m < current
  const todo = [...candidates].filter(eligible)
  const batch = todo.slice(0, limit)

  // Explicit refreshes alternate between unlisted gaps and checked reports with
  // no saved days. Retrying blanks must never trigger another automatic batch.
  if (recorded && batch.length < limit) {
    const skip = new Set([...recorded, ...batch])
    const blank = (m: string) => eligible(m) && !skip.has(m)
    const gaps = progress.unlisted.filter(blank)
    const checked = progress.completed.filter(blank)
    while (batch.length < limit && (gaps.length || checked.length)) {
      if (gaps.length) batch.push(gaps.shift()!)
      if (checked.length && batch.length < limit) batch.push(checked.shift()!)
    }
  }
  return { batch, pending: todo.length > limit }
}

export async function fetchHistory(
  id: string,
  credential: string,
  progress: HistoryProgress,
  { month, request = fetch, recorded }: { month?: string; request?: typeof fetch; recorded?: string[] } = {}
) {
  try {
    const { session, device, profile } = JSON.parse(unseal(credential, 'history:' + id)) as Connection
    const api = await reportClient(session, request)
    const done = new Set(progress.completed)
    const unlisted = new Set(progress.unlisted)
    let pending = false
    let days: Record<string, Activity[]> = {}
    let today: Activity[] | undefined
    let found = false
    if (month) {
      const report = await api.monthly(device, month)
      if (report) days = monthlyDays(report, profile, month)
      found = !!Object.keys(days).length
    } else {
      const [daily, catalog] = await Promise.all([api.daily(device), api.catalog(device)])
      days = recentDays(daily, profile)
      const date = calendarDate()
      today = todayGames(daily, profile, date, days)
      const plan = reportBatch(catalog.months, progress, date.slice(0, 7), recorded)
      pending = plan.pending
      for (const value of plan.batch) {
        const report = await api.monthly(device, value)
        const listed = catalog.months.includes(value)
        if (!report && listed && !done.has(value)) throw Error('Listed report unavailable')
        const records = report && monthlyDays(report, profile, value)
        if (records) Object.assign(days, records)
        // Move empty results to the back so the next pull reaches other gaps.
        const checked = listed || done.has(value) || (records && Object.keys(records).length)
        unlisted.delete(value)
        done.delete(value)
        if (checked) done.add(value)
        else unlisted.add(value)
      }
    }
    const state = pending ? 'pending' : 'ready'
    return { id, state, completed: [...done], unlisted: [...unlisted], days, today, found }
  } catch (error) {
    return { id, state: error instanceof SignInRequired ? 'reconnect' : 'failed', found: false }
  }
}

// Only the current lease can advance a cursor or write its dates. Manual lookups
// share the lease but leave the scheduled cursor and retry window alone.
export async function saveHistories(
  db: Database,
  lease: string,
  minutes: number,
  results: Awaited<ReturnType<typeof fetchHistory>>[],
  manual = false
) {
  const { rows } = await db.query(
    `WITH owner AS (
      UPDATE extended_history h SET lease=NULL, lease_until=NULL,
        today_activity=CASE WHEN $4 THEN h.today_activity ELSE i.today END,
        completed=coalesce(i.completed,h.completed),
        unlisted=coalesce(i.unlisted,h.unlisted),
        state=CASE WHEN $4 AND i.state!='reconnect' THEN h.state ELSE i.state END,
        due=CASE WHEN i.state='reconnect' THEN NULL WHEN $4 THEN h.due
          WHEN i.state='failed' THEN now()+interval '15 minutes'
          WHEN i.state='pending' THEN now() ELSE now()+$3 * interval '1 minute' END,
        synced=CASE WHEN $4 OR i.state IN ('failed','reconnect') THEN h.synced ELSE now() END
      FROM jsonb_to_recordset($2::jsonb) AS i(
        id text,state text,completed jsonb,unlisted jsonb,days jsonb,today jsonb
      )
      WHERE h.player=i.id AND h.lease=$1 RETURNING h.player,i.days
    ), written AS (
      INSERT INTO play_days(player,played,activity,extension)
      SELECT owner.player,j.key::date,j.value,owner.player FROM owner CROSS JOIN jsonb_each(owner.days) j
      ON CONFLICT (player,played) DO UPDATE SET activity=excluded.activity
      WHERE play_days.extension=excluded.extension AND play_days.activity IS DISTINCT FROM excluded.activity
      RETURNING 1
    ) SELECT count(*)::int AS saved FROM written`,
    [lease, JSON.stringify(results), minutes, manual]
  )
  return Number(rows[0]!.saved)
}
