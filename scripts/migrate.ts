import { migrate } from './schema.ts'
import { configured } from '../server/utils/vault.ts'

if (!configured()) throw Error('Set DATABASE_URL, BETTER_AUTH_SECRET and SWITCHLOG_KEY in .env')
await migrate()
console.log('Better Auth and Switchlog tables ready.')
