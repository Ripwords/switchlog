import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  addCalendarDays,
  calendarFor,
  initialize,
  sync,
  linkPlayer,
  manualSync,
  scheduled,
  historyFor,
  pooledUrl
} from '../server/utils/store.ts'
import { SignInRequired } from '../server/utils/nintendo.ts'
import { connectHistory } from '../server/utils/extended.ts'
import { unseal } from '../server/utils/vault.ts'
import { PGlite } from '@electric-sql/pglite'

process.env.SWITCHLOG_KEY = randomBytes(32).toString('hex')
test('Neon direct and pooled URLs converge without changing database or credentials', () => {
  const direct =
    'postgresql://alice:p%40ss@ep-demo.ap-southeast-1.aws.neon.tech/games?channel_binding=require'
  const pooled = new URL(pooledUrl(direct))
  assert.equal(pooled.hostname, 'ep-demo-pooler.ap-southeast-1.aws.neon.tech')
  assert.equal(pooled.password, 'p%40ss')
  assert.equal(pooled.pathname, '/games')
  assert.equal(pooled.searchParams.get('channel_binding'), 'require')
  assert.equal(pooled.searchParams.get('sslmode'), 'verify-full')
  assert.equal(pooledUrl(pooled.href), pooled.href)
  assert.equal(pooledUrl('postgresql://localhost/games'), 'postgresql://localhost/games')
})
async function setup() {
  const db = new PGlite()
  await db.exec('CREATE TABLE "user" (id text PRIMARY KEY); INSERT INTO "user" VALUES (1),(2),(3)')
  await initialize(db)
  await linkPlayer(db, '1', 'alice', 'private-one')
  return db
}

function sample(title: string, minutes = 25) {
  return {
    games: [{ title, id: '1', minutes, platform: 'Switch', days: 1, first: null, played: null, image: null }],
    daily: { '2026-01-01': [{ title, minutes, date: '2026-01-01' }] },
    updated: null
  }
}

test('Postgres lease, rolling window, daily corrections, failure backoff and recovery', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  let count = 0
  let minutes = 25
  const source = async () => {
    count++
    return sample('Lake', minutes)
  }
  const expire = () => db.query("UPDATE players SET synced=now()-interval '2 days'")
  const first = await Promise.all(Array.from({ length: 7 }, () => sync(db, '1', source)))
  assert.equal(count, 1)
  assert.ok(first.some((x) => x.state === 'ready'))
  assert.equal((await sync(db, '1', source)).games[0]!.minutes, 25)
  assert.equal(count, 1)
  await expire()
  await sync(db, '1', source)
  assert.equal(count, 2)
  assert.equal((await historyFor(db, '1')).length, 1)
  await expire()
  const failed = await sync(db, '1', async () => {
    throw Error('offline')
  })
  assert.equal(failed.state, 'failed')
  assert.equal(failed.games[0]!.minutes, 25)
  await sync(db, '1', source)
  assert.equal(count, 2)
  await db.query(
    "UPDATE players SET retry_after=now()-interval '1 minute', lease_until=now()-interval '1 minute'"
  )
  minutes = 65
  assert.equal((await sync(db, '1', source)).games[0]!.minutes, 65)
  assert.deepEqual(await historyFor(db, '1'), [{ minutes, date: '2026-01-01', title: 'Lake' }])
})

test('players have separate libraries, credentials, refresh windows and history', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  await assert.rejects(linkPlayer(db, '2', 'alice', 'stolen'))
  await assert.rejects(linkPlayer(db, '1', 'other', 'replacement'))
  await linkPlayer(db, '2', 'bob', 'private-two')
  const encrypted = String(
    (await db.query('SELECT credential FROM players WHERE id=$1', ['1'])).rows[0]!.credential
  )
  assert.ok(!encrypted.includes('private-one'))
  assert.throws(() => unseal(encrypted, '2'))
  assert.equal((await sync(db, '3')).state, 'unlinked')
  const pull = async (key: string) => sample(key === 'private-one' ? 'First' : 'Second')
  await sync(db, '1', pull)
  assert.equal((await scheduled(db, pull)).checked, 1)
  assert.equal((await scheduled(db, pull)).checked, 0)
  assert.equal((await historyFor(db, '1'))[0]!.title, 'First')
  assert.equal((await historyFor(db, '2'))[0]!.title, 'Second')
  await db.query("UPDATE players SET synced=null WHERE id='2'")
  const revoked = async () => {
    throw new SignInRequired()
  }
  assert.equal((await scheduled(db, revoked)).reconnect, 1)
  assert.equal((await sync(db, '2', pull)).state, 'reconnect')
  await linkPlayer(db, '2', 'bob', 'private-two')
  assert.equal((await sync(db, '2', pull)).state, 'ready')
  await db.query("DELETE FROM players WHERE id='1'")
  assert.deepEqual(await historyFor(db, '1'), [])
  assert.equal((await historyFor(db, '2')).length, 1)
})

