import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { randomBytes } from 'node:crypto'
import { initialize, linkPlayer, sync, historyFor } from '../server/utils/store.ts'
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
