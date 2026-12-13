import { createError, getHeader, type H3Event } from 'h3'
import { getSessionCookie } from 'better-auth/cookies'
import { configured } from './vault'

export const flowName = import.meta.dev ? 'link-flow' : '__Host-link-flow'
export const options = { httpOnly: true, sameSite: 'lax' as const, secure: !import.meta.dev, path: '/' }

export async function viewer(event: H3Event) {
  const headers = new Headers({ cookie: getHeader(event, 'cookie') ?? '' })
  // Cookie presence only skips unnecessary work. Better Auth still verifies every session.
  if (!getSessionCookie(headers) || !configured()) return null
  const { auth } = await import('./auth')
  const session = await auth().api.getSession({ headers })
  return session?.user ?? null
}

export async function requireViewer(event: H3Event) {
  if (getHeader(event, 'x-switchlog') !== '1' || getHeader(event, 'sec-fetch-site') === 'cross-site') {
    throw createError({ statusCode: 403 })
  }
  const user = await viewer(event)
  if (!user) throw createError({ statusCode: 401 })
  return user
}

export async function requirePlayer(event: H3Event) {
  return (await requireViewer(event)).id
}
