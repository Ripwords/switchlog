import { auth } from '../../utils/auth'
import { configured } from '../../utils/vault'

export default defineEventHandler((event) => {
  if (!configured()) throw createError({ statusCode: 503 })
  return auth().handler(toWebRequest(event))
})
