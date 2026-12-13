import { viewer } from '../utils/access'
import { database, sync, windowMinutes } from '../utils/store'
import { configured } from '../utils/vault'
import type { Library } from '../../shared/library'

export default defineEventHandler(async (event): Promise<Library> => {
  if (import.meta.dev && !process.env.DATABASE_URL) return (await import('../demo')).demo()
  const empty = { games: [], updated: null, synced: null, windowMinutes: windowMinutes() }
  if (!configured()) return { ...empty, state: 'unconfigured' }
  try {
    const user = await viewer(event)
    if (!user) return { ...empty, state: 'guest' }
    return { ...(await sync(await database(), user.id)), name: user.name }
  } catch {
    throw createError({ statusCode: 503, statusMessage: 'Library unavailable' })
  }
})
