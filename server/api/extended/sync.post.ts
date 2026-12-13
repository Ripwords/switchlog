import { requirePlayer } from '../../utils/access'
import { database, windowMinutes } from '../../utils/store'
import { syncHistory } from '../../utils/extended'
import { validMonth } from '../../../shared/calendar'

export default defineEventHandler(async (event) => {
  const id = await requirePlayer(event)
  const { month } = (await readBody(event)) || {}
  if (
    month !== undefined &&
    (!validMonth(month) || month < '2017-03' || month > new Date().toISOString().slice(0, 7))
  )
    throw createError({ statusCode: 400, statusMessage: 'Invalid report month' })
  return syncHistory(database(), id, windowMinutes(), month)
})
