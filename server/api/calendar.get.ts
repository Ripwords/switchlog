import { validMonth, type CalendarPage } from '../../shared/calendar'
import { viewer } from '../utils/access'
import { calendarFor, database } from '../utils/store'

export default defineEventHandler(async (event): Promise<CalendarPage> => {
  const { month } = getQuery(event)
  if (!validMonth(month))
    throw createError({ statusCode: 400, statusMessage: 'Expected a month in YYYY-MM format' })
  if (import.meta.dev && !process.env.DATABASE_URL) {
    const records = (await import('../demo')).sampleHistory()
    return {
      first: records.at(-1)?.date ?? null,
      activity: records.filter((row) => row.date.startsWith(month))
    }
  }
  const user = await viewer(event)
  if (!user) throw createError({ statusCode: 401 })
  return calendarFor(database(), user.id, month)
})
