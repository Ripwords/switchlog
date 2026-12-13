import { migrate } from './schema.ts'
import { configured } from '../server/utils/vault.ts'
import { database } from '../server/utils/store.ts'
import { mailConfigured } from '../server/utils/mail.ts'

const vercel = process.argv.includes('--vercel')
if (!vercel || process.env.VERCEL_ENV === 'production') {
  if (!configured()) throw Error('Set DATABASE_URL, BETTER_AUTH_SECRET and SWITCHLOG_KEY before migrating')
  if (vercel && !process.env.CRON_SECRET) throw Error('Set CRON_SECRET before deploying')
  if (vercel && !mailConfigured()) throw Error('Set RESEND_API_KEY and RESEND_FROM_EMAIL before deploying')
  let pool: ReturnType<typeof database> | undefined
  try {
    pool = database()
    await migrate()
    console.log('Better Auth and Switchlog tables ready.')
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'UNKNOWN'
    throw Error(
      'Switchlog database migration failed (' +
        (/^[A-Z0-9_]+$/.test(code) ? code : 'UNKNOWN') +
        '). Check the connection URL and schema permissions.'
    )
  } finally {
    await pool?.end()
  }
}
