import { authorized } from '../utils/authorization'
import { database, scheduled } from '../utils/store'
import { configured } from '../utils/vault'

export default defineEventHandler(async (event) => {
  if (!authorized(getHeader(event, 'authorization'))) throw createError({ statusCode: 401 })
  if (!configured()) throw createError({ statusCode: 503 })
  const summary = await scheduled(await database())
  if (summary.failed || summary.remaining) setResponseStatus(event, 502)
  return summary
})
