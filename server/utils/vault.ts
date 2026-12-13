import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

export function configured() {
  return Boolean(
    process.env.DATABASE_URL &&
    (process.env.BETTER_AUTH_SECRET?.length ?? 0) >= 32 &&
    /^[0-9a-f]{64}$/i.test(process.env.SWITCHLOG_KEY ?? '')
  )
}

function key() {
  const value = process.env.SWITCHLOG_KEY
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) throw Error('Invalid encryption key')
  return Buffer.from(value, 'hex')
}

export const digest = (value: string) => createHash('sha256').update(value).digest('hex')

export function seal(value: string, context: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  cipher.setAAD(Buffer.from(context))
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')
}

export function unseal(value: string, context: string) {
  const data = Buffer.from(value, 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12))
  decipher.setAuthTag(data.subarray(12, 28))
  decipher.setAAD(Buffer.from(context))
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8')
}
