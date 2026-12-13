import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  addCalendarDays,
  calendarFor,
  initialize,
  sync,
  linkPlayer,
  scheduled,
  historyFor,
  pooledUrl
} from '../server/utils/store.ts'
import { SignInRequired } from '../server/utils/nintendo.ts'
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
  for (const { sql, params } of queries) {
    const plan = await db.query('EXPLAIN ' + sql, params)
    assert.match(JSON.stringify(plan.rows), /play_days_pkey/)
  }
  const indexes = await db.query("SELECT indexname FROM pg_indexes WHERE tablename='play_days'")
  assert.ok(indexes.rows.some((row) => row.indexname === 'play_days_extension_idx'))
})
