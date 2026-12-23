export interface ZapretStatus {
  available: boolean
  version?: string
  updateVersion?: string
  rollbackVersion?: string
  updating?: boolean
  savedScan?: ZapretScan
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
  completedAt?: number
  version?: string
  restoredProfile?: string
  error?: string
}

export interface ZapretBundleRef {
  version: string
  hash: string
}
