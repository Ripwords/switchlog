import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { randomBytes } from 'node:crypto'
import { initialize, linkPlayer, sync, historyFor, manualSync, scheduled } from '../server/utils/store.ts'
import { calendarDate, monthOffset } from '../shared/calendar.ts'
import { connectHistory, syncHistory } from '../server/utils/extended.ts'
import { monthlyDays, recentDays } from '../server/utils/reports.ts'

const profile = { playerId: 'personal' }
const item = { meta: { applicationId: '0100000000000001', title: 'Lake' }, playingTime: 31 }
const day = { date: '2025-12-03', players: [{ profile, playedGames: [item] }] }
test('only completed player records are included and month mismatches fail closed', () => {
  assert.deepEqual(recentDays([{ ...day, result: 'CALCULATING' }], 'personal'), {})
  assert.deepEqual(recentDays([day], 'other'), {})
  assert.equal(recentDays([day], 'personal')[day.date]?.[0]?.minutes, 31)
  assert.throws(() =>
    monthlyDays({ players: [{ profile, summary: { dailyStats: [day] } }] }, 'personal', '2025-11')
  )
})

test('a fresh highlight uses today’s selected player and latest game without replacing Store days', async (t) => {
  process.env.SWITCHLOG_KEY = randomBytes(32).toString('hex')
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('CREATE TABLE "user" (id text PRIMARY KEY); INSERT INTO "user" VALUES (1)')
  await initialize(db)
  await linkPlayer(db, '1', 'na', 'store')
  await connectHistory(db, '1', { session: 'private', device: 'console', profile: 'personal' })
  const date = calendarDate()
  const played = new Date().toISOString()
  const lake = {
    id: 'Switch/' + item.meta.applicationId,
    title: 'Lake',
    minutes: 300,
    platform: 'Switch',
    first: null,
    played,
    days: 7,
    image: null
  }
  const hill = { ...lake, id: 'Switch/0100000000000002', title: 'Hill', played: null }
  const other = { meta: { applicationId: '0100000000000002', title: 'Hill' }, playingTime: 120 }
  let daily = {
    date,
    result: 'CALCULATING',
    players: [
      { profile: { playerId: 'other' }, playedGames: [{ ...item, playingTime: 180 }] },
      { profile, playedGames: [other, item] }
    ]
  }
  const fake: typeof fetch = async (url) => {
    if (String(url).endsWith('/api/token')) return Response.json({ id_token: 'test', access_token: 'test' })
    if (String(url).includes('fetchDailySummaries')) return Response.json({ dailySummaries: [daily] })
    if (String(url).includes('fetchMonthlySummary')) return Response.json({ summary: null })
    return Response.json({ available: [] })
  }
  t.mock.method(globalThis, 'fetch', fake)
  async function refresh(increase: number) {
    await db.query(
      "UPDATE players SET synced=now()-interval '1 hour', manual_after=NULL, games=$1 WHERE id='1'",
      [JSON.stringify([lake, hill])]
    )
    const snapshot = await manualSync(db, '1', async () => ({
      games: [hill, { ...lake, minutes: lake.minutes + increase }],
      daily: { [date]: [{ date, title: 'Lake', minutes: 42, gameId: lake.id }] },
      updated: null
    }))
    assert.ok('games' in snapshot)
    assert.equal(snapshot.extended?.state, 'ready')
    assert.equal(snapshot.activity?.[0]?.minutes, 42)
    return snapshot.recentPlay
  }
  const recent = await refresh(2)
  assert.equal(recent?.basis, 'today')
  assert.equal(recent?.gameId, lake.id)
  assert.equal(recent?.minutes, 31)
  assert.ok(recent.expiresAt <= Date.parse(date + 'T00:00:00+08:00') + 86_400_000)
  await syncHistory(db, '1', 360, '2025-05', fake)
  assert.deepEqual((await sync(db, '1')).recentPlay, recent)
  await db.exec("UPDATE extended_history SET synced=now()-interval '20 minutes'")
  assert.equal((await sync(db, '1')).recentPlay, undefined)

  daily = { date, result: 'DONE', players: [{ profile, playedGames: [other, { ...item, playingTime: 15 }] }] }
  assert.equal((await refresh(2))?.minutes, 15)
  daily.players[0]!.playedGames = [other, { ...item, playingTime: 14 }]
  assert.equal(await refresh(60), undefined)
  daily.players[0]!.playedGames = [other]
  assert.equal(await refresh(60), undefined)
  daily = { ...daily, date: '2025-12-03', players: day.players }
  assert.equal(await refresh(60), undefined)
  await db.exec('DELETE FROM extended_history')
  const fallback = (await sync(db, '1')).recentPlay
  assert.equal(fallback?.basis, 'sinceSync')
  assert.equal(fallback?.minutes, 60)
})
test('a failed sync backs off, an expired session prompts reconnection, and Store dates survive disconnect', async (t) => {
  process.env.SWITCHLOG_KEY = randomBytes(32).toString('hex')
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('CREATE TABLE "user" (id text PRIMARY KEY); INSERT INTO "user" VALUES (1)')
  await initialize(db)
  await linkPlayer(db, '1', 'na', 'store')
  const identity = { session: 'private', device: 'console', profile: 'personal' }
  await connectHistory(db, '1', identity)
  const offline = async () => new Response(null, { status: 503 })
  const expired = async () => new Response(null, { status: 401 })
  assert.equal((await syncHistory(db, '1', 360, undefined, offline)).state, 'failed')
  assert.equal((await syncHistory(db, '1', 360, undefined, expired)).state, 'not_due')
  await db.query('UPDATE extended_history SET due=now()')
  assert.equal((await syncHistory(db, '1', 360, undefined, expired)).state, 'reconnect')
  assert.equal((await syncHistory(db, '1', 360, '2025-05', offline)).state, 'reconnect')
  await connectHistory(db, '1', identity)
  const fake: typeof fetch = async (url) => {
    if (String(url).endsWith('/api/token')) return Response.json({ id_token: 'test', access_token: 'test' })
    if (String(url).includes('fetchDailySummaries')) return Response.json({ dailySummaries: [day] })
    return Response.json({ available: [] })
  }
  const results = await Promise.all([1, 2].map(() => syncHistory(db, '1', 360, undefined, fake)))
  assert.equal(results.filter((r) => r.saved === 1).length, 1)
  await sync(db, '1', async () => ({
    games: [],
    daily: { [day.date]: [{ date: day.date, title: 'Lake', minutes: 55 }] },
    updated: null
  }))
  await db.query('DELETE FROM extended_history')
  assert.equal((await syncHistory(db, '1', 360, '2025-05', offline)).state, 'disconnected')
  assert.equal((await historyFor(db, '1'))[0]?.minutes, 55)
})

