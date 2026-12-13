import { requirePlayer } from '../../utils/access'
import { database } from '../../utils/store'

export default defineEventHandler(async (event) => {
  const id = await requirePlayer(event)
  await database().query('DELETE FROM players WHERE id=$1', [id])
  return { ok: true }
})
