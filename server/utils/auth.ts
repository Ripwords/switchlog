import { betterAuth } from 'better-auth'
import { magicLink } from 'better-auth/plugins/magic-link'
import { database } from './store.ts'
import { linkLifetime, sendDeletionCode, sendLogin } from './mail.ts'

function instance() {
  const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return betterAuth({
    appName: 'Switchlog',
    baseURL: process.env.BETTER_AUTH_URL || (domain ? 'https://' + domain : 'http://localhost:3000'),
    secret: process.env.BETTER_AUTH_SECRET,
    database: database(),
    advanced: { database: { joins: true } },
    disabledPaths: [
      '/sign-in/email',
      '/sign-up/email',
      '/change-password',
      '/request-password-reset',
      '/reset-password'
    ],
    plugins: [
      magicLink({
        sendMagicLink: sendLogin,
        expiresIn: linkLifetime,
        storeToken: 'hashed',
        rateLimit: { window: 60, max: 5 }
      })
    ],
    user: {
      deleteUser: {
        enabled: true,
        sendDeleteAccountVerification: sendDeletionCode,
        deleteTokenExpiresIn: linkLifetime
      }
    },
    rateLimit: { enabled: true, storage: 'database' },
    telemetry: { enabled: false }
  })
}

let current: ReturnType<typeof instance> | undefined
export function auth() {
  return (current ??= instance())
}
