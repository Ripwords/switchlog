import { betterAuth } from 'better-auth'
import { database } from './store.ts'

function instance() {
  const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return betterAuth({
    appName: 'Switchlog',
    baseURL: process.env.BETTER_AUTH_URL || (domain ? 'https://' + domain : 'http://localhost:3000'),
    secret: process.env.BETTER_AUTH_SECRET,
    database: database(),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    user: { deleteUser: { enabled: true } },
    rateLimit: { enabled: true, storage: 'database' },
    telemetry: { enabled: false }
  })
}

let current: ReturnType<typeof instance> | undefined
export function auth() {
  return (current ??= instance())
}
