import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { betterAuth } from 'better-auth'
import { auth } from '../server/utils/auth.ts'
import { database, linkPlayer } from '../server/utils/store.ts'
import { migrate } from '../scripts/schema.ts'

test('Better Auth upgrades an existing account, consumes hashed magic links once and confirms deletion by email', async (t) => {
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
  process.env.SWITCHLOG_KEY = randomBytes(32).toString('hex')
  process.env.BETTER_AUTH_URL = 'http://localhost:3000'
  process.env.DATABASE_URL = 'postgresql://localhost/test'
  const pg = new PGlite()
  t.after(() => pg.close())
  // Use the real Better Auth/Kysely schema and SQL without opening a network port.
  let statements = 0
  async function query(sql: string, values?: unknown[]) {
    statements++
    const res = await pg.query(sql, values)
    return {
      ...res,
      rowCount: res.affectedRows ?? res.rows.length,
      command: sql.trim().split(/\s/)[0]!.toUpperCase()
    }
  }
  const pool = database()
  Object.assign(pool, { connect: async () => ({ query, release() {} }), query })
  await migrate()
  await migrate()
  const email = 'test@example.org'
  const previous = betterAuth({
    baseURL: process.env.BETTER_AUTH_URL,
    database: pool,
    secret: process.env.BETTER_AUTH_SECRET,
    emailAndPassword: { enabled: true }
  })
  const legacy = await previous.api.signUpEmail({
    body: { email, password: randomBytes(15).toString('hex'), name: 'Sample' }
  })
  await linkPlayer(pool, legacy.user.id, 'example', 'session')
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'login@switchlog.example'
  const messages: { text: string; html: string }[] = []
  const originalFetch = globalThis.fetch
  t.after(() => {
    globalThis.fetch = originalFetch
  })
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails')
    messages.push(JSON.parse(String(options?.body)))
    return Response.json({ id: 'mock' })
  }
  const api = auth().api
  const requestLink = async () => {
    await api.signInMagicLink({ headers: new Headers(), body: { email } })
    const message = messages.pop()!
    const link = new URL(message.text.split('\n')[1]!)
    assert.ok(message.html.includes('Sign in to Switchlog'))
    const token = link.searchParams.get('token')!
    assert.ok(token)
    assert.ok(!JSON.stringify((await pg.query('SELECT * FROM verification')).rows).includes(token))
    return token
  }
  const verify = (token: string) =>
    api.magicLinkVerify({ headers: new Headers(), query: { token }, returnHeaders: true })
  const token = await requestLink()
  const verified = await verify(token)
  await assert.rejects(verify(token))
  const headers = new Headers({ cookie: verified.headers.getSetCookie()[0]!.split(';')[0]! })
  statements = 0
  const session = await api.getSession({ headers })
  assert.equal(statements, 1, 'session and user are loaded together')
  assert.equal(session?.user.id, legacy.user.id)
  assert.equal(session?.user.emailVerified, true)
  assert.equal((await pg.query('select * from players')).rows.length, 1)
  await api.signOut({ headers })
  assert.equal(await api.getSession({ headers }), null)
  const expired = await requestLink()
  await pg.query('UPDATE verification SET "expiresAt"=now()-interval \'1 hour\'')
  await assert.rejects(verify(expired))
  const next = await verify(await requestLink())
  headers.set('cookie', next.headers.getSetCookie()[0]!.split(';')[0]!)
  assert.equal((await api.getSession({ headers }))?.user.id, legacy.user.id)
  await api.deleteUser({ headers, body: {} })
  assert.equal((await pg.query('select * from players')).rows.length, 1)
  const code = messages.pop()!.text.split('\n')[1]
  await assert.rejects(api.deleteUser({ headers, body: { token: 'wrong' } }))
  await api.deleteUser({ headers, body: { token: code } })
  assert.equal((await pg.query('select * from players')).rows.length, 0)
  globalThis.fetch = async () => new Response(null, { status: 403 })
  await assert.rejects(requestLink(), /Unable to send email/)
})
