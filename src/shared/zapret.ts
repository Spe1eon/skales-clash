export interface ZapretStatus {
  available: boolean
  profiles: string[]
  profile?: string
  parallel: boolean
  state: 'idle' | 'starting' | 'running' | 'stopping'
  error?: string
  scan?: ZapretScan
}

export interface ZapretCheck {
  profile: string
  apiMs: number | null
  gatewayMs: number | null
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
