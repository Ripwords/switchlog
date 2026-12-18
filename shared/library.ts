export interface Game {
  id: string
  title: string
  platform: string
  minutes: number
  first: string | null
  played: string | null
  days: number | null
  image: string | null
}

export interface Activity {
  extended?: boolean
  applicationId?: string
  gameId?: string
  image?: string | null
  date: string
  title: string
  minutes: number
}
export interface PlayerProfile {
  name: string | null
  avatar: string | null
}

export interface PlayStreak {
  first: string
  last: string
  days: number
}

export interface ExtendedStatus {
  state: 'pending' | 'syncing' | 'ready' | 'reconnect' | 'failed'
  months: number
  synced: string | null
  streaks: { latest: PlayStreak; longest: PlayStreak } | null
}
export interface RecentPlay {
  gameId: string
  minutes: number
  basis: 'today' | 'sinceSync'
  expiresAt: number
}

export interface Library {
  recentPlay?: RecentPlay
  extended?: ExtendedStatus
  avatar?: string | null
  calendarFirst?: string | null
  activity?: Activity[]
  name?: string
  games: Game[]
  synced: string | null
  updated: string | null
  state: 'ready' | 'demo' | 'syncing' | 'failed' | 'unconfigured' | 'reconnect' | 'guest' | 'unlinked'
  windowMinutes: number
  manualRetryAfter?: number
}