test('existing accounts refresh their profile once and retain it on partial updates', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  await db.exec('UPDATE players SET synced=now()')
  const profile = { name: 'Nintendo nickname', avatar: 'https://cdn.nintendo.net/icon' }
  const result = await sync(db, '1', async () => ({ ...sample('Lake'), profile }))
  assert.equal(result.avatar, profile.avatar)
  assert.equal(result.name, profile.name)
  await db.exec('UPDATE players SET synced=null')
  const next = await sync(db, '1', async () => sample('Lake', 51))
  assert.equal(next.games[0]?.minutes, 51)
  assert.equal(next.avatar, profile.avatar)
})

test('monthly calendar includes archived days beyond the latest 30, scoped to the player', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  await db.exec(`INSERT INTO play_days(player, played, activity)
    SELECT '1', d::date, jsonb_build_array(jsonb_build_object('title','Lake','date',d::date,'minutes',5))
    FROM generate_series('2025-12-01'::date,'2026-01-31'::date,'1 day'::interval) d`)
  assert.equal((await historyFor(db, '1')).length, 30)
  const old = await calendarFor(db, '1', '2025-12')
  assert.equal(old.first, '2025-12-01')
  assert.equal(old.activity.length, 31)
  assert.equal(old.activity[0]?.date, '2025-12-31')
  assert.deepEqual(await calendarFor(db, '2', '2025-12'), { first: null, activity: [] })
  assert.deepEqual(await calendarFor(db, '1', '2025-09'), { first: '2025-12-01', activity: [] })
})

test('a new Store snapshot replaces an imported day without affecting older reports', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  const dates = ['2025-12-31', '2026-01-01']
  const days = Object.fromEntries(
    dates.map((date) => [date, [{ date, title: 'Lake', applicationId: '0100000000000001', minutes: 15 }]])
  )
  assert.equal((await addCalendarDays(db, '1', days)).added, 2)
  await sync(db, '1', async () => sample('Lake', 35))
  assert.deepEqual(
    (await historyFor(db, '1')).map((a) => a.minutes),
    [35, 15]
  )
  assert.equal((await addCalendarDays(db, '1', days)).added, 0)
})

test('Extended History streaks span saved calendar pages and stay scoped to one player', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  t.mock.method(Date, 'now', () => Date.parse('2026-01-01T16:01:00Z'))
  await linkPlayer(db, '2', 'bob', 'private-two')
  await connectHistory(db, '1', { session: 'private', device: 'console', profile: 'personal' })
  await db.exec("UPDATE players SET synced=now(), profile='{}'")
  assert.equal((await sync(db, '1')).extended?.streaks, null)
  await db.exec(`INSERT INTO play_days(player, played, activity, extension)
    SELECT '1', d::date, jsonb_build_array(
      jsonb_build_object('date',d::date,'title','Lake','minutes',1),
      jsonb_build_object('date',d::date,'title','Hill','minutes',5)), '1'
    FROM generate_series('2024-02-01'::date,'2024-03-05'::date,interval '1 day') d`)
  const record = { first: '2024-02-01', last: '2024-03-05', days: 34 }
  const archive = await sync(db, '1')
  assert.equal(archive.activity?.length, 60)
  assert.deepEqual(archive.extended?.streaks, { latest: record, longest: record })
  const day = (date: string) => [{ date, title: 'Lake', minutes: 1 }]
  await addCalendarDays(db, '2', { '2025-12-30': day('2025-12-30') })
  await addCalendarDays(db, '1', {
    '2025-12-31': day('2025-12-31'),
    '2026-01-02': day('2026-01-02'),
    '2026-01-03': day('2026-01-03')
  })
  assert.equal((await sync(db, '2')).extended, undefined)
  assert.deepEqual((await sync(db, '1')).extended?.streaks?.latest, {
    first: '2026-01-02',
    last: '2026-01-02',
    days: 1
  })
  await addCalendarDays(db, '1', { '2026-01-01': day('2026-01-01') })
  assert.deepEqual((await sync(db, '1')).extended?.streaks, {
    latest: { first: '2025-12-31', last: '2026-01-02', days: 3 },
    longest: record
  })
  await db.exec('DELETE FROM extended_history')
  assert.equal((await sync(db, '1')).extended, undefined)
})

