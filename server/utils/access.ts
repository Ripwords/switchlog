import { createError, getHeader, toWebRequest, type H3Event } from 'h3'
import { auth } from './auth'
import { configured } from './vault'

export const flowName = import.meta.dev ? 'link-flow' : '__Host-link-flow'
export const options = { httpOnly: true, sameSite: 'lax' as const, secure: !import.meta.dev, path: '/' }

export async function viewer(event: H3Event) {
  if (!configured()) return null
  const session = await auth().api.getSession({ headers: toWebRequest(event).headers })
  return session?.user ?? null
}

export async function requirePlayer(event: H3Event) {
  if (getHeader(event, 'x-switchlog') !== '1' || getHeader(event, 'sec-fetch-site') === 'cross-site') {
    throw createError({ statusCode: 403 })
  }
  const user = await viewer(event)
  if (!user) throw createError({ statusCode: 401 })
  return user.id
}
