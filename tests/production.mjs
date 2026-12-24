import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { database } from '../server/utils/store.ts'
Object.assign(process.env, {
  BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
  SWITCHLOG_KEY: randomBytes(32).toString('hex'),
  CRON_SECRET: 'testing',
  RESEND_API_KEY: 're_test',
  RESEND_FROM_EMAIL: 'login@switchlog.example',
  DATABASE_URL: 'postgresql://localhost/test',
  BETTER_AUTH_URL: 'https://switchlog.example'
})
const db = new PGlite()
const root = '../.vercel/output/functions/__fallback.func/'
const asset = (name) => readFileSync(new URL('../.vercel/output/static/' + name, import.meta.url))
const manifest = JSON.parse(asset('manifest.webmanifest'))
assert.equal(manifest.start_url, '/')
assert.equal(manifest.display, 'standalone')
for (const size of [192, 512]) {
  const icon = manifest.icons.find((icon) => icon.sizes === size + 'x' + size)
  const png = asset(icon.src.slice(1))
  assert.equal(png.readUInt32BE(16), size)
  assert.equal(png.readUInt32BE(20), size)
}
const worker = asset('sw.js').toString()
const precached = Array.from(worker.matchAll(/\burl:"([^"]+)",revision:/g), (match) => match[1])
assert.ok(precached.includes('offline.html'))
assert.match(worker, /fallbackURL:"\/offline\.html"/)
assert.match(worker, /\.NetworkOnly\(/)
for (const path of precached) {
  assert.ok(
    path.startsWith('_nuxt/') ||
      [
        'offline.html',
        'mark.svg',
        'controls.svg',
        'dusk.png',
        'manifest.webmanifest',
        'icon-192.png',
        'icon-512.png'
      ].includes(path),
    path
  )
  assert.ok(asset(path).length > 0)
}
const pg = createRequire(new URL(root + 'index.mjs', import.meta.url))('pg')
let snapshotQueries = 0
async function query(sql, params) {
  if (/\b(?:players|play_days|extended_history)\b/i.test(sql)) snapshotQueries++
  const res = await db.query(sql, params)
  return {
    ...res,
    rowCount: res.affectedRows ?? res.rows.length,
    command: sql.trim().split(/\s/)[0].toUpperCase()
  }
}
const stub = { query, connect: async () => ({ query, release() {} }) }
Object.assign(database(), stub)
Object.assign(pg.Pool.prototype, stub)
process.argv.push('--vercel')
process.env.VERCEL_ENV = 'preview'
await import('../scripts/migrate.ts?preview')
assert.equal((await db.query("SELECT to_regclass('public.players') AS players")).rows[0].players, null)
process.env.VERCEL_ENV = 'production'
delete process.env.RESEND_API_KEY
await assert.rejects(import('../scripts/migrate.ts?missing-mail'), /RESEND_API_KEY/)
process.env.RESEND_API_KEY = 're_test'
const failedMigration = spawnSync(process.execPath, ['scripts/migrate.ts', '--vercel'], {
  encoding: 'utf8',
  env: { ...process.env, DATABASE_URL: 'invalid-database-secret' }
})
assert.equal(failedMigration.status, 1)
assert.match(failedMigration.stderr, /Switchlog database migration failed/)
assert.doesNotMatch(failedMigration.stdout + failedMigration.stderr, /invalid-database-secret/)
await import('../scripts/migrate.ts?production')
process.argv.pop()
const appFile = new URL(root + 'chunks/nitro/nitro.mjs', import.meta.url)
const key = readFileSync(appFile, 'utf8').match(/useNitroApp as (\w+)/)[1]
const app = (await import(appFile))[key]()
const call = async (url, cookie = '', body, extra = {}, method = body ? 'POST' : 'GET') => {
  const response = await app.localCall({
    url,
    method,
    headers: {
      host: 'switchlog.example',
      'x-forwarded-proto': 'https',
      'sec-fetch-site': 'same-origin',
      origin: 'https://switchlog.example',
      'x-forwarded-for': '127.0.0.1',
      cookie,
      ...(body ? { 'content-type': 'application/json', 'x-switchlog': '1' } : {}),
      ...extra
    },
    body: body ? Buffer.from(JSON.stringify(body)) : undefined
  })
  console.log(url.split('?')[0], response.status)
  return {
    status: response.status,
    location: response.headers.location,
    retryAfter: Number(response.headers['retry-after']),
    body: String(response.body),
    cookie: [response.headers['set-cookie']]
      .flat()
      .map((c) => c?.split(';')[0])
      .filter(Boolean)
      .join('; ')
  }
}
const messages = []
const delivery = async (url, options) => {
  assert.equal(String(url), 'https://api.resend.com/emails')
  assert.equal(options.headers.Authorization, 'Bearer re_test')
  messages.push(JSON.parse(options.body))
  return Response.json({ id: 'delivery' })
}
globalThis.fetch = delivery
const signUp = async (name) => {
  const email = name.toLowerCase() + '@example.com'
  const r = await call('/api/auth/sign-in/magic-link', '', { email, callbackURL: '/' })
  assert.equal(r.status, 200)
  assert.equal(r.cookie, '')
  const message = messages.pop()
  assert.deepEqual(message.to, [email])
  assert.equal(message.from, 'Switchlog <login@switchlog.example>')
  const link = new URL(message.text.split('\n')[1])
  assert.equal(link.origin, 'https://switchlog.example')
  assert.equal(link.pathname, '/api/auth/magic-link/verify')
  assert.ok(!r.body.includes(link.searchParams.get('token')))
  const verified = await call(link.pathname + link.search)
  assert.equal(verified.status, 302)
  assert.equal(verified.location, 'https://switchlog.example/')
  assert.ok(verified.cookie)
  const replay = await call(link.pathname + link.search)
  assert.match(replay.location, /link=invalid/)
  assert.equal(replay.cookie, '')
  return verified.cookie
}
const signInWithCode = async (name) => {
  const email = name.toLowerCase() + '@example.com'
  const r = await call('/api/auth/sign-in/magic-link', '', { email, callbackURL: '/' })
  assert.equal(r.status, 200)
  const otp = messages.pop().text.match(/^\d{6}$/m)[0]
  assert.ok(!r.body.includes(otp))
  const wrong = await call('/api/auth/sign-in/email-otp', '', {
    email,
    otp: otp === '000000' ? '111111' : '000000'
  })
  assert.equal(wrong.status, 400)
  assert.equal(wrong.cookie, '')
  const verified = await call('/api/auth/sign-in/email-otp', '', { email, otp })
  assert.equal(verified.status, 200)
  assert.ok(verified.cookie)
  assert.equal((await call('/api/auth/sign-in/email-otp', '', { email, otp })).status, 400)
  return verified.cookie
}
// No cookie means no auth instance, connection pool or Nintendo call, even if
// the deployment's connection string would throw during pool initialization.
const originalUrl = process.env.DATABASE_URL
process.env.DATABASE_URL = 'invalid-db-url'
for (const cookies of ['', 'analytics=unrelated']) {
  const guest = await call('/', cookies)
  assert.equal(guest.status, 200)
  assert.match(guest.body, /Sign in to Switchlog/)
  assert.doesNotMatch(guest.body, /class="pull-sync"/)
  assert.match(guest.body, /not affiliated with, sponsored by, or\s+endorsed by Nintendo/)
  assert.match(guest.body, /switchlog-theme/)
  assert.match(guest.body, /theme-toggle/)
  assert.match(guest.body, /Email me a sign-in link/)
  assert.doesNotMatch(guest.body, /Switchlog password|re_test|login@switchlog.example/)
  assert.match(guest.body, /href="\/favicon.svg"/)
  assert.match(guest.body, /href="\/manifest.webmanifest"/)
  assert.doesNotMatch(guest.body, /Play overview|Waiting for playtimes|Awaiting first sync|Try again/)
  assert.equal(JSON.parse((await call('/api/library', cookies)).body).state, 'guest')
}
const unavailable = await call('/', '__Secure-better-auth.session_token=invalid')
assert.match(unavailable.body, /Switchlog is unavailable/)
assert.doesNotMatch(unavailable.body, /Play overview|Waiting for playtimes|Awaiting first sync/)
process.env.DATABASE_URL = originalUrl
assert.equal(
  JSON.parse((await call('/api/library', 'better-auth.session_token=invalid')).body).state,
  'guest'
)
assert.equal((await call('/api/cron')).status, 401)
assert.equal((await call('/api/history')).status, 401)
assert.equal((await call('/api/calendar?month=2026-01')).status, 401)
assert.equal((await call('/api/nintendo/start', '', {})).status, 401)
for (const path of [
  'sign-in/email',
  'sign-up/email',
  'email-otp/send-verification-otp',
  'email-otp/check-verification-otp',
  'email-otp/verify-email',
  'email-otp/request-password-reset',
  'email-otp/reset-password',
  'email-otp/request-email-change',
  'email-otp/change-email',
  'forget-password/email-otp'
]) {
  assert.equal((await call('/api/auth/' + path, '', {})).status, 404)
}
const cookie = await signUp('Alice')
const unlinkedPage = (await call('/', cookie)).body
assert.match(unlinkedPage, /Link your Nintendo Account/)
assert.doesNotMatch(unlinkedPage, /class="pull-sync"/)
assert.match((await call('/', await signInWithCode('Alice'))).body, /Link your Nintendo Account/)
assert.equal((await db.query('SELECT * FROM "user"')).rows.length, 1, 'link and code share one account')
const link = await call('/api/nintendo/start', cookie, {})
const url = new URL(JSON.parse(link.body).url)
const callback =
  url.searchParams.get('redirect_uri') + '#session_token_code=mock&state=' + url.searchParams.get('state')
let storeRequests = 0
globalThis.fetch = async (url, options) => {
  if (String(url) === 'https://api.resend.com/emails') return delivery(url, options)
  if (String(url).endsWith('/api/session_token'))
    return Response.json({ session_token: 'secret-nintendo-one' })
  if (String(url).endsWith('/api/token')) return Response.json({ access_token: 'access' })
  if (String(url).endsWith('/users/me'))
    return Response.json({
      id: '12345',
      nickname: 'AliceSwitch',
      mii: { id: 'testmii', etag: 'abc123', imageOrigin: 'cdn-mii.accounts.nintendo.com' },
      email: 'private@nintendo.example'
    })
  if (String(url).endsWith('/play_histories')) {
    storeRequests++
    return Response.json({
      playHistories: [
        {
          titleId: '1',
          titleName: 'Confidential library',
          totalPlayedMinutes: storeRequests === 1 ? 34 : 101,
          lastPlayedAt: new Date(Date.now() - (storeRequests === 1 ? 240 : 10) * 60000).toISOString(),
          platform: 'Nintendo Switch'
        },
        ...Array.from({ length: 100 }, (_, index) => ({
          titleId: String(index + 2),
          titleName: 'Library game ' + (index + 2),
          totalPlayedMinutes: 5,
          platform: 'Nintendo Switch'
        }))
      ],
      recentPlayHistories: [
        { playedDate: '2026-01-01', dailyPlayHistories: [{ titleId: '1', totalPlayedMinutes: 30 }] }
      ]
    })
  }
  throw Error('unexpected fetch')
}
const linked = await call('/api/nintendo/finish', cookie + '; ' + link.cookie, { callback, consent: true })
assert.equal(linked.status, 200)
snapshotQueries = 0
const page = (await call('/', cookie)).body
assert.match(page, /class="pull-sync"[^>]*role="status"/)
assert.equal(snapshotQueries, 3, 'claim, save and read the first dashboard')
// After the initial Nintendo sync, an ordinary dashboard read needs a single snapshot query.
snapshotQueries = 0
const snapshot = JSON.parse((await call('/api/library', cookie)).body)
assert.equal(snapshotQueries, 1)
assert.equal(snapshot.calendarFirst, '2026-01-01')
// The client can search the entire snapshot. SSR renders only the initial cards.
assert.equal(snapshot.games.length, 101)
assert.ok(page.includes('Library game 101'))
assert.equal((page.match(/class="game"/g) ?? []).length, 24)
assert.match(page, /aria-setsize="101"/)
assert.doesNotMatch(page, /Game library pages/)
assert.ok(page.includes('Confidential library'))
assert.doesNotMatch(page, /Gaming streaks/)
assert.doesNotMatch(page, /secret-nintendo-one|private@nintendo.example/)
assert.match(page, /AliceSwitch/)
assert.match(page, /not affiliated with, sponsored by, or\s+endorsed by Nintendo/)
assert.match(page, /<img[^>]+cdn-mii.accounts.nintendo.com\/2.0.0\/mii_images\/testmii\/abc123.png/)
assert.match(page, /Daily playtime/)
assert.match(page, /Game mix/)
assert.match(page, /30m/)

assert.ok((await call('/api/history', cookie)).body.includes('Confidential library'))
assert.match(page, /Play calendar/)
assert.equal((await call('/api/calendar?month=2026-13', cookie)).status, 400)
snapshotQueries = 0
const january = JSON.parse((await call('/api/calendar?month=2026-01', cookie)).body)
assert.equal(snapshotQueries, 1)
assert.equal(january.first, '2026-01-01')
assert.deepEqual(snapshot.activity, january.activity)
assert.deepEqual(january.activity, [
  { gameId: 'Switch/1', date: '2026-01-01', title: 'Confidential library', minutes: 30 }
])
assert.deepEqual(JSON.parse((await call('/api/calendar?month=2025-12', cookie)).body).activity, [])
const syncPath = '/api/library/sync'
assert.equal((await call(syncPath, '', {})).status, 401)
assert.equal((await call(syncPath, cookie, {}, { 'sec-fetch-site': 'cross-site' })).status, 403)
assert.equal((await call(syncPath, cookie, {}, { 'x-switchlog': '0' })).status, 403)
assert.equal(storeRequests, 1)
assert.equal(snapshot.manualRetryAfter, 0)
assert.equal(snapshot.recentPlay, undefined)
assert.doesNotMatch(page, /class="latest"/)
assert.match(page, /aria-label="Sync now"/)
// Simulate a manual sync after a substantial play, still inside the visit window.
await db.exec("UPDATE players SET synced=now()-interval '2 hours'")
snapshotQueries = 0
const manual = await call(syncPath, cookie, {})
assert.equal(manual.status, 200)
assert.equal(snapshotQueries, 3)
assert.equal(storeRequests, 2)
assert.doesNotMatch(manual.body, /secret-nintendo-one|private@nintendo.example/)
const fresh = JSON.parse(manual.body)
assert.equal(fresh.games[0].minutes, 101)
assert.equal(fresh.recentPlay.gameId, 'Switch/1')
assert.equal(fresh.recentPlay.minutes, 67)
const highlighted = (await call('/', cookie)).body
assert.match(highlighted, /class="latest"[^>]*>Last played/)
assert.match(highlighted, /1h 7m<\/strong> added since your previous sync/)
assert.equal(storeRequests, 2)
assert.ok(fresh.manualRetryAfter > 0 && fresh.manualRetryAfter <= 60)
snapshotQueries = 0
const limited = await call(syncPath, cookie, {})
assert.equal(limited.status, 429)
assert.equal(snapshotQueries, 1)
assert.ok(limited.retryAfter > 0 && limited.retryAfter <= 60)
assert.equal(JSON.parse(limited.body).data.retryAfter, limited.retryAfter)
const reloaded = JSON.parse((await call('/api/library', cookie)).body)
assert.equal(reloaded.synced, fresh.synced)
assert.ok(reloaded.manualRetryAfter > 0)
assert.equal(storeRequests, 2)
const archivePath = '/api/calendar/import'
const record = {
  date: '2025-12-01',
  title: 'Collected title',
  applicationId: '0100000000000001',
  minutes: 25
}
const archive = { format: 'switchlog-calendar-v1', records: [record, { ...record, date: '2026-01-01' }] }
assert.equal((await call(archivePath, '', archive)).status, 401)
assert.equal((await call(archivePath, cookie, { summary: { players: [] } })).status, 400)
assert.equal((await call(archivePath, cookie, archive, { 'sec-fetch-site': 'cross-site' })).status, 403)
snapshotQueries = 0
const imported = await call(archivePath, cookie, archive)
assert.equal(snapshotQueries, 1)
assert.equal(imported.status, 200)
assert.deepEqual(JSON.parse(imported.body), { added: 1, first: '2025-12-01' })
snapshotQueries = 0
assert.deepEqual(JSON.parse((await call('/api/history?before=2026-01-01', cookie)).body), [record])
assert.equal(snapshotQueries, 1)
for (const before of ['2026-02-29', 'yesterday', '2026-01-01&before=2026-01-02']) {
  assert.equal((await call('/api/history?before=' + before, cookie)).status, 400)
}
assert.equal(snapshotQueries, 1)
assert.equal(JSON.parse((await call(archivePath, cookie, archive)).body).added, 0)
assert.deepEqual(
  JSON.parse((await call('/api/calendar?month=2026-01', cookie)).body).activity,
  january.activity
)
assert.deepEqual(JSON.parse((await call('/api/calendar?month=2025-12', cookie)).body).activity, [record])
const other = await signUp('Bob')
assert.equal(JSON.parse((await call(syncPath, other, { player: 'Alice' })).body).state, 'unlinked')
assert.equal(storeRequests, 2)
assert.doesNotMatch(
  (await call('/api/library?player=Alice', other)).body,
  /Confidential library|AliceSwitch|testmii/
)
assert.equal((await call('/api/history?player=Alice', other)).body, '[]')
assert.deepEqual(JSON.parse((await call('/api/calendar?month=2026-01&player=Alice', other)).body), {
  first: null,
  activity: []
})
assert.equal((await call(archivePath, other, undefined, { 'x-switchlog': '1' }, 'DELETE')).status, 200)
assert.match((await call('/api/history', cookie)).body, /Collected title/)
assert.equal((await call(archivePath, cookie, undefined, { 'x-switchlog': '1' }, 'DELETE')).status, 200)
assert.doesNotMatch((await call('/api/history', cookie)).body, /Collected title/)
assert.deepEqual(JSON.parse((await call('/api/calendar?month=2026-01', cookie)).body), january)
assert.equal((await call('/api/cron', '', undefined, { authorization: 'Bearer testing' })).status, 200)
// Use the actual deployed handlers and PostgreSQL schema with mocked Nintendo reports.
const setupUrl = '/api/extended/setup'
const reportUrl = '/api/extended/sync'
const originalFetch = globalThis.fetch
const appId = '0100ABCDEF123456'
const profile = { playerId: 'private-player-id', nickname: 'River' }
const deviceId = 'private-device-id'
const monthRequests = []
let dailyRequests = 0
const report = (month) => ({
  players: [
    {
      profile,
      summary: {
        ranking: [{ stat: { meta: { applicationId: appId, title: 'Archive game' } } }],
        dailyStats: [{ date: month + '-02', totalTime: 111, games: { [appId]: { totalTime: 25 } } }]
      }
    },
    {
      profile: { playerId: 'other-player', nickname: 'Sky' },
      summary: { dailyStats: [{ date: month + '-03', games: { [appId]: { totalTime: 89 } } }] }
    }
  ]
})
globalThis.fetch = async (url, opts) => {
  const target = new URL(String(url))
  if (target.pathname.endsWith('/api/session_token')) {
    const params = new URLSearchParams(String(opts.body))
    assert.equal(params.get('client_id'), '54789befb391a838')
    return Response.json({ session_token: 'extended-secret' })
  }
  if (
    target.pathname.endsWith('/api/token') &&
    JSON.parse(String(opts.body)).session_token === 'extended-secret'
  ) {
    assert.equal(JSON.parse(String(opts.body)).client_id, '54789befb391a838')
    return Response.json({ id_token: 'extended-identity', access_token: 'extended-access' })
  }
  if (target.hostname !== 'app.lp1.znma.srv.nintendo.net') return originalFetch(url, opts)
  assert.equal(opts.headers.Authorization, 'Bearer extended-identity')
  assert.equal(opts.redirect, 'error')
  assert.equal(opts.method ?? 'GET', 'GET')
  if (target.pathname.endsWith('/fetchOwnedDevices'))
    return Response.json({ ownedDevices: [{ label: 'Portable', deviceId, serial: 'confidential-serial' }] })
  assert.equal(target.searchParams.get('deviceId'), deviceId)
  if (target.pathname.endsWith('/fetchDailySummaries')) {
    dailyRequests++
    return Response.json({
      dailySummaries: [
        {
          date: '2026-01-01',
          players: [
            {
              profile,
              playedGames: [{ meta: { applicationId: appId, title: 'Archive game' }, playingTime: 56 }]
            }
          ]
        }
      ]
    })
  }
  if (target.pathname.endsWith('/fetchLatestMonthlySummary'))
    return Response.json({
      // October is retrievable directly even though Nintendo omits it from the catalog.
      available: [9, 11, 12].map((month) => ({ year: 2025, month })),
      summary: report('2025-12')
    })
  if (target.pathname.endsWith('/fetchMonthlySummary')) {
    const month = target.searchParams.get('year') + '-' + target.searchParams.get('month')
    monthRequests.push(month)
    if (month === '2025-05') return Response.json({ summary: null })
    return Response.json({ summary: report(month) })
  }
  throw Error('Unexpected parental request')
}
assert.equal((await call(setupUrl, '', { step: 'start', consent: true })).status, 401)
assert.equal((await call(setupUrl, cookie, { step: 'start' })).status, 400)
const start = await call(setupUrl, cookie, { step: 'start', consent: true })
const authURL = new URL(JSON.parse(start.body).url)
assert.doesNotMatch(authURL.searchParams.get('scope'), /Setting|update|create/)
const returnLink =
  authURL.searchParams.get('redirect_uri') +
  '#session_token_code=mock&state=' +
  authURL.searchParams.get('state')
const authInput = { step: 'authorize', callback: returnLink }
assert.equal((await call(setupUrl, other + '; ' + start.cookie, authInput)).status, 400)
const consoles = await call(setupUrl, cookie + '; ' + start.cookie, authInput)
assert.deepEqual(JSON.parse(consoles.body), { step: 'device', choices: ['Portable'] })
assert.equal((await call(setupUrl, cookie + '; ' + start.cookie, authInput)).status, 400)
const profiles = await call(setupUrl, cookie + '; ' + consoles.cookie, { step: 'device', index: 0 })
assert.deepEqual(JSON.parse(profiles.body), { step: 'profile', choices: ['River', 'Sky'] })
const connected = await call(setupUrl, cookie + '; ' + profiles.cookie, {
  step: 'profile',
  index: 0,
  consent: true
})
assert.equal(connected.status, 200)
assert.equal(JSON.parse(connected.body).step, 'connected')
assert.doesNotMatch(
  JSON.stringify((await db.query('select * from extended_history')).rows),
  /extended-secret|private-player-id|private-device-id/
)
assert.equal((await db.query('select * from history_setup')).rows.length, 0)
snapshotQueries = 0
const batch = await call(reportUrl, cookie, {})
assert.equal(snapshotQueries, 2, 'one claim and one save for three months')
assert.equal(JSON.parse(batch.body).state, 'pending')
assert.deepEqual(monthRequests, ['2025-12', '2025-11', '2025-09'])
assert.equal((await call('/api/cron', '', undefined, { authorization: 'Bearer testing' })).status, 200)
assert.deepEqual(monthRequests, ['2025-12', '2025-11', '2025-09', '2025-10'])
assert.equal(JSON.parse((await call('/api/calendar?month=2025-10', cookie)).body).activity[0].minutes, 25)
const current = await call('/api/library', cookie)
assert.doesNotMatch(current.body, /extended-secret|private-player-id|private-device-id|confidential-serial/)
assert.equal(JSON.parse(current.body).extended.months, 4)
assert.equal(JSON.parse(current.body).extended.state, 'ready')
const withHistory = (await call('/', cookie)).body
assert.match(withHistory, /Current streak/)
assert.match(withHistory, /Longest streak/)
// Both connections are fresh. One explicit sync updates both without re-fetching completed months.
await db.exec("UPDATE players SET manual_after=now()-interval '1 second'")
const beforeReports = dailyRequests
snapshotQueries = 0
const combined = await call(syncPath, cookie, {})
assert.equal(combined.status, 200)
assert.equal(snapshotQueries, 4)
assert.equal(storeRequests, 3)
assert.equal(dailyRequests, beforeReports + 1)
assert.equal(JSON.parse(combined.body).extended.state, 'ready')
assert.equal(JSON.parse(combined.body).recentPlay, undefined)
assert.doesNotMatch(combined.body, /extended-secret|private-player-id|private-device-id|secret-nintendo-one/)
assert.equal(monthRequests.length, 4)
assert.equal((await call(syncPath, cookie, {})).status, 429)
assert.equal(dailyRequests, beforeReports + 1)
assert.deepEqual(
  JSON.parse((await call('/api/calendar?month=2026-01', cookie)).body).activity,
  january.activity
)
const september = JSON.parse((await call('/api/calendar?month=2025-09', cookie)).body)
assert.equal(september.activity.length, 1)
assert.equal(september.activity[0].minutes, 25)
assert.equal((await call(reportUrl, cookie, { month: '2025-13' })).status, 400)
assert.deepEqual(JSON.parse((await call(reportUrl, cookie, { month: '2025-05' })).body), {
  state: 'ready',
  saved: 0,
  found: false
})
assert.equal(JSON.parse((await call(reportUrl, cookie, { month: '2025-08' })).body).found, true)
assert.doesNotMatch((await call('/api/history', other)).body, /Archive game/)
await call(archivePath, cookie, undefined, { 'x-switchlog': '1' }, 'DELETE')
assert.match((await call('/api/history', cookie)).body, /Archive game/)
assert.equal((await call(setupUrl, cookie, { step: 'disconnect' })).status, 200)
assert.doesNotMatch((await call('/', cookie)).body, /Gaming streaks/)
assert.deepEqual(JSON.parse((await call('/api/calendar?month=2026-01', cookie)).body), january)
assert.doesNotMatch((await call('/api/history', cookie)).body, /Archive game/)
globalThis.fetch = originalFetch
assert.equal((await call('/api/nintendo/disconnect', cookie, {})).status, 200)
assert.equal((await call('/api/history', cookie)).body, '[]')
assert.doesNotMatch((await call('/api/library', cookie)).body, /AliceSwitch|testmii/)
assert.deepEqual(JSON.parse((await call('/api/calendar?month=2026-01', cookie)).body), {
  first: null,
  activity: []
})
await db.close()