test('empty monthly reports release the lease and allow immediate further checks', async (t) => {
  process.env.SWITCHLOG_KEY = randomBytes(32).toString('hex')
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('CREATE TABLE "user" (id text PRIMARY KEY); INSERT INTO "user" VALUES (1)')
  await initialize(db)
  await linkPlayer(db, '1', 'na', 'store')
  await connectHistory(db, '1', { session: 'private', device: 'console', profile: 'personal' })
  const calls: string[] = []
  const fake: typeof fetch = async (url) => {
    if (String(url).endsWith('/api/token')) return Response.json({ id_token: 'test', access_token: 'test' })
    const month = new URL(String(url)).searchParams.get('month')!
    calls.push(month)
    if (month === '05') return Response.json({ summary: null })
    if (month === '06') return new Response(null, { status: 404 })
    if (month === '07') return new Response(null, { status: 204 })
    if (month === '08') return Response.json({ summary: { players: [] } })
    if (month === '09') return new Response(null, { status: 503 })
    const games = { [item.meta.applicationId]: { totalTime: 31 } }
    return Response.json({
      summary: { players: [{ profile, summary: { dailyStats: [{ date: day.date, games }] } }] }
    })
  }
  const check = (month: string) => syncHistory(db, '1', 360, '2025-' + month, fake)
  await db.query("UPDATE extended_history SET lease_until=now()+interval '60 seconds'")
  assert.equal((await check('05')).state, 'busy')
  await db.query("UPDATE extended_history SET lease_until=now()-interval '1 second'")
  for (const month of ['05', '06', '07', '08']) {
    assert.deepEqual(await check(month), { state: 'ready', found: false, saved: 0 })
    const { rows } = await db.query('SELECT lease,lease_until FROM extended_history')
    assert.deepEqual(rows, [{ lease: null, lease_until: null }])
  }
  assert.equal((await check('09')).state, 'failed')
  assert.deepEqual(await check('12'), { state: 'ready', found: true, saved: 1 })
  const limited = await check('05')
  assert.equal(limited.state, 'limited')
  assert.ok('retryAfter' in limited && limited.retryAfter >= 1 && limited.retryAfter <= 10)
  assert.deepEqual(calls, ['05', '06', '07', '08', '09', '12'])
  await db.query("UPDATE extended_history SET manual_after=manual_after-interval '10 seconds'")
  assert.equal((await check('05')).state, 'ready')
  assert.equal((await check('05')).state, 'limited')
})

