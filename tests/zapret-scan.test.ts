import { expect, it } from 'vitest'
import { runProfileScan } from '../src/main/sys/zapret-scan'
import type { ZapretCheck } from '../src/shared/zapret'

it('checks every profile and restores the original profile after a failed candidate', async () => {
  const events: string[] = []
  const results: ZapretCheck[] = []

  await runProfileScan({
    profiles: ['general', 'broken', 'alt'],
    signal: new AbortController().signal,
    check: async (profile) => {
      if (profile === 'broken') throw new Error('Cannot start')
      return { profile, apiMs: 180, youtubeMs: 89 }
    },
    onProfile: (profile) => {
      events.push(profile)
    },
    onResult: (result) => {
      results.push(result)
    },
    restore: async () => {
      events.push('restore')
    }
  })

  expect(events).toEqual(['general', 'broken', 'alt', 'restore'])
  expect(results).toEqual([
    { profile: 'general', apiMs: 180, youtubeMs: 89 },
    { profile: 'broken', apiMs: null, youtubeMs: null, error: 'Cannot start' },
    { profile: 'alt', apiMs: 180, youtubeMs: 89 }
  ])
})

it('discards the interrupted candidate and restores the original profile on cancellation', async () => {
  const controller = new AbortController()
  const events: string[] = []
  const results: ZapretCheck[] = []

  await runProfileScan({
    profiles: ['general', 'interrupted', 'skipped'],
    signal: controller.signal,
    check: async (profile, signal) => {
      if (profile === 'interrupted') controller.abort()
      signal.throwIfAborted()
      return { profile, apiMs: 180, youtubeMs: 89 }
    },
    onProfile: (profile) => {
      events.push(profile)
    },
    onResult: (result) => {
      results.push(result)
    },
    restore: async () => {
      events.push('restore')
    }
  })

  expect(events).toEqual(['general', 'interrupted', 'restore'])
  expect(results.map((result) => result.profile)).toEqual(['general'])
})

it('recommends only a completed dual-service result and ranks partial coverage ahead of failure', async () => {
  const { rankProfiles } = await import('../src/shared/zapret-ranking')
  const checks = [
    { profile: 'none', apiMs: null, youtubeMs: null },
    { profile: 'youtube', apiMs: null, youtubeMs: 2 },
    { profile: 'slow', apiMs: 10, youtubeMs: 150 },
    { profile: 'best', apiMs: 60, youtubeMs: 65 }
  ]
  expect(rankProfiles(checks, true).map((r) => [r.profile, r.result])).toEqual([
    ['best', 'recommended'],
    ['slow', 'working'],
    ['youtube', 'partial'],
    ['none', 'failed']
  ])
  expect(rankProfiles(checks, false)[0].result).toBe('working')
  expect(rankProfiles(checks.slice(0, 2), true)[0].result).toBe('partial')
})
