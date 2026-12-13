import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { database } from '../server/utils/store.ts'
Object.assign(process.env, {
  BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
  SWITCHLOG_KEY: randomBytes(32).toString('hex'),
  CRON_SECRET: 'testing',
  DATABASE_URL: 'postgresql://localhost/test',
  BETTER_AUTH_URL: 'https://switchlog.example'
})
const db = new PGlite()
const root = '../.vercel/output/functions/__fallback.func/'
const pg = createRequire(new URL(root + 'index.mjs', import.meta.url))('pg')
async function query(sql, params) {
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
await import('../scripts/migrate.ts?production')
process.argv.pop()
const appFile = new URL(root + 'chunks/nitro/nitro.mjs', import.meta.url)
const key = readFileSync(appFile, 'utf8').match(/useNitroApp as (\w+)/)[1]
const app = (await import(appFile))[key]()
const call = async (url, cookie = '', body, extra = {}) => {
  const response = await app.localCall({
    url,
    method: body ? 'POST' : 'GET',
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
  console.log(url, response.status)
  return {
    status: response.status,
    body: String(response.body),
    cookie: [response.headers['set-cookie']]
      .flat()
      .map((c) => c?.split(';')[0])
      .filter(Boolean)
      .join('; ')
  }
}
const signUp = async (name) => {
  const r = await call('/api/auth/sign-up/email', '', {
    name,
    email: name + '@example.com',
    password: randomBytes(15).toString('hex')
  })
  assert.equal(r.status, 200)
  return r.cookie
}
// No cookie means no auth instance, connection pool or Nintendo call, even if
// the deployment's connection string would throw during pool initialization.
const originalUrl = process.env.DATABASE_URL
process.env.DATABASE_URL = 'invalid-db-url'
for (const cookies of ['', 'analytics=unrelated']) {
  const guest = await call('/', cookies)
  assert.equal(guest.status, 200)
  assert.match(guest.body, /Sign in to Switchlog/)
  assert.match(guest.body, /Create account/)
  assert.match(guest.body, /href="\/favicon.svg"/)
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
assert.equal((await call('/api/nintendo/start', '', {})).status, 401)
const cookie = await signUp('Alice')
assert.match((await call('/', cookie)).body, /Link your Nintendo Account/)
const link = await call('/api/nintendo/start', cookie, {})
const url = new URL(JSON.parse(link.body).url)
const callback =
  url.searchParams.get('redirect_uri') + '#session_token_code=mock&state=' + url.searchParams.get('state')
globalThis.fetch = async (url) => {
  if (String(url).endsWith('/api/session_token'))
    return Response.json({ session_token: 'secret-nintendo-one' })
  if (String(url).endsWith('/api/token')) return Response.json({ access_token: 'access' })
  if (String(url).endsWith('/users/me')) return Response.json({ id: '12345', nickname: 'Alice' })
  if (String(url).endsWith('/play_histories'))
    return Response.json({
      playHistories: [
        {
          titleId: '1',
          titleName: 'Confidential library',
          totalPlayedMinutes: 34,
          platform: 'Nintendo Switch'
        }
      ],
      recentPlayHistories: [
        { playedDate: '2026-01-01', dailyPlayHistories: [{ titleId: '1', totalPlayedMinutes: 30 }] }
      ]
    })
  throw Error('unexpected fetch')
}
const linked = await call('/api/nintendo/finish', cookie + '; ' + link.cookie, { callback, consent: true })
assert.equal(linked.status, 200)
const page = (await call('/', cookie)).body
assert.ok(page.includes('Confidential library'))
assert.ok(!page.includes('secret-nintendo-one'))
assert.ok((await call('/api/history', cookie)).body.includes('Confidential library'))
const other = await signUp('Bob')
assert.ok(!(await call('/api/library?player=Alice', other)).body.includes('Confidential library'))
assert.equal((await call('/api/history?player=Alice', other)).body, '[]')
assert.equal((await call('/api/cron', '', undefined, { authorization: 'Bearer testing' })).status, 200)
assert.equal((await call('/api/nintendo/disconnect', cookie, {})).status, 200)
assert.equal((await call('/api/history', cookie)).body, '[]')
await db.close()
