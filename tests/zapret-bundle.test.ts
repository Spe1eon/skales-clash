import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { stageZapretBundle } from '../src/main/sys/zapret-bundle'

it('reuses the existing WinDivert image when staging Zapret again', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'koala-zapret-'))
  const source = path.join(folder, 'source')
  const destination = path.join(folder, 'destination')
  try {
    await mkdir(path.join(source, 'bin'), { recursive: true })
    const drivers = ['WinDivert64.sys', 'WinDivert.dll', 'winws2.exe', 'cygwin1.dll']
    for (const name of drivers) await writeFile(path.join(source, 'bin', name), name)
    await writeFile(path.join(source, 'general.bat'), 'profile')
    await stageZapretBundle(source, destination)

    const driver = path.join(destination, 'bin', 'WinDivert64.sys')
    const oldTime = new Date('2020-01-01T00:00:00Z')
    await utimes(driver, oldTime, oldTime)
    await writeFile(path.join(destination, 'general.bat'), 'stale profile')
    await stageZapretBundle(source, destination)

    expect(await readFile(driver, 'utf8')).toBe('WinDivert64.sys')
    expect((await stat(driver)).mtimeMs).toBe(oldTime.getTime())
    expect(await readFile(path.join(destination, 'general.bat'), 'utf8')).toBe('profile')

    await writeFile(driver, 'local replacement')
    await expect(stageZapretBundle(source, destination)).rejects.toThrow('WinDivert64.sys')
    expect(await readFile(driver, 'utf8')).toBe('local replacement')
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
