import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import axios from 'axios'
import { expect, it, vi } from 'vitest'
import {
  downloadBundle,
  findBundleUpdate,
  loadBundle,
  updateAsset
} from '../src/main/sys/zapret-update'

function fixture() {
  const zip = new AdmZip()
  const version = '2.0.10'
  const prefix = 'zapret-discord-youtube-' + version + '/'
  for (const name of [
    'service.bat',
    'bin/winws2.exe',
    'bin/WinDivert64.sys',
    'bin/WinDivert.dll',
    'bin/cygwin1.dll',
    'lua/zapret-lib.lua',
    'lists/list-general.txt'
  ])
    zip.addFile(prefix + name, Buffer.from('fixture'))
  zip.addFile(
    prefix + 'general.bat',
    Buffer.from(
      'call service.bat status_zapret\r\ncall service.bat check_updates\r\nstart "zapret: %~n0" /min "%BIN%winws2.exe" fixture'
    )
  )
  const bytes = zip.toBuffer()
  const hash = createHash('sha256').update(bytes).digest('hex')
  const release = {
    tag_name: version,
    prerelease: false,
    draft: false,
    assets: [
      {
        name: 'zapret-discord-youtube-2.0.10.zip',
        state: 'uploaded',
        size: bytes.length,
        digest: 'sha256:' + hash
      }
    ]
  }
  return { bytes, hash, release }
}

it('only accepts newer stable Flowseal 2.x archives with a GitHub digest', () => {
  const { release } = fixture()
  expect(updateAsset(release, '2.0.9')?.version).toBe('2.0.10')
  expect(updateAsset(release, '2.1.0')).toBeUndefined()
  expect(updateAsset({ ...release, prerelease: true }, '2.0.0')).toBeUndefined()
  expect(updateAsset({ ...release, tag_name: '3.0.0' }, '2.0.0')).toBeUndefined()
  release.assets[0].digest = ''
  expect(() => updateAsset(release, '2.0.0')).toThrow()
})

it('validates, stages and reopens an update offline and rejects a tampered archive', async () => {
  const cache = await mkdtemp(path.join(os.tmpdir(), 'flowseal-test-'))
  const { release, bytes, hash } = fixture()
  const request = vi.spyOn(axios, 'get')
  try {
    request.mockResolvedValueOnce({ data: release }).mockResolvedValueOnce({ data: bytes })
    const found = await findBundleUpdate('2.0.0')
    expect(found?.version).toBe('2.0.10')
    // Discovery fetches metadata only. The archive is downloaded at the user's request.
    expect(request).toHaveBeenCalledTimes(1)
    await expect(readFile(path.join(cache, hash + '.zip'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    const update = await downloadBundle(cache, found!)
    expect(update.profiles).toEqual(['general.bat'])
    expect(await readFile(path.join(update.folder, 'general.bat'), 'utf8')).toBe(
      '"%BIN%winws2.exe" fixture'
    )
    expect((await loadBundle(cache, update)).version).toBe('2.0.10')
    expect(request).toHaveBeenCalledTimes(2)
    await writeFile(path.join(cache, hash + '.zip'), 'changed')
    await expect(loadBundle(cache, update)).rejects.toThrow('Invalid Flowseal archive')
  } finally {
    await rm(cache, { recursive: true, force: true })
  }
})