test('automatic history fills unlisted months and revisits empty gaps when listed', async (t) => {
  process.env.SWITCHLOG_KEY = randomBytes(32).toString('hex')
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('CREATE TABLE "user" (id text PRIMARY KEY); INSERT INTO "user" VALUES (1)')
  await initialize(db)
  await linkPlayer(db, '1', 'na', 'store')
  await connectHistory(db, '1', { session: 'private', device: 'console', profile: 'personal' })
  const current = calendarDate().slice(0, 7)
  const months = Array.from({ length: 6 }, (_, i) => monthOffset(current, -1 - i))
  const [latest, gap, empty, older, missing, first] = months as [string, string, string, string, string, string]
  const listed = [latest, older]
  const calls: string[] = []
  const fake: typeof fetch = async (url) => {
    const { pathname, searchParams } = new URL(String(url))
    if (pathname.endsWith('/api/token')) return Response.json({ id_token: 'test', access_token: 'test' })
    if (pathname.endsWith('/fetchDailySummaries')) return Response.json({ dailySummaries: [] })
    if (pathname.endsWith('/fetchLatestMonthlySummary'))
      return Response.json({
        available: listed.map((m) => ({ year: Number(m.slice(0, 4)), month: Number(m.slice(5)) }))
      })
    const month = searchParams.get('year') + '-' + searchParams.get('month')
    calls.push(month)
    if (month === empty && !listed.includes(empty)) return Response.json({ summary: null })
    if (month === missing) return new Response(null, { status: 404 })
    const games = { [item.meta.applicationId]: { totalTime: 31 } }
    const dailyStats = [{ date: month + '-02', games }]
    return Response.json({ summary: { players: [{ profile, summary: { dailyStats } }] } })
  }
  t.mock.method(globalThis, 'fetch', fake)
  // An existing connection already finished the advertised reports.
  await db.query('UPDATE extended_history SET completed=$1', [JSON.stringify(listed)])
  await db.query('UPDATE players SET synced=now(), games=$1', [
    JSON.stringify([{ first: first + '-01T00:00:00Z' }])
  ])
  const run = () => syncHistory(db, '1', 360)
  assert.equal((await run()).state, 'pending')
  assert.deepEqual(calls, [gap, empty, missing])
  assert.equal((await scheduled(db)).checked, 1)
  assert.deepEqual(calls, [gap, empty, missing, first])
  assert.deepEqual((await historyFor(db, '1')).map((row) => row.date), [gap + '-02', first + '-02'])
  await db.exec('UPDATE extended_history SET due=now()')
  assert.equal((await run()).state, 'ready')
  assert.equal(calls.length, 4)
  listed.push(empty)
  await db.exec('UPDATE extended_history SET due=now()')
  assert.deepEqual(await run(), { state: 'ready', saved: 1, found: false })
  assert.deepEqual(calls.slice(4), [empty])
})

