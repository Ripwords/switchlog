import type { Activity } from './library.ts'

export const archiveLimit = 1024 * 1024
type RecordRow = { date: string; applicationId: string; title: string; minutes: number }

export function readArchive(input: unknown) {
  if (
    !input ||
    typeof input !== 'object' ||
    !('format' in input) ||
    input.format !== 'switchlog-calendar-v1' ||
    !('records' in input) ||
    !Array.isArray(input.records) ||
    !input.records.length ||
    input.records.length > 10000
  ) {
    throw Error('Invalid calendar export')
  }
  const latest = new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10)
  const records: RecordRow[] = []
  const seen = new Set<string>()
  const dates = new Set<string>()
  for (const row of input.records) {
    const { date, applicationId, title, minutes } = row || {}
    if (
      typeof date !== 'string' ||
      !/^20\d\d-\d\d-\d\d$/.test(date) ||
      date < '2017-03-03' ||
      date > latest ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      typeof applicationId !== 'string' ||
      !/^[A-F0-9]{16}$/.test(applicationId) ||
      typeof title !== 'string' ||
      title.length > 300 ||
      /[\x00-\x1f]/.test(title) ||
      !Number.isSafeInteger(minutes) ||
      minutes <= 0 ||
      minutes > 1440 ||
      seen.has(date + applicationId)
    ) {
      throw Error('Invalid game record')
    }
    dates.add(date)
    seen.add(date + applicationId)
    // Whitelist fields before crossing the browser boundary, even for modified exports.
    records.push({ date, applicationId, title: title.trim(), minutes })
  }
  const days = [...dates].sort()
  return { file: { format: input.format, records }, first: days[0]!, last: days.at(-1)!, days: days.length }
}

export function importDays(input: unknown) {
  const { file } = readArchive(input)
  const days: Record<string, Activity[]> = {}
  for (const record of file.records) {
    const { date, applicationId, title, minutes } = record
    ;(days[date] ??= []).push({ date, title: title || 'Game ' + applicationId, minutes, applicationId })
  }
  return days
}
