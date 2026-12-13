import { validDay } from '../../shared/calendar'
import { viewer } from '../utils/access'
import { database, historyFor } from '../utils/store'

export default defineEventHandler(async (event) => {
  const { before } = getQuery(event)
  if (before !== undefined && !validDay(before))
    throw createError({ statusCode: 400, statusMessage: 'Expected a date in YYYY-MM-DD format' })
  if (import.meta.dev && !process.env.DATABASE_URL)
    return (await import('../demo')).sampleHistory().filter((row) => !before || row.date < before)
  const user = await viewer(event)
  if (!user) throw createError({ statusCode: 401 })
  return historyFor(database(), user.id, before)
})
