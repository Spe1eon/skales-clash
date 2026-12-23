import axios from 'axios'
import { createWriteStream } from 'node:fs'
import { appendFile, mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { preparePortableUpdate } from './portableHelper'
import { portableRelease } from './portableRelease'
import { dataDir, exeDir, isPortable } from '../utils/appPaths'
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
    await preparePortableUpdate(stage, version, sha256, signal)
  } catch (error) {
    if (stage) await rm(stage, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
    active = undefined
    if (signal.aborted) return status(0, false)
    const reason = error instanceof Error ? error.message : String(error)
    await appendFile(
      path.join(dataDir(), 'update.log'),
      `[${new Date().toISOString()}] ${app.getVersion()} -> ${version}: ${reason}\n`
    ).catch(() => {})
    status(0, false, reason)
    throw error
  }
  status(100, false)
  setNotQuitDialog()
  app.quit()
}