test('pull-to-sync retries blank months in rotation without repeating recorded months', async (t) => {
  process.env.SWITCHLOG_KEY = randomBytes(32).toString('hex')
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('CREATE TABLE "user" (id text PRIMARY KEY); INSERT INTO "user" VALUES (1)')
  await initialize(db)
  await linkPlayer(db, '1', 'na', 'store')
  await connectHistory(db, '1', { session: 'private', device: 'console', profile: 'personal' })
  await db.exec(`UPDATE extended_history SET state='ready', due=now()+interval '6 hours',
    completed='["2025-12","2025-11"]', unlisted='["2025-10","2025-09","2025-08","2025-07"]'`)
  const daily = { [day.date]: [{ date: day.date, title: 'Lake', minutes: 55 }] }
  const store = async () => ({ games: [], daily, updated: null })
  await sync(db, '1', store)
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/api/token')) return Response.json({ id_token: 'test', access_token: 'test' })
    if (url.includes('fetchDailySummaries')) return Response.json({ dailySummaries: [] })
    if (url.includes('fetchLatestMonthlySummary'))
      return Response.json({ available: [{ year: 2025, month: 12 }, { year: 2025, month: 11 }] })
    const month = new URL(url).searchParams.get('month')!
    calls.push(month)
    if (month !== '10') return Response.json({ summary: null })
    const games = { [item.meta.applicationId]: { totalTime: 31 } }
    const dailyStats = [{ date: '2025-10-02', games }]
    return Response.json({ summary: { players: [{ profile, summary: { dailyStats } }] } })
  })
  const pull = () => manualSync(db, '1', store)
  const result = await pull()
  assert.ok('games' in result)
  assert.equal(result.extended?.state, 'ready')
  assert.deepEqual(result.activity?.map((record) => record.date), [day.date, '2025-10-02'])
  assert.equal(calls.length, 3)
  assert.ok(calls.includes('11'))
  assert.ok('retryAfter' in (await pull()))
  assert.equal(calls.length, 3)
  await db.exec('UPDATE players SET manual_after=NULL')
  await pull()
  assert.equal(calls.length, 6)
  assert.deepEqual(new Set(calls), new Set(['11', '10', '09', '08', '07']))
  assert.ok(!calls.slice(3).includes('10'))
})

test('mixed cron batches save each source once and preserve Store precedence', async (t) => {
  process.env.SWITCHLOG_KEY = randomBytes(32).toString('hex')
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('CREATE TABLE "user" (id text PRIMARY KEY); INSERT INTO "user" VALUES (1),(2)')
  await initialize(db)
  for (const id of ['1', '2']) {
    await linkPlayer(db, id, id, id)
    await connectHistory(db, id, { session: 'private', device: id, profile: 'personal' })
  }
  const fake: typeof fetch = async (url) => {
    if (String(url).endsWith('/api/token')) return Response.json({ id_token: 'test', access_token: 'test' })
    if (String(url).includes('fetchDailySummaries'))
      return Response.json({ dailySummaries: [day, { ...day, date: '2025-12-04' }] })
    return Response.json({ available: [] })
  }
  t.mock.method(globalThis, 'fetch', fake)
  let statements = 0
  const counted = {
    async query(sql: string, params?: unknown[]) {
      statements++
      return db.query<Record<string, unknown>>(sql, params)
    }
  }
  const batch = await scheduled(counted, async (key) => ({
    games: [],
    updated: null,
    daily: { [day.date]: [{ date: day.date, title: 'Lake', minutes: Number(key) }] }
  }))
  assert.deepEqual(batch, { checked: 4, failed: 0, reconnect: 0, remaining: false })
  assert.equal(statements, 5, 'cleanup, claim, two bulk saves, empty claim')
  for (const id of ['1', '2']) {
    assert.deepEqual(
      (await historyFor(db, id)).map((a) => a.minutes),
      [31, Number(id)]
    )
  }
  statements = 0
  assert.equal((await syncHistory(counted, '1', 360)).state, 'not_due')
  assert.equal(statements, 1)
})
