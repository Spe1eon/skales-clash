import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// The copy in resources will be replaced during the swap. Run an independent
// copy outside the swap, just as we do for the portable network components.
export async function preparePortableUpdate(
  stage: string,
  version: string,
  sha256: string,
  signal: AbortSignal
): Promise<void> {
  const root = path.dirname(stage)
  const name = 'SkalesUpdater.exe'
  const runtime = path.join(root, 'runtime')
  const helper = path.join(runtime, name)
  const temporary = path.join(stage, name)
  await mkdir(runtime, { recursive: true })
  await copyFile(path.join(root, 'resources', name), temporary)
  await rename(temporary, helper)
  signal.throwIfAborted()
  const child = spawn(helper, [String(process.pid), path.basename(stage), version, sha256], {
    cwd: root,
    detached: true,
    windowsHide: true,
    stdio: 'ignore'
  })
  let failure: Error | undefined
  child.once('error', (err) => {
    failure = err
  })
  const deadline = Date.now() + 180000
  try {
    for (;;) {
      signal.throwIfAborted()
      if (failure) throw failure
      if (child.exitCode !== null || child.signalCode !== null) {
        const reason = await readFile(path.join(stage, 'error'), 'utf8').catch(() => '')
        const code = child.signalCode ?? child.exitCode
        throw new Error(
          reason || `SkalesUpdater.exe завершился до установки (код ${code}). Скачайте ZIP вручную.`
        )
      }
      if (Date.now() > deadline)
        throw new Error(
          'SkalesUpdater.exe не ответил за 3 минуты. Проверьте свободное место на диске.'
        )
      if (existsSync(path.join(stage, 'ready'))) break
      await delay(200)
    }
    signal.throwIfAborted()
    await writeFile(path.join(stage, 'commit'), 'install')
    child.unref()
  } catch (error) {
    if (child.pid && child.exitCode === null) child.kill()
    throw error
  }
}
