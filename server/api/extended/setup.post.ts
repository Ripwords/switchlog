import { randomBytes } from 'node:crypto'
import { requirePlayer, options } from '../../utils/access'
import { database } from '../../utils/store'
import { digest, seal, unseal } from '../../utils/vault'
import { connectHistory } from '../../utils/extended'
import { exchange, loginRequest } from '../../utils/login'
import { reportClient, reportProfiles, type ReportChoice } from '../../utils/reports'

type Stage =
  | { step: 'authorize'; state: string; verifier: string }
  | { step: 'device'; session: string; choices: string[] }
  | { step: 'profile'; session: string; device: string; choices: string[] }

const cookie = import.meta.dev ? 'history-setup' : '__Host-history-setup'
export default defineEventHandler(async (event) => {
  const player = await requirePlayer(event)
  const db = database()
  const input = await readBody(event)
  const nonce = getCookie(event, cookie)
  deleteCookie(event, cookie, options)
  async function stage(value: Stage) {
    const next = randomBytes(32).toString('base64url')
    const wrapped = seal(JSON.stringify(value), 'setup:' + player + ':' + next)
    const { rows } = await db.query(
      `INSERT INTO history_setup(player,nonce,payload,expires)
       SELECT id,$2,$3,now()+interval '10 minutes' FROM players WHERE id=$1
       ON CONFLICT(player) DO UPDATE SET nonce=excluded.nonce,payload=excluded.payload,expires=excluded.expires
       RETURNING player`,
      [player, digest(next), wrapped]
    )
    if (!rows.length) throw Error()
    setCookie(event, cookie, next, { ...options, maxAge: 600 })
  }
  try {
    if (input?.step === 'cancel' || input?.step === 'disconnect') {
      await db.query(
        `WITH cleared AS (DELETE FROM history_setup WHERE player=$1)
         DELETE FROM extended_history WHERE player=$1 AND $2`,
        [player, input.step === 'disconnect']
      )
      return { step: 'closed' as const }
    }
    if (input?.step === 'start' && input.consent === true) {
      const { url, state, verifier } = loginRequest(true)
      await stage({ step: 'authorize', state, verifier })
      return { step: 'authorize' as const, url }
    }
    if (!nonce) throw Error()
    // Each step is consumed exactly once, tied to the signed-in player and this browser.
    const { rows } = await db.query(
      `DELETE FROM history_setup WHERE player=$1 AND nonce=$2 AND expires>now() RETURNING payload`,
      [player, digest(nonce)]
    )
    if (!rows.length) throw Error()
    const flow = JSON.parse(unseal(String(rows[0]!.payload), 'setup:' + player + ':' + nonce)) as Stage
    if (input?.step !== flow.step) throw Error()
    const choices = (items: ReportChoice[]) => items.map((choice) => choice.name)
    if (flow.step === 'authorize') {
      if (typeof input.callback !== 'string' || input.callback.length > 4096) throw Error()
      const session = await exchange(input.callback.trim(), flow, fetch, true)
      const devices = await (await reportClient(session)).devices()
      if (!devices.length) return { step: 'empty' as const, reason: 'devices' as const }
      await stage({ step: 'device', session, choices: devices.map((row) => row.id) })
      return { step: 'device' as const, choices: choices(devices) }
    }
    if (!Number.isInteger(input.index) || !flow.choices[input.index]) throw Error()
    const chosen = flow.choices[input.index]!
    if (flow.step === 'device') {
      const profiles = await reportProfiles(await reportClient(flow.session), chosen)
      if (!profiles.length) return { step: 'empty' as const, reason: 'profiles' as const }
      await stage({
        step: 'profile',
        session: flow.session,
        device: chosen,
        choices: profiles.map((row) => row.id)
      })
      return { step: 'profile' as const, choices: choices(profiles) }
    }
    if (input.consent !== true) throw Error()
    await connectHistory(db, player, { session: flow.session, device: flow.device, profile: chosen })
    return { step: 'connected' as const }
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: 'Unable to connect Extended History. Restart setup.'
    })
  }
})
