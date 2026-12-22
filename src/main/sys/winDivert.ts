import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { appendFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
const options = { windowsHide: true, timeout: 5000 }

export function ownsDriver(image: string, candidates: string[]): boolean {
  const file = image
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/^\\(?:\?\?|\\\?)\\/, '')
  return (
    path.win32.isAbsolute(file) &&
    candidates.some(
      (candidate) =>
        path.win32.normalize(file).toLowerCase() === path.win32.normalize(candidate).toLowerCase()
    )
  )
}

// WinDivert is shared system-wide. Never stop an unrelated installation or unload
// between profiles. A failed check is a reason to leave the driver alone.
export async function releaseWinDivert(folders: string[], log: string): Promise<void> {
  const drivers = folders
    .map((dir) => path.join(dir, 'bin', 'WinDivert64.sys'))
    .filter((file) => existsSync(file))
  if (!drivers.length) return
  try {
    const { stdout } = await run(
      path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        String.raw`
        [Console]::OutputEncoding = [Text.Encoding]::UTF8
        [Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Services\WinDivert', 'ImagePath', '')
      `
      ],
      options
    )
    if (!ownsDriver(stdout, drivers)) return
    const clients = await run(
      path.join(system, 'tasklist.exe'),
      ['/M', 'WinDivert.dll', '/FO', 'CSV', '/NH'],
      options
    )
    if (/^"/m.test(clients.stdout) || clients.stderr.trim()) return
    await run(path.join(system, 'sc.exe'), ['stop', 'WinDivert'], options)
  } catch (error) {
    // The service may already have stopped or been removed.
    if ([1060, 1062].includes((error as { code: number }).code)) return
    await appendFile(log, `[WinDivert] ${String(error)}\n`).catch(() => {})
  }
}
