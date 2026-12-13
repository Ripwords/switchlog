import type { Library } from '../../../shared/library'
import { requireViewer } from '../../utils/access'
import { database, manualSync } from '../../utils/store'

export default defineEventHandler(async (event): Promise<Library> => {
  const user = await requireViewer(event)
  const result = await manualSync(database(), user.id)
  if ('retryAfter' in result) {
    setResponseHeader(event, 'Retry-After', result.retryAfter)
    throw createError({
      statusCode: 429,
      statusMessage: 'Manual sync is cooling down',
      data: { retryAfter: result.retryAfter }
    })
  }
  return { ...result, name: result.name || user.name.trim() || 'Player' }
})
