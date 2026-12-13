import { timingSafeEqual } from 'node:crypto'

export function authorized(header?: string, secret = process.env.CRON_SECRET) {
  if (!secret || !header) return false
  const actual = Buffer.from(header)
  const expected = Buffer.from('Bearer ' + secret)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
