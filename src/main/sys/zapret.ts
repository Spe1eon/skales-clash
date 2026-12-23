import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { createWriteStream } from 'fs'
import { readdir } from 'fs/promises'
import path from 'path'
import { createInterface } from 'readline'
import { promisify } from 'util'
import type { ZapretCheck, ZapretScan, ZapretStatus } from '../../shared/zapret'
import { get } from 'https'
import { getAppConfig, patchAppConfig } from '../config/app'
import { getControledMihomoConfig } from '../config/controledMihomo'
import { mihomoConfig } from '../core/mihomoApi'
import { getCoreState } from '../core/status'
import { dataDir, exeDir, resourcesDir } from '../utils/dirs'
import { isZapretEdition, setZapretIsolation } from './zapret-isolation'
import { stageZapretBundle } from './zapret-bundle'
import { releaseWinDivert } from './winDivert'
import { runProfileScan } from './zapret-scan'

const release = '2.0.0'
const runtimeDir = (): string => path.join(exeDir(), 'runtime', `flowseal-${release}`)

const profileName = /^general(?: \([A-Z0-9 ]+\))?\.bat$/
const runFile = promisify(execFile)
const status: ZapretStatus = {
  available: isZapretEdition,
  profiles: [],
  state: 'idle'
}
let worker: ChildProcessWithoutNullStreams | undefined
let workerDone: Promise<void> | undefined
let activation = 0
let operations: Promise<unknown> = Promise.resolve()
let scanController: AbortController | undefined

async function releaseDriver(): Promise<void> {
  if (!isZapretEdition || worker) return
  await releaseWinDivert(
    [runtimeDir(), path.join(dataDir(), `flowseal-${release}`)],
    path.join(dataDir(), 'zapret.log')
  )
}

function isScanning(): boolean {
  return status.scan?.state === 'running' || status.scan?.state === 'restoring'
}

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = operations.then(operation)
  operations = result.catch(() => {})
  return result
}

const bundledDir = (): string => path.join(resourcesDir(), 'zapret', 'flowseal')

export async function getZapretStatus(): Promise<ZapretStatus> {
  if (status.available && status.profiles.length === 0) {
    const files = await readdir(bundledDir(), { withFileTypes: true })
    status.profiles = files
      .filter((entry) => entry.isFile() && profileName.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) =>
        a === 'general.bat'
          ? -1
          : b === 'general.bat'
            ? 1
            : a.localeCompare(b, 'en', { numeric: true })
      )
  }
  return { ...status }
}

async function assertWindowsProxyOff(): Promise<void> {
  const registry = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
  const { stdout } = await runFile(registry, ['query', key], { windowsHide: true, timeout: 5000 })
  if (
    /^[ \t]*ProxyEnable[ \t]+REG_DWORD[ \t]+0x[0-9a-f]*[1-9a-f][0-9a-f]*\b/im.test(stdout) ||
    /^[ \t]*AutoConfigURL[ \t]+REG_\w+[ \t]+\S/m.test(stdout)
  ) {
    throw new Error('В Windows включён внешний прокси или PAC. Выключи его перед запуском Zapret.')
  }
}

