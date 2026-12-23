import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import { portableStartup } from '../src/main/sys/portableStartup'

// Only run on disposable Windows CI hosts. Never start the test task or touch a user's entry.
it.runIf(
  process.platform === 'win32' &&
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.SKALES_TEST_STARTUP === '1'
)(
  'registers, validates and removes an isolated portable login task',
  async () => {
    const name = 'Skales-Clash-test-' + randomUUID()
    const exe = join(tmpdir(), "Тест & user's folder", 'Skales Clash.exe')
    try {
      expect(await portableStartup('check', exe, name)).toBe(false)
      expect(await portableStartup('enable', exe, name)).toBe(true)
      expect(await portableStartup('enable', exe, name)).toBe(true)
      expect(await portableStartup('check', exe, name)).toBe(true)
      expect(await portableStartup('check', join(tmpdir(), 'Skales Clash.exe'), name)).toBe(false)
    } finally {
      expect(await portableStartup('disable', exe, name)).toBe(false)
      expect(await portableStartup('check', exe, name)).toBe(false)
    }
  },
  120000
)