test('large calendar pages and dashboard snapshots each use one indexed query', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  await initialize(db)
  await db.exec(`UPDATE players SET synced=now(), profile='{}', games='[{"title":"Lake"}]';
    INSERT INTO play_days(player,played,activity)
    SELECT '1', d::date, jsonb_build_array(
      jsonb_build_object('title','Forest','date',d::date,'minutes',15),
      jsonb_build_object('title','Lake','date',d::date,'minutes',30))
    FROM generate_series('2020-01-01'::date,'2026-02-01'::date,interval '1 day') d;
    ANALYZE play_days`)
  const queries: { sql: string; params?: unknown[] }[] = []
  const counted = {
    async query(sql: string, params?: unknown[]) {
      queries.push({ sql, params })
      return db.query<Record<string, unknown>>(sql, params)
    }
  }
  const snapshot = await sync(counted, '1')
  assert.equal(queries.length, 1)
  assert.equal(snapshot.calendarFirst, '2020-01-01')
  assert.equal(snapshot.activity?.length, 60)
  assert.equal(snapshot.activity?.at(-1)?.date, '2026-01-03')
  const january = await calendarFor(counted, '1', '2026-01')
  assert.equal(queries.length, 2)
  assert.equal(january.activity.length, 62)
  assert.equal(january.activity[0]?.date, '2026-01-31')
  assert.equal(january.activity.at(-1)?.date, '2026-01-01')
  const february = await calendarFor(counted, '1', '2024-02')
  assert.equal(queries.length, 3)
  assert.equal(february.activity.length, 58)
  assert.equal(february.activity[0]?.date, '2024-02-29')
  const earlier = await historyFor(counted, '1', snapshot.activity?.at(-1)?.date)
  assert.equal(queries.length, 4)
  assert.equal(earlier.length, 60)
  assert.equal(earlier[0]?.date, '2026-01-02')
  assert.equal(earlier.at(-1)?.date, '2025-12-04')
  assert.deepEqual(await historyFor(db, '2', '2026-01-03'), [])
  for (const { sql, params } of queries) {
    const plan = await db.query('EXPLAIN ' + sql, params)
    assert.match(JSON.stringify(plan.rows), /play_days_pkey/)
  }
  const indexes = await db.query("SELECT indexname FROM pg_indexes WHERE tablename='play_days'")
  assert.ok(indexes.rows.some((row) => row.indexname === 'play_days_extension_idx'))
})

test('cron selects indexed queues and batches successes, retries and revoked sessions', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  await db.exec(`INSERT INTO "user" SELECT i::text FROM generate_series(4,4000) i;
    INSERT INTO players(id,nintendo,credential,synced)
      SELECT id,id,'unused',now() FROM "user" WHERE id::int>4;
    INSERT INTO extended_history(player,credential,selection,due)
      SELECT id,'unused',id,now()+interval '1 day' FROM players WHERE id::int>4;
    INSERT INTO history_setup(player,payload,nonce,expires)
      SELECT id,'unused',id,now()+interval '5 minutes' FROM players WHERE id::int>4;
    UPDATE history_setup SET expires=now() WHERE player='5';
    UPDATE players SET synced=null,lease_until=now()+interval '1 minute' WHERE id='6';
    ANALYZE players; ANALYZE history_setup; ANALYZE extended_history;`)
  for (const id of ['2', '3', '4']) await linkPlayer(db, id, id, id)
  const statements: { sql: string; params?: unknown[] }[] = []
  const counted = {
    async query(sql: string, params?: unknown[]) {
      statements.push({ sql, params })
      return db.query<Record<string, unknown>>(sql, params)
    }
  }
  const pull = async (key: string) => {
    if (key === '3') throw Error('offline')
    if (key === '4') throw new SignInRequired()
    return sample(key)
  }
  assert.deepEqual(await scheduled(counted, pull), { checked: 4, failed: 1, reconnect: 1, remaining: false })
  assert.equal(statements.length, 4, 'one cleanup, one claim, one bulk save, one empty claim')
  assert.deepEqual((await db.query('SELECT player FROM play_days ORDER BY player')).rows, [
    { player: '1' },
    { player: '2' }
  ])
  assert.equal((await db.query("SELECT player FROM history_setup WHERE player='5'")).rows.length, 0)
  const plans = []
  for (const { sql, params } of statements.slice(0, 2)) {
    plans.push(...(await db.query('EXPLAIN ' + sql, params)).rows)
  }
  for (const index of ['history_setup_expiry_idx', 'players_sync_idx', 'extended_history_due_idx'])
    assert.match(JSON.stringify(plans), new RegExp(index))
  statements.length = 0
  assert.equal((await scheduled(counted, pull)).checked, 0)
  assert.equal(statements.length, 2)
})

test('a replaced lease discards both stale games and daily records', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  const snapshot = await sync(db, '1', async () => {
    await linkPlayer(db, '1', 'alice', 'replacement')
    return sample('Stale')
  })
  assert.deepEqual(snapshot.games, [])
  assert.deepEqual(await historyFor(db, '1'), [])
  const current = await sync(db, '1', async (key) => sample(key))
  assert.equal(current.games[0]?.title, 'replacement')
})

