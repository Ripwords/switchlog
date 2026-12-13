import { viewer } from '../utils/access'
import { database, sync, windowMinutes, historyFor } from '../utils/store'
import { configured } from '../utils/vault'
import type { Library } from '../../shared/library'

export default defineEventHandler(async (event): Promise<Library> => {
  if (import.meta.dev && !process.env.DATABASE_URL) return (await import('../demo')).demo()
  const empty = { games: [], updated: null, synced: null, windowMinutes: windowMinutes() }
  if (!configured()) return { ...empty, state: 'unconfigured' }
  let stage = 'session'
  try {
    const user = await viewer(event)
    if (!user) return { ...empty, state: 'guest' }
    stage = 'library'
    const db = database()
    const library = await sync(db, user.id)
    const activity = library.games.length ? await historyFor(db, user.id) : []
    return { ...library, activity, name: library.name || user.name.trim() || 'Player' }
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
    console.error('Switchlog request failed', {
      stage,
      code: /^[A-Z0-9_]{2,40}$/.test(code) ? code : 'UNKNOWN'
    })
    throw createError({ statusCode: 503, statusMessage: 'Library unavailable' })
  }
})
