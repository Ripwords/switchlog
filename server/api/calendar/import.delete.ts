import { requirePlayer } from '../../utils/access'
import { database } from '../../utils/store'

export default defineEventHandler(async (event) => {
  const id = await requirePlayer(event)
  await database().query(
    "DELETE FROM play_days WHERE player=$1 AND extension IS NULL AND activity->0 ? 'applicationId'",
    [id]
  )
  return { ok: true }
})
