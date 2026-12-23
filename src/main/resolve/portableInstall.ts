import axios from 'axios'
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import installer from './install-portable.ps1?raw'
import { portableRelease } from './portableRelease'
import { exeDir, isPortable } from '../utils/appPaths'
import { mainWindow, setNotQuitDialog } from '../windowState'
import { app } from 'electron'

let active: AbortController | undefined

export async function checkPortableUpdate(
  signal?: AbortSignal
): Promise<ReturnType<typeof portableRelease>> {
  const { data } = await axios.get('https://api.github.com/repos/Spe1eon/skales-clash/releases', {
    params: { per_page: 30 },
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'skales-clash' },
    timeout: 15000,
    signal
  })
  return portableRelease(data, app.getVersion())
}

export function cancelPortableUpdate(): void {
  active?.abort()
}

function status(progress: number, downloading = true, error?: string): void {
  mainWindow?.webContents.send('update-status', { downloading, progress, error })
  mainWindow?.setProgressBar(downloading ? progress / 100 : -1)
}

async function prepare(
  stage: string,
  version: string,
  sha256: string,
  signal: AbortSignal
): Promise<void> {
  const child = spawn(
    path.join(process.env.SystemRoot!, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', installer],
    {
      cwd: exeDir(),
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        SKALES_PARENT: String(process.pid),
        SKALES_STAGE: stage,
        SKALES_VERSION: version,
        SKALES_SHA256: sha256
      }
    }
  )
  let failure: Error | undefined
  child.once('error', (err) => {
    failure = err
  })
  const deadline = Date.now() + 180000
  try {
    for (;;) {
      signal.throwIfAborted()
      if (failure) throw failure
      if (child.exitCode !== null || child.signalCode !== null || Date.now() > deadline) {
        const reason = await readFile(path.join(stage, 'error'), 'utf8').catch(() => '')
        throw new Error(reason || 'Не удалось подготовить обновление Windows')
      }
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

export async function installPortableUpdate(version: string): Promise<void> {
  if (active) return
  const controller = new AbortController()
  active = controller
  const { signal } = controller
  let stage: string | undefined
  try {
    status(0)
    if (!isPortable()) throw new Error('Не найден файл PORTABLE')
    // Resolve the asset again here. The renderer only supplies the requested version.
    const release = await checkPortableUpdate(signal)
    if (!release?.portableUrl || version !== release.version)
      throw new Error('Проверьте обновления ещё раз')
    const { sha256, size } = release
    if (!sha256 || !size) throw new Error('GitHub не предоставил SHA-256 или размер архива')
    stage = await mkdtemp(path.join(exeDir(), '.skales-update-'))
    const response = await axios.get(release.portableUrl, {
      responseType: 'stream',
      signal,
      timeout: 60000,
      headers: { 'User-Agent': 'skales-clash' },
      onDownloadProgress: ({ loaded }) => {
        if (active === controller && !signal.aborted)
          status(Math.min(99, Math.floor((100 * loaded) / size)))
      }
    })
    const output = createWriteStream(path.join(stage, 'release.zip'), { flags: 'wx' })
    await pipeline(response.data, output, { signal })
    if (output.bytesWritten !== size) throw new Error('Неполная загрузка архива')
    status(100)
    await prepare(stage, version, sha256, signal)
  } catch (error) {
    if (stage) await rm(stage, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
    active = undefined
    if (signal.aborted) return status(0, false)
    status(0, false, error instanceof Error ? error.message : String(error))
    throw error
  }
  status(100, false)
  setNotQuitDialog()
  app.quit()
}