async function startWorker(profile: string): Promise<void> {
  const { available, profiles } = await getZapretStatus()
  if (!available || !profiles.includes(profile)) throw new Error('Профиль Zapret недоступен.')
  if (status.state !== 'idle') throw new Error('Zapret уже запущен или переключается.')
  status.state = 'starting'
  status.profile = profile
  status.error = undefined
  const generation = ++activation
  setZapretIsolation(isScanning())
  try {
    const folder = runtimeDir()
    await stageZapretBundle(bundledDir(), folder)
    if (generation !== activation) return
    const logPath = path.join(dataDir(), 'zapret.log')
    const log = createWriteStream(logPath, { flags: 'a' })
    log.on('error', console.error)
    log.write(`\n[${new Date().toISOString()}] ${profile}\n`)
    const executable = path.join(resourcesDir(), 'zapret', 'skales-zapret-supervisor.exe')
    const child = spawn(executable, [profile], {
      cwd: folder,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    worker = child
    child.stdin.on('error', () => {})
    child.stderr.pipe(log, { end: false })
    child.stdout.pipe(log, { end: false })
    workerDone = new Promise((resolve) => {
      child.once('close', (code) => {
        if (worker === child) {
          if (status.state === 'running') {
            status.error = `Zapret завершился (код ${code}). Подробности в zapret.log.`
          }
          status.state = 'idle'
          worker = undefined
          setZapretIsolation(isScanning())
        }
        log.end()
        resolve()
      })
    })
    await new Promise<void>((resolve, reject) => {
      const lines = createInterface({ input: child.stdout })
      const timer = setTimeout(
        () => finish(new Error('Zapret не запустился вовремя. Подробности в zapret.log.')),
        11000
      )
      const finish = (error?: Error): void => {
        clearTimeout(timer)
        lines.close()
        if (error) reject(error)
        else resolve()
      }
      lines.on('line', (line) => {
        if (line === 'SKALES_ZAPRET_READY') finish()
      })
      child.once('error', (error) => finish(error))
      child.once('close', (code) =>
        finish(new Error(`Zapret завершился до запуска (код ${code}). Подробности в zapret.log.`))
      )
    })
    if (generation !== activation) return
    if (worker !== child) throw new Error('Zapret завершился. Подробности в zapret.log.')
    status.state = 'running'
  } catch (error) {
    if (generation !== activation) return
    await stopWorker()
    status.error = error instanceof Error ? error.message : String(error)
    throw error
  }
}

async function stopWorker(): Promise<void> {
  activation++
  const child = worker
  if (child) {
    status.state = 'stopping'
    child.stdin.end()
    const deadline = setTimeout(() => child.kill(), 2500)
    try {
      await workerDone
    } finally {
      clearTimeout(deadline)
    }
  }
  status.state = 'idle'
  setZapretIsolation(isScanning())
}

// Only explicit user actions change the desired state. Scans and shutdown
// temporarily stop workers and must leave the saved profile alone.
export function startZapret(profile: string): Promise<void> {
  return enqueue(async () => {
    const { available, profiles, state, profile: previous } = await getZapretStatus()
    if (!available || !profiles.includes(profile)) throw new Error('Профиль Zapret недоступен.')
    if (state !== 'running') await startWorker(profile)
    else if (previous !== profile) {
      await stopWorker()
      try {
        await startWorker(profile)
      } catch (error) {
        if (previous) await startWorker(previous).catch(console.error)
        throw new Error(
          `${error instanceof Error ? error.message : String(error)}${status.state === 'running' ? ' Предыдущий профиль восстановлен.' : ''}`,
          { cause: error }
        )
      }
    }
    await patchAppConfig({ zapretResumeProfile: profile })
  })
}

export function restoreZapret(profile?: string | null): Promise<void> {
  if (!isZapretEdition || !profile) return Promise.resolve()
  return enqueue(async () => {
    try {
      await startWorker(profile)
    } catch (error) {
      status.error =
        'Не удалось восстановить Zapret. ' +
        (error instanceof Error ? error.message : String(error))
    }
  })
}

export function stopZapret(reason: 'shutdown' | 'user' = 'shutdown'): Promise<void> {
  scanController?.abort()
  return enqueue(async () => {
    await stopWorker()
    try {
      if (reason === 'user') await patchAppConfig({ zapretResumeProfile: null })
    } finally {
      await releaseDriver()
    }
  })
}

export function prepareVpnConnection(): Promise<void> {
  if (!isZapretEdition) return Promise.resolve()
  scanController?.abort()
  return enqueue(async () => {})
}

function discordApi(signal?: AbortSignal): Promise<number | null> {
  return new Promise((resolve) => {
    // Keep the timeout for the whole connection, but measure only the HTTP
    // exchange after DNS, TCP and TLS setup. This is not a voice server RTT.
    let started: number | undefined
    const request = get(
      'https://discord.com/api/v10/gateway',
      { agent: false, signal },
      (response) => {
        response.resume()
        resolve(
          response.statusCode === 200 && started !== undefined
            ? Math.round(performance.now() - started)
            : null
        )
      }
    )
    request.once('socket', (socket) => {
      socket.once('secureConnect', () => {
        started = performance.now()
      })
    })
    const timeout = setTimeout(() => request.destroy(), 5000)
    request.once('close', () => {
      clearTimeout(timeout)
      resolve(null)
    })
    request.on('error', () => resolve(null))
  })
}

async function assertStandaloneCheck(): Promise<void> {
  const { proxyMode } = await getAppConfig()
  const { tun } = await getControledMihomoConfig()
  if (
    proxyMode ||
    tun?.enable ||
    (getCoreState().status === 'running' && (await mihomoConfig()).tun?.enable)
  ) {
    throw new Error('Для проверки профилей отключи обычное подключение VPN.')
  }
  await assertWindowsProxyOff()
}

async function probeDiscord(profile: string, signal?: AbortSignal): Promise<ZapretCheck> {
  const activeWorker = worker
  if (status.state !== 'running' || status.profile !== profile || !activeWorker) {
    throw new Error('Профиль Zapret не запущен.')
  }
  const apiMs = await discordApi(signal)
  if (activeWorker !== worker) throw new Error('Профиль завершился во время проверки.')
  return { profile, apiMs }
}

export function scanZapretProfiles(): Promise<void> {
  if (!isZapretEdition || scanController)
    return Promise.reject(new Error('Проверка уже запущена или недоступна.'))
  const controller = new AbortController()
  scanController = controller
  return enqueue(async () => {
    try {
      if (controller.signal.aborted) return
      const { profiles, state, profile: selected } = await getZapretStatus()
      if (!profiles.length) throw new Error('Профили Zapret не найдены.')
      await assertStandaloneCheck()
      if (controller.signal.aborted) return
      const previous = state === 'running' ? selected : undefined
      const scan: ZapretScan = { state: 'running', total: profiles.length, results: [] }
      status.scan = scan
      setZapretIsolation(true)
      try {
        await runProfileScan({
          profiles,
          signal: controller.signal,
          check: async (profile, signal) => {
            if (worker && status.profile !== profile) await stopWorker()
            signal.throwIfAborted()
            if (!worker) await startWorker(profile)
            signal.throwIfAborted()
            await assertStandaloneCheck()
            signal.throwIfAborted()
            const result = await probeDiscord(profile, signal)
            if (!signal.aborted) await assertStandaloneCheck()
            return result
          },
          onProfile: (profile) => {
            scan.current = profile
          },
          onResult: (result) => {
            scan.results.push(result)
          },
          restore: async () => {
            scan.state = 'restoring'
            scan.current = undefined
            if (worker && (!previous || status.profile !== previous)) await stopWorker()
            if (previous && !worker) await startWorker(previous)
            status.profile = selected
            scan.restoredProfile = previous
          }
        })
        scan.state = controller.signal.aborted ? 'cancelled' : 'done'
      } catch (error) {
        scan.state = 'failed'
        scan.error = `Не удалось восстановить исходный профиль. ${error instanceof Error ? error.message : String(error)}`
        throw error
      } finally {
        setZapretIsolation(false)
      }
    } finally {
      scanController = undefined
      await releaseDriver()
    }
  })
}

export async function cancelZapretScan(): Promise<void> {
  scanController?.abort()
}
