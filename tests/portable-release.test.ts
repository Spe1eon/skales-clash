import { describe, expect, it } from 'vitest'
import { portableRelease } from '../src/main/resolve/portableRelease'

function release(revision: number, version = '1.7.5') {
  return {
    tag_name: `v${version}-zapret.${revision}`,
    prerelease: true,
    draft: false,
    body: 'Notes',
    assets: [{ name: `Skales-Clash-${version}-r${revision}-win-x64.zip`, state: 'uploaded' }]
  }
}

describe('Windows portable updates', () => {
  it('finds r8 from r7 including the published zip', () => {
    expect(portableRelease([release(8)], '1.7.5-zapret.7')).toEqual({
      version: '1.7.5-zapret.8',
      changelog: 'Notes',
      portableUrl:
        'https://github.com/Spe1eon/skales-clash/releases/download/v1.7.5-zapret.8/Skales-Clash-1.7.5-r8-win-x64.zip'
    })
  })
  it('orders revisions numerically and skips drafts and incomplete uploads', () => {
    expect(
      portableRelease(
        [release(10), release(9), { ...release(11), draft: true }, { ...release(12), assets: [] }],
        '1.7.5-zapret.9'
      )?.version
    ).toBe('1.7.5-zapret.10')
    expect(portableRelease([release(1, '1.8.0'), release(10)], '1.7.5-zapret.10')?.version).toBe(
      '1.8.0-zapret.1'
    )
  })
  it('does not downgrade or reinstall', () => {
    expect(portableRelease([release(7), release(8)], '1.7.5-zapret.8')).toBeUndefined()
    expect(portableRelease([release(7)], '1.7.5-zapret.8')).toBeUndefined()
  })
  it('does not report success for an unusable release list', () => {
    expect(() => portableRelease([], '1.7.5-zapret.8')).toThrow()
  })
})
