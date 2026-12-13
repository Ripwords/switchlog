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
  date: string
  title: string
  minutes: number
}
export interface Library {
  name?: string
  games: Game[]
  synced: string | null
  updated: string | null
  state: 'ready' | 'demo' | 'syncing' | 'failed' | 'unconfigured' | 'reconnect' | 'guest' | 'unlinked'
  windowMinutes: number
}
