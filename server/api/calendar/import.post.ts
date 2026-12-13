import { archiveLimit, importDays } from '../../../shared/archive'
import { requirePlayer } from '../../utils/access'
import { database, addCalendarDays } from '../../utils/store'

export default defineEventHandler(async (event) => {
  const id = await requirePlayer(event)
  if (Number(getHeader(event, 'content-length')) > archiveLimit) throw createError({ statusCode: 413 })
  const raw = await readRawBody(event, false)
  if (!raw || raw.length > archiveLimit) throw createError({ statusCode: 413 })
  let days
  try {
    days = importDays(JSON.parse(raw.toString('utf8')))
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid calendar export' })
  }
  return addCalendarDays(database(), id, days)
})
