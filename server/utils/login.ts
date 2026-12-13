import { createHash, randomBytes } from 'node:crypto'
import { accounts, clientId, headers } from './nintendo.ts'

const redirect = 'npf' + clientId + '://auth'

export function loginRequest() {
  const state = randomBytes(36).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    state,
    theme: 'login_form',
    scope: 'openid user user.mii user.email user.links[].id',
    response_type: 'session_token_code',
    session_token_code_challenge_method: 'S256',
    session_token_code_challenge: createHash('sha256').update(verifier).digest('base64url')
  })
  return { verifier, state, url: accounts + '/authorize?' + query }
}

export async function exchange(input: string, login: ReturnType<typeof loginRequest>, request = fetch) {
  if (!input.startsWith(redirect + '#')) throw Error('Unexpected sign-in redirect')
  const params = new URLSearchParams(input.slice(redirect.length + 1))
  const code = params.get('session_token_code')
  if (!code || params.get('state') !== login.state) throw Error('Sign-in session mismatch')
  const response = await request(accounts + '/api/session_token', {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
    headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      session_token_code: code,
      session_token_code_verifier: login.verifier
    })
  })
  if (!response.ok) throw Error('Session not authorized')
  const { session_token } = await response.json()
  if (typeof session_token !== 'string' || !/^[a-zA-Z0-9._~+/=-]+$/.test(session_token))
    throw Error('Invalid session')
  return session_token
}
