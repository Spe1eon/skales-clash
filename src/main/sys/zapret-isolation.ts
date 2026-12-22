import { existsSync } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

export const isZapretEdition =
  process.platform === 'win32' &&
  process.arch === 'x64' &&
  app?.isPackaged === true &&
  !!process.resourcesPath &&
  existsSync(path.join(process.resourcesPath, 'zapret', 'flowseal'))

let isolated = false

export function setZapretIsolation(enabled: boolean): void {
  isolated = enabled
}

export function assertMihomoTransportAllowed(): void {
  if (isolated) throw new Error('Сначала выключи Zapret, чтобы включить TUN или системный прокси.')
}
