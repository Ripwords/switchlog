import { getMigrations } from 'better-auth/db/migration'
import { auth } from '../server/utils/auth.ts'
import { database, initialize } from '../server/utils/store.ts'

export async function migrate() {
  const { runMigrations } = await getMigrations(auth().options)
  await runMigrations()
  const db = database()
  // Better Auth indexes tokens, identifiers, email, rate-limit keys and user foreign keys.
  // Its expired verification cleanup also runs on the login path.
  await db.query('CREATE INDEX IF NOT EXISTS verification_expiry_idx ON verification ("expiresAt")')
  await initialize(db)
}
