import { constants } from 'fs'
import { copyFile, cp, lstat, mkdir, readFile } from 'fs/promises'
import path from 'path'

const reusableBinaries = new Set(
  ['WinDivert64.sys', 'WinDivert.dll', 'winws2.exe', 'cygwin1.dll'].map((name) =>
    path.join('bin', name)
  )
)

async function stageBinary(source: string, destination: string): Promise<void> {
  const existing = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  if (!existing) {
    await copyFile(source, destination, constants.COPYFILE_EXCL)
    return
  }
  if (!existing.isFile()) {
    throw new Error(`Ожидался обычный файл Zapret: ${destination}`)
  }
  const [bundled, installed] = await Promise.all([readFile(source), readFile(destination)])
  if (!bundled.equals(installed)) {
    throw new Error(
      `Файл ${path.basename(destination)} отличается от поставки Skales Clash: ${destination}`
    )
  }
}

export async function stageZapretBundle(source: string, destination: string): Promise<void> {
  await mkdir(path.join(destination, 'bin'), { recursive: true })
  // Windows can keep WinDivert's image open after the last worker process exits.
  // Verify and reuse executables rather than letting fs.cp unlink them on restart.
  for (const relativePath of reusableBinaries) {
    await stageBinary(path.join(source, relativePath), path.join(destination, relativePath))
  }
  await cp(source, destination, {
    recursive: true,
    dereference: false,
    force: true,
    filter: (filename) => !reusableBinaries.has(path.relative(source, filename))
  })
}
