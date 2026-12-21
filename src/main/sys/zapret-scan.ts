import type { ZapretCheck } from '../../shared/zapret'

interface ProfileScan {
  profiles: string[]
  signal: AbortSignal
  check: (profile: string, signal: AbortSignal) => Promise<ZapretCheck>
  onProfile: (profile: string) => void
  onResult: (result: ZapretCheck) => void
  restore: () => Promise<void>
}

export async function runProfileScan(scan: ProfileScan): Promise<void> {
  try {
    for (const profile of scan.profiles) {
      if (scan.signal.aborted) break
      scan.onProfile(profile)
      let result: ZapretCheck
      try {
        result = await scan.check(profile, scan.signal)
      } catch (error) {
        result = {
          profile,
          apiMs: null,
          gatewayMs: null,
          error: error instanceof Error ? error.message : String(error)
        }
      }
      if (!scan.signal.aborted) scan.onResult(result)
    }
  } finally {
    await scan.restore()
  }
}
