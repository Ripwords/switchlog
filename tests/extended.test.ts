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
  assert.equal((await syncHistory(db, '1', 360, undefined, expired)).state, 'busy')
  await db.query('UPDATE extended_history SET due=now()')
  assert.equal((await syncHistory(db, '1', 360, undefined, expired)).state, 'reconnect')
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
  assert.equal((await historyFor(db, '1'))[0]?.minutes, 55)
})
