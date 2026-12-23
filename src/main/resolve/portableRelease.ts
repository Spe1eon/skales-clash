interface Release {
  tag_name: string
  draft: boolean
  prerelease: boolean
  body?: string
  assets: { name: string; state: string; digest?: string; size?: number }[]
}

function parts(version: string): number[] | undefined {
  return /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)
}

function newer(a: number[], b: number[]): boolean {
  const index = a.findIndex((value, i) => value !== b[i])
  return index !== -1 && a[index] > b[index]
}

// The original 1.7.5-zapret builds predate Skales 1.0.0 and are never stable upgrades.
type PortableVersion = AppVersion & { sha256?: string; size?: number }
export function portableRelease(
  releases: Release[],
  installed: string
): PortableVersion | undefined {
  const stableBase = installed.replace(/-test\.[1-9]\d*$/, '')
  const current = parts(stableBase)
  if (!current || !Array.isArray(releases)) throw new Error('Invalid portable release metadata')
  let best: number[] | undefined
  let latest: PortableVersion | undefined
  for (const release of releases) {
    if (release.draft || release.prerelease || !release.tag_name?.startsWith('v')) continue
    const version = release.tag_name.slice(1)
    const numbers = parts(version)
    if (!numbers || (best && !newer(numbers, best))) continue
    const asset = [`Skales-Clash-${version}-win-x64.zip`, `Skales-Clash-${version}.zip`]
      .map((file) => release.assets?.find((a) => a.name === file && a.state === 'uploaded'))
      .find(Boolean)
    if (!asset) continue
    best = numbers
    latest = {
      version,
      sha256: /^sha256:([a-f0-9]{64})$/i.exec(asset.digest ?? '')?.[1],
      size: Number.isSafeInteger(asset.size) && asset.size! > 0 ? asset.size : undefined,
      changelog: release.body ?? '',
      portableUrl: `https://github.com/Spe1eon/skales-clash/releases/download/v${version}/${asset.name}`
    }
  }
  if (!best) throw new Error('No Windows x64 portable releases found on GitHub')
  return newer(best, current) || (stableBase !== installed && latest?.version === stableBase)
    ? latest
    : undefined
}
