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

export interface Library {
  avatar?: string | null
  activity?: Activity[]
  name?: string
  games: Game[]
  synced: string | null
  updated: string | null
  state: 'ready' | 'demo' | 'syncing' | 'failed' | 'unconfigured' | 'reconnect' | 'guest' | 'unlinked'
  windowMinutes: number
}
