import type { CalendarPage } from '../../shared/calendar'
import type { Library } from '../../shared/library'

const maxAge = 2 * 60_000
const maxMonths = 6

// One dashboard snapshot owns this cache. Never share it across requests or persist player data.
export function createCalendarPages(library?: Pick<Library, 'calendarFirst' | 'activity'> | null) {
  const expires = Date.now() + maxAge
  const pages = new Map<string, { page: CalendarPage; expires: number }>()
  const first = library?.calendarFirst
  const recent = library?.activity ?? []
  const oldest = recent.at(-1)?.date

  return {
    get(month: string): CalendarPage | undefined {
      const cached = pages.get(month)
      const now = Date.now()
      if (cached && cached.expires > now) return cached.page
      if (now >= expires || first === undefined) return

      // Activity contains the newest 30 whole play days, newest first. Its oldest
      // month might be truncated, even if there are 30 records for that month.
      if (first === null && !recent.length) return { first, activity: [] }
      if (oldest && (oldest === first || oldest <= month + '-01')) {
        return { first, activity: recent.filter((item) => item.date.startsWith(month + '-')) }
      }
    },
    set(month: string, page: CalendarPage) {
      pages.delete(month)
      if (pages.size >= maxMonths) pages.delete(pages.keys().next().value!)
      pages.set(month, { page, expires: Date.now() + maxAge })
    }
  }
}
