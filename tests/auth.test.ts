import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { auth } from '../server/utils/auth.ts'
import { database, linkPlayer } from '../server/utils/store.ts'
import { migrate } from '../scripts/schema.ts'

test('Better Auth migration, signup, private sessions, sign-out, sign-in and deletion', async (t) => {
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
  process.env.SWITCHLOG_KEY = randomBytes(32).toString('hex')
  process.env.BETTER_AUTH_URL = 'http://localhost:3000'
  process.env.DATABASE_URL = 'postgresql://localhost/test'
  const pg = new PGlite()
  t.after(() => pg.close())
  // Use the real Better Auth/Kysely schema and SQL without opening a network port.
  async function query(sql: string, values?: unknown[]) {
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
  const api = auth().api
  const email = 'test@example.org'
  const password = randomBytes(15).toString('hex')
  const result = await api.signUpEmail({ body: { email, password, name: 'Sample' }, returnHeaders: true })
  const headers = new Headers({ cookie: result.headers.getSetCookie()[0]!.split(';')[0]! })
  const user = (await api.getSession({ headers }))!.user
  assert.equal(user.email, email)
  await linkPlayer(pool, user.id, 'example', 'session')
  await api.signOut({ headers })
  assert.equal(await api.getSession({ headers }), null)
  await assert.rejects(api.signInEmail({ body: { email, password: 'wrong-password' } }))
  const next = await api.signInEmail({ body: { email, password }, returnHeaders: true })
  headers.set('cookie', next.headers.getSetCookie()[0]!.split(';')[0]!)
  assert.equal((await api.getSession({ headers }))?.user.id, user.id)
  await api.deleteUser({ headers, body: { password } })
  assert.equal((await pg.query('select * from players')).rows.length, 0)
})