test('manual pulls bypass the visit window, share leases and rate limit each player independently', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  await linkPlayer(db, '2', 'bob', 'private-two')
  let pulls = 0
  const source = async () => sample('Lake', ++pulls * 10)
  await sync(db, '1', source)
  const results = await Promise.all(Array.from({ length: 7 }, () => manualSync(db, '1', source)))
  assert.equal(pulls, 2)
  assert.equal(
    results.filter((result) => 'retryAfter' in result && result.retryAfter > 0 && result.retryAfter <= 60)
      .length,
    6
  )
  const refreshed = await sync(db, '1', source)
  assert.equal(refreshed.games[0]?.minutes, 20)
  assert.equal(refreshed.activity?.[0]?.minutes, 20)
  assert.ok(refreshed.manualRetryAfter! > 0)
  assert.equal(pulls, 2)
  await manualSync(db, '2', source)
  assert.equal(pulls, 3)
  assert.equal((await scheduled(db, source)).checked, 0)
  await db.exec(
    "UPDATE players SET manual_after=now()-interval '1 second',lease_until=now()+interval '1 minute' WHERE id='1'"
  )
  const busy = await manualSync(db, '1', source)
  assert.ok('state' in busy && busy.state === 'syncing')
  assert.equal(pulls, 3)
  await db.exec("UPDATE players SET lease_until=null WHERE id='1'")
  const failed = await manualSync(db, '1', async () => {
    throw Error('offline')
  })
  assert.ok('state' in failed && failed.state === 'failed')
  assert.equal(failed.games[0]?.minutes, 20)
  assert.ok('retryAfter' in (await manualSync(db, '1', source)))
  await db.exec("UPDATE players SET manual_after=now()-interval '1 second' WHERE id='1'")
  const recovered = await manualSync(db, '1', source)
  assert.ok('state' in recovered && recovered.state === 'ready')
  assert.equal(recovered.games[0]?.minutes, 40)
  assert.equal((await sync(db, '1', source)).manualRetryAfter! > 0, true)
  assert.equal(pulls, 4)
})

test('recent play highlights the newest game only, using the change from the prior successful pull', async (t) => {
  const db = await setup()
  t.after(() => db.close())
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString()
  const lake = { ...sample('Lake').games[0]!, minutes: 500, played: ago(100) }
  const hill = { ...lake, id: '2', title: 'Hill', minutes: 1000, played: ago(80) }
  const source =
    (...games: (typeof lake)[]) =>
    async () => ({ games, daily: {}, updated: null })
  const initial = await sync(db, '1', source(lake, hill))
  assert.equal(initial.recentPlay, undefined)
  const reset = async () => {
    await db.query(
      "UPDATE players SET synced=now()-interval '70 minutes', manual_after=null, games=$1 WHERE id='1'",
      [JSON.stringify([lake, hill])]
    )
  }
  async function refresh(...games: (typeof lake)[]) {
    await reset()
    const snapshot = await manualSync(db, '1', source(...games))
    assert.ok('games' in snapshot)
    return snapshot.recentPlay
  }
  const long = { ...lake, minutes: 545, played: ago(20) }
  const short = { ...hill, minutes: 1003, played: ago(2) }
  assert.equal(await refresh(long, short), undefined)
  assert.equal(await refresh(long, { ...short, played: long.played }), undefined)
  assert.equal(await refresh({ ...long, minutes: 514 }, hill), undefined)
  assert.equal(await refresh({ ...long, played: ago(90) }, hill), undefined)
  assert.equal(await refresh({ ...long, played: ago(-1) }, hill), undefined)
  assert.equal(await refresh({ ...long, minutes: 490 }, hill), undefined)
  const recent = await refresh(hill, { ...long, minutes: 515 })
  assert.equal(recent?.gameId, '1')
  assert.equal(recent?.minutes, 15)
  assert.ok(recent && Math.abs(recent.expiresAt - Date.now() - 900000) < 5000)
  assert.deepEqual((await sync(db, '1')).recentPlay, recent)
  await db.exec("UPDATE players SET synced=now()-interval '16 minutes'")
  assert.equal((await sync(db, '1')).recentPlay, undefined)
  const newGame = { ...long, id: '3', minutes: 35 }
  assert.equal(await refresh(lake, hill, newGame), undefined)
  assert.equal((await refresh(lake, hill, { ...newGame, first: ago(60) }))?.minutes, 35)
  await reset()
  await db.exec("UPDATE players SET synced=now()-interval '1 day'")
  assert.equal((await scheduled(db, source(hill, long))).checked, 1)
  assert.equal((await sync(db, '1')).recentPlay?.minutes, 45)
})
