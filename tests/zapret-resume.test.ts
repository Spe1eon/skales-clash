import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { getZapretStatus, restoreZapret, startZapret, stopZapret } from '../src/main/sys/zapret'
import { patchAppConfig } from '../src/main/config/app'

vi.mock('../src/main/config/app', () => ({ patchAppConfig: vi.fn() }))
vi.mock('../src/main/config/controledMihomo', () => ({}))
vi.mock('../src/main/core/mihomoApi', () => ({}))
vi.mock('../src/main/core/status', () => ({}))
vi.mock('../src/main/sys/zapret-isolation', () => ({
  isZapretEdition: true,
  setZapretIsolation: vi.fn()
}))
vi.mock('../src/main/sys/zapret-bundle', () => ({ stageZapretBundle: vi.fn() }))
vi.mock('../src/main/sys/winDivert', () => ({ releaseWinDivert: vi.fn() }))
vi.mock('../src/main/utils/dirs', () => ({
  dataDir: () => '.',
  exeDir: () => '.',
  resourcesDir: () => '.'
}))
vi.mock('fs', () => ({ createWriteStream: () => new PassThrough() }))
vi.mock('fs/promises', () => ({
  readdir: async () =>
    ['general.bat', 'general (ALT).bat'].map((name) => ({ name, isFile: () => true }))
}))
vi.mock('child_process', () => ({
  execFile: vi.fn(),
  spawn: () => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough()
    })
    queueMicrotask(() => child.stdout.write('SKALES_ZAPRET_READY\n'))
    child.stdin.once('finish', () => child.emit('close', 0))
    return child
  }
}))

it('resumes the last successful profile after exit and forgets it on explicit stop', async () => {
  const alt = 'general (ALT).bat'
  await startZapret('general.bat')
  await startZapret(alt)
  await expect(startZapret('missing.bat')).rejects.toThrow()
  await stopZapret()
  expect(patchAppConfig).toHaveBeenCalledTimes(2)
  expect(patchAppConfig).toHaveBeenLastCalledWith({
    zapretResumeProfile: alt,
    zapretSelectedProfile: alt
  })
  await restoreZapret(alt)
  expect(await getZapretStatus()).toMatchObject({ state: 'running', profile: alt })
  await stopZapret('user')
  expect(patchAppConfig).toHaveBeenLastCalledWith({ zapretResumeProfile: null })
  await restoreZapret(null)
  expect((await getZapretStatus()).state).toBe('idle')
})

it('reports a removed profile without blocking startup or running an unknown file', async () => {
  await restoreZapret('../other.bat')
  expect(await getZapretStatus()).toMatchObject({
    state: 'idle',
    error: expect.stringContaining('восстановить')
  })
})
