import type { ZapretCheck } from './zapret'

function score(row: ZapretCheck): number {
  return Number(row.apiMs !== null) + Number(row.youtubeMs !== null)
}

function delay(row: ZapretCheck): number {
  return (row.apiMs ?? 0) + (row.youtubeMs ?? 0)
}

export function rankProfiles(results: ZapretCheck[], complete: boolean) {
  return [...results]
    .sort(
      (a, b) =>
        score(b) - score(a) ||
        delay(a) - delay(b) ||
        a.profile.localeCompare(b.profile, 'en', { numeric: true })
    )
    .map((row, index) => {
      const count = score(row)
      const result =
        count === 0
          ? 'failed'
          : count === 1
            ? 'partial'
            : complete && index === 0
              ? 'recommended'
              : 'working'
      return { ...row, result } as const
    })
}
