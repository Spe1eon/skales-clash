import { describe, expect, it } from 'vitest'
import { portableRelease } from '../src/main/resolve/portableRelease'

function release(version: string) {
  return {
    tag_name: `v${version}`,
    prerelease: false,
    draft: false,
    body: 'Notes',
    assets: [{ name: `Skales-Clash-${version}-win-x64.zip`, state: 'uploaded' }]
  }
}

describe('Windows portable updates', () => {
  it('does not replace 1.0.0 with a legacy Zapret preview', () => {
    const preview = {
      ...release('1.7.5-zapret.11'),
      prerelease: true,
      assets: [{ name: 'Skales-Clash-1.7.5-r11-win-x64.zip', state: 'uploaded' }]
    }
    expect(portableRelease([preview, release('1.0.0')], '1.0.0')).toBeUndefined()
  })
  it('compares stable versions numerically and returns the matching archive', () => {
    expect(portableRelease([release('1.0.10'), release('1.0.2')], '1.0.1')).toEqual({
      version: '1.0.10',
      changelog: 'Notes',
      portableUrl:
        'https://github.com/Spe1eon/skales-clash/releases/download/v1.0.10/Skales-Clash-1.0.10-win-x64.zip'
    })
  })
  it('only accepts a matching GitHub SHA-256 digest and positive archive size', () => {
    const next = release('1.0.2')
    const asset = next.assets[0]
    const sha256 = 'a'.repeat(64)
    const find = (digest: string, size: number) =>
      portableRelease([{ ...next, assets: [{ ...asset, digest, size }] }], '1.0.1')
    expect(find('sha256:' + sha256, 200)).toMatchObject({ sha256, size: 200 })
    expect(find('sha256:abc', 0)?.sha256).toBeUndefined()
    expect(find('md5:' + sha256, -1)?.size).toBeUndefined()
  })
  it('recognizes the shorter ZIP name used by the first stable release', () => {
    const first = release('1.0.0')
    first.assets[0].name = 'Skales-Clash-1.0.0.zip'
    expect(portableRelease([first], '0.9.9')?.portableUrl).toBe(
      'https://github.com/Spe1eon/skales-clash/releases/download/v1.0.0/Skales-Clash-1.0.0.zip'
    )
  })
  it('ignores drafts, previews, incomplete uploads and downgrades', () => {
    expect(
      portableRelease(
        [
          { ...release('2.0.0'), draft: true },
          { ...release('1.3.0'), prerelease: true },
          { ...release('1.2.0'), assets: [] },
          release('1.0.0')
        ],
        '1.1.0'
      )
    ).toBeUndefined()
  })
  it('keeps test builds opt-in and upgrades them to the matching stable release', () => {
    const test = { ...release('1.2.1-test.1'), prerelease: true }
    expect(portableRelease([release('1.2.0'), test], '1.2.0')).toBeUndefined()
    expect(portableRelease([release('1.2.0'), test], '1.2.1-test.1')).toBeUndefined()
    expect(
      portableRelease([release('1.2.0'), test, release('1.2.1')], '1.2.1-test.1')?.version
    ).toBe('1.2.1')
  })
  it('does not report success for an unusable release list', () => {
    expect(() => portableRelease([], '1.0.0')).toThrow()
  })
})
