export interface ZapretStatus {
  available: boolean
  version?: string
  pendingVersion?: string
  selected?: string
  profiles: string[]
  profile?: string
  state: 'idle' | 'starting' | 'running' | 'stopping'
  error?: string
  scan?: ZapretScan
}

export interface ZapretCheck {
  profile: string
  apiMs: number | null
  youtubeMs: number | null
  error?: string
}

export interface ZapretScan {
  state: 'running' | 'restoring' | 'done' | 'cancelled' | 'failed'
  total: number
  current?: string
  results: ZapretCheck[]
  restoredProfile?: string
  error?: string
}
