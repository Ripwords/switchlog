import { createAuthClient } from 'better-auth/vue'

let client: ReturnType<typeof createAuthClient> | undefined

export function authClient() {
  return (client ??= createAuthClient())
}
