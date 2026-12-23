import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import {
  checkZapretUpdate,
  getZapretStatus,
  initializeZapret,
  installZapretUpdate,
  rollbackZapretUpdate,
  restoreZapret,
  scanZapretProfiles,
  startZapret,
  stopZapret
} from '../src/main/sys/zapret'
import { patchAppConfig } from '../src/main/config/app'
import { downloadBundle, findBundleUpdate, loadBundle } from '../src/main/sys/zapret-update'
import { stageZapretBundle } from '../src/main/sys/zapret-bundle'
import { runProfileScan } from '../src/main/sys/zapret-scan'
import type { ZapretScan } from '../src/shared/zapret'

vi.mock('../src/main/sys/zapret-update', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/main/sys/zapret-update')>()),
  cleanExpandedBundles: vi.fn(),
  legacyBundleRef: vi.fn(),
  downloadBundle: vi.fn(),
  findBundleUpdate: vi.fn(),
  loadBundle: vi.fn()
}))
vi.mock('../src/main/sys/zapret-scan', () => ({ runProfileScan: vi.fn() }))

vi.mock('../src/main/config/app', () => ({
  patchAppConfig: vi.fn(),
  getAppConfig: async () => ({})
}))
vi.mock('../src/main/config/controledMihomo', () => ({
  getControledMihomoConfig: async () => ({})
}))
vi.mock('../src/main/core/mihomoApi', () => ({}))
vi.mock('../src/main/core/status', () => ({ getCoreState: () => ({ status: 'stopped' }) }))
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
  appendFile: async () => {},
  readdir: async () =>
    ['general.bat', 'general (ALT).bat'].map((name) => ({ name, isFile: () => true }))
}))
vi.mock('child_process', () => ({
  execFile: vi.fn((_exe, _args, _options, callback) => callback(null, { stdout: '' })),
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

it('saves a completed scan and restores its rows after initialization', async () => {
  const result = { profile: 'general.bat', apiMs: 42, youtubeMs: 58 }
  vi.mocked(runProfileScan).mockImplementationOnce(async ({ onResult, restore }) => {
    onResult(result)
    await restore()
  })
  await scanZapretProfiles()
  const saved = vi.mocked(patchAppConfig).mock.lastCall?.[0].zapretSavedScan as ZapretScan
  expect(saved).toMatchObject({
    state: 'done',
    completedAt: expect.any(Number),
    version: '2.0.0',
    results: [result]
  })
  await initializeZapret({ zapretBundle: null, zapretSavedScan: saved } as AppConfig)
  expect((await getZapretStatus()).savedScan).toEqual(saved)
})

it('downloads only on install and can return to the preceding cached release', async () => {
  const profile = 'general.bat'
  const first = { version: '2.0.1', hash: 'a'.repeat(64), folder: 'first', profiles: [profile] }
  const second = { version: '2.0.2', hash: 'b'.repeat(64), folder: 'second', profiles: [profile] }
  const asset = (bundle: typeof first) => ({
    version: bundle.version,
    hash: bundle.hash,
    size: 1,
    url: 'https://example.test/flowseal.zip'
  })

  await startZapret(profile)
  vi.mocked(findBundleUpdate).mockResolvedValue(asset(first))
  await checkZapretUpdate()
  expect(await getZapretStatus()).toMatchObject({ version: '2.0.0', updateVersion: '2.0.1' })
  expect(downloadBundle).not.toHaveBeenCalled()

  vi.mocked(downloadBundle).mockResolvedValueOnce(first)
  await installZapretUpdate(first.version)
  vi.mocked(findBundleUpdate).mockResolvedValue(asset(second))
  vi.mocked(downloadBundle).mockResolvedValueOnce(second)
  await installZapretUpdate(second.version)
  expect(await getZapretStatus()).toMatchObject({
    version: '2.0.2',
    rollbackVersion: '2.0.1',
    state: 'running'
  })

  vi.mocked(loadBundle).mockResolvedValueOnce(first)
  await rollbackZapretUpdate()
  expect(await getZapretStatus()).toMatchObject({ version: '2.0.1', state: 'running' })
  expect(patchAppConfig).toHaveBeenLastCalledWith(
    expect.objectContaining({
      zapretBundle: { version: first.version, hash: first.hash },
      zapretResumeProfile: profile
    })
  )

  // A new release that fails to stage must not change the running version.
  vi.mocked(downloadBundle).mockResolvedValueOnce(second)
  vi.mocked(stageZapretBundle).mockRejectedValueOnce(new Error('driver locked'))
  await expect(installZapretUpdate(second.version)).rejects.toThrow('driver locked')
  expect(await getZapretStatus()).toMatchObject({ version: '2.0.1', state: 'running', profile })
  await stopZapret('user')
})
