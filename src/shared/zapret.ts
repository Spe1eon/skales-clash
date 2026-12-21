export interface ZapretStatus {
  available: boolean
  profiles: string[]
  profile?: string
  parallel: boolean
  state: 'idle' | 'starting' | 'running' | 'stopping'
  error?: string
}

export interface ZapretCheck {
  profile: string
  apiMs: number | null
  gatewayMs: number | null
}
