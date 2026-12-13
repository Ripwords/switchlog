import { requirePlayer, flowName, options } from '../../utils/access'
import { exchange } from '../../utils/login'
import { account } from '../../utils/nintendo'
import { linkPlayer, database } from '../../utils/store'
import { unseal } from '../../utils/vault'

export default defineEventHandler(async (event) => {
  const id = await requirePlayer(event)
  const flow = getCookie(event, flowName)
  deleteCookie(event, flowName, options)
  const body = await readBody(event)
  if (!flow || typeof body?.callback !== 'string' || body.callback.length > 4096 || body.consent !== true) {
    throw createError({ statusCode: 400 })
  }
  try {
    const login = JSON.parse(unseal(flow, 'link:' + id))
    if (!(login.expires > Date.now())) throw Error()
    const credential = await exchange(body.callback.trim(), login)
    const player = await account(credential)
    await linkPlayer(database(), id, player.id, credential, player.profile)
    return { ok: true }
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: 'Unable to connect. Check account and restart sign-in.'
    })
  }
})
