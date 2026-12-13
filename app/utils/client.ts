import { createAuthClient } from 'better-auth/vue'
import { magicLinkClient } from 'better-auth/client/plugins'

function createClient() {
  return createAuthClient({ plugins: [magicLinkClient()] })
}

let client: ReturnType<typeof createClient> | undefined

export function authClient() {
  return (client ??= createClient())
}
