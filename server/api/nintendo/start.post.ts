import { requirePlayer, options, flowName } from '../../utils/access'
import { loginRequest } from '../../utils/login'
import { seal } from '../../utils/vault'

export default defineEventHandler(async (event) => {
  const id = await requirePlayer(event)
  const { url, state, verifier } = loginRequest()
  const challenge = seal(JSON.stringify({ state, verifier, expires: Date.now() + 600_000 }), 'link:' + id)
  setCookie(event, flowName, challenge, { ...options, maxAge: 600 })
  return { url }
})
