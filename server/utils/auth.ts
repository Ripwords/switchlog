import { betterAuth } from 'better-auth'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { magicLink } from 'better-auth/plugins/magic-link'
import { database } from './store.ts'
import { linkLifetime, sendDeletionCode, sendLogin } from './mail.ts'

const codes = emailOTP({
  // Codes only travel in the magic-link email. The separate sending endpoint is disabled.
  sendVerificationOTP: async () => {},
  expiresIn: linkLifetime,
  storeOTP: 'hashed',
  allowedAttempts: 3,
  rateLimit: { window: 60, max: 5 }
})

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
      '/reset-password',
      '/email-otp/send-verification-otp',
      '/email-otp/check-verification-otp',
      '/email-otp/verify-email',
      '/email-otp/request-password-reset',
      '/email-otp/reset-password',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
      '/forget-password/email-otp'
    ],
    plugins: [
      magicLink({
        sendMagicLink: async ({ email, url }, ctx) => {
          const code = await codes.endpoints.createVerificationOTP({
            context: ctx!.context,
            body: { email, type: 'sign-in' }
          })
          await sendLogin({ email, url, code })
        },
        expiresIn: linkLifetime,
        storeToken: 'hashed',
        rateLimit: { window: 60, max: 5 }
      }),
      codes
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
