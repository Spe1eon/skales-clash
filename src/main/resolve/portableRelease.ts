interface Release {
  tag_name: string
  draft: boolean
  body?: string
  assets: { name: string; state: string }[]
}

function parts(version: string): number[] | undefined {
  return /^(\d+)\.(\d+)\.(\d+)-zapret\.(\d+)$/.exec(version)?.slice(1).map(Number)
}

function newer(a: number[], b: number[]): boolean {
  const index = a.findIndex((value, i) => value !== b[i])
  return index !== -1 && a[index] > b[index]
}

// Portable builds are GitHub prereleases. The stable channel's latest.yml never lists them.
export function portableRelease(releases: Release[], installed: string): AppVersion | undefined {
  const current = parts(installed)
  if (!current || !Array.isArray(releases)) throw new Error('Invalid portable release metadata')
  let best: number[] | undefined
  let latest: AppVersion | undefined
  for (const release of releases) {
    if (release.draft || !release.tag_name?.startsWith('v')) continue
    const version = release.tag_name.slice(1)
    const numbers = parts(version)
    if (!numbers || (best && !newer(numbers, best))) continue
    const file = `Skales-Clash-${numbers.slice(0, 3).join('.')}-r${numbers[3]}-win-x64.zip`
    if (!release.assets?.some((asset) => asset.name === file && asset.state === 'uploaded'))
      continue
    best = numbers
    latest = {
      version,
      changelog: release.body ?? '',
      portableUrl: `https://github.com/Spe1eon/skales-clash/releases/download/v${version}/${file}`
    }
  }
  if (!best) throw new Error('No Windows x64 portable releases found on GitHub')
  return newer(best, current) ? latest : undefined
}
