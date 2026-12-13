import { viewer } from '../utils/access'
import { database, historyFor } from '../utils/store'

export default defineEventHandler(async (event) => {
  if (import.meta.dev && !process.env.DATABASE_URL) return (await import('../demo')).sampleHistory()
  const user = await viewer(event)
  if (!user) throw createError({ statusCode: 401 })
  return historyFor(await database(), user.id)
})
