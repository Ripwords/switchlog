import { getMigrations } from 'better-auth/db/migration'
import { auth } from '../server/utils/auth.ts'
import { database, initialize } from '../server/utils/store.ts'

export async function migrate() {
  const { runMigrations } = await getMigrations(auth().options)
  await runMigrations()
  await initialize(database())
}
