import { createAuthClient } from 'better-auth/vue'
import { emailOTPClient, magicLinkClient } from 'better-auth/client/plugins'

function createClient() {
  return createAuthClient({ plugins: [magicLinkClient(), emailOTPClient()] })
}

let client: ReturnType<typeof createClient> | undefined

export function authClient() {
  return (client ??= createClient())
}
