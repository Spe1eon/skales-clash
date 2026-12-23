import axios from 'axios'
import AdmZip from 'adm-zip'
import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ZapretBundleRef } from '../../shared/zapret'

export const bundledVersion = '2.0.0'
export const profileName = /^general(?: \([A-Z0-9 ]+\))?\.bat$/
const repository = 'Flowseal/zapret-discord-youtube'
const limit = 32 * 1024 * 1024
const request = {
  headers: { 'User-Agent': 'skales-clash' },
  timeout: 30000,
  maxContentLength: limit
}
const compatible = /^2\.\d{1,5}\.\d{1,5}$/
const versionNumber = (version: string): number => {
  const [, minor, patch] = version.split('.').map(Number)
  return minor * 100000 + patch
}
const hashPattern = /^[a-f0-9]{64}$/

interface Asset {
  name: string
  state: string
  size: number
  digest?: string
}
interface Release {
  tag_name: string
  prerelease: boolean
  draft: boolean
  assets: Asset[]
}

export interface Bundle extends ZapretBundleRef {
  folder: string
  profiles: string[]
}

interface BundleUpdate extends ZapretBundleRef {
  size: number
  url: string
}

export function updateAsset(release: Release, current: string): BundleUpdate | undefined {
  const version = release.tag_name
  if (release.draft || release.prerelease || !compatible.test(version)) return
  if (versionNumber(version) <= versionNumber(current)) return
  const name = `zapret-discord-youtube-${version}.zip`
  const asset = release.assets.find((item) => item.name === name && item.state === 'uploaded')
  const hash = asset?.digest?.match(/^sha256:([a-f0-9]{64})$/)?.[1]
  if (!asset || !hash || !(asset.size > 0 && asset.size <= limit))
    throw new Error('Unverified Flowseal release')
  return {
    version,
    hash,
    size: asset.size,
    url: `https://github.com/${repository}/releases/download/${version}/${name}`
  }
}

// Keep the same foreground ownership contract as scripts/stage-flowseal-zapret.py.
// Refuse an unfamiliar launcher rather than running detached processes.
function foreground(data: Buffer): Buffer {
  const script = data.toString('latin1')
  const setup = /^call service\.bat (?:status_zapret|check_updates)\r?\n/gm
  const launch = /^start "zapret: %~n0" \/min (?="%BIN%winws2\.exe")/gm
  if (script.match(setup)?.length !== 2 || script.match(launch)?.length !== 1)
    throw new Error('Unsupported Flowseal launcher')
  return Buffer.from(script.replace(setup, '').replace(launch, ''), 'latin1')
}

export async function unpackBundle(
  bytes: Buffer,
  version: string,
  hash: string,
  cache: string
): Promise<Bundle> {
  if (
    !compatible.test(version) ||
    !hashPattern.test(hash) ||
    bytes.length > limit ||
    createHash('sha256').update(bytes).digest('hex') !== hash
  )
    throw new Error('Invalid Flowseal archive')
  const entries = new AdmZip(bytes).getEntries()
  if (entries.length > 1024) throw new Error('Too many Flowseal entries')
  const prefix = `zapret-discord-youtube-${version}/`
  const files = new Map<string, Buffer>()
  let remaining = 128 * 1024 * 1024
  for (const entry of entries) {
    if (entry.isDirectory) continue
    const name = entry.entryName.slice(prefix.length)
    if (!entry.entryName.startsWith(prefix) || name.includes('..') || /[\\:\0]/.test(name))
      throw new Error('Invalid Flowseal path')
    const profile = profileName.test(name)
    if (!profile && name !== 'service.bat' && !/^(?:bin|lua|lists|utils)\/[\w .()-]+$/.test(name))
      continue
    remaining -= entry.header.size
    if (remaining < 0 || files.has(name)) throw new Error('Invalid Flowseal contents')
    const data = entry.getData()
    files.set(name, profile ? foreground(data) : data)
  }
  for (const name of [
    'general.bat',
    'service.bat',
    'bin/winws2.exe',
    'bin/WinDivert64.sys',
    'bin/WinDivert.dll',
    'bin/cygwin1.dll',
    'lua/zapret-lib.lua',
    'lists/list-general.txt'
  ]) {
    if (!files.get(name)?.length) throw new Error('Missing Flowseal file: ' + name)
  }
  await mkdir(cache, { recursive: true })
  const folder = await mkdtemp(path.join(cache, 'bundle-'))
  try {
    for (const [file, data] of files) {
      const target = path.join(folder, file)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, data, { flag: 'wx' })
    }
    return {
      folder,
      version,
      hash,
      profiles: [...files.keys()].filter((name) => profileName.test(name))
    }
  } catch (error) {
    await rm(folder, { recursive: true, force: true })
    throw error
  }
}

export async function cleanExpandedBundles(cache: string): Promise<void> {
  for (const entry of await readdir(cache, { withFileTypes: true }).catch(() => [])) {
    if (entry.isDirectory() && /^bundle-[a-zA-Z0-9]{6}$/.test(entry.name))
      await rm(path.join(cache, entry.name), { recursive: true, force: true }).catch(() => {})
  }
}

export async function legacyBundleRef(
  cache: string,
  runtimeRoot: string
): Promise<ZapretBundleRef | null> {
  const marker = await readFile(path.join(cache, 'current'), 'utf8').catch(() => '')
  const [version, hash] = marker.trim().split(' ')
  if (!compatible.test(version) || !hashPattern.test(hash)) return null
  // v1.2.0 wrote the marker at download time, even while the old version ran.
  // Only keep the cached version if it was already staged for use.
  try {
    await access(path.join(runtimeRoot, `flowseal-${version}`, 'bin', 'winws2.exe'))
    return { version, hash }
  } catch {
    return null
  }
}

export async function loadBundle(cache: string, ref: ZapretBundleRef): Promise<Bundle> {
  const { version, hash } = ref
  if (
    !compatible.test(version) ||
    !hashPattern.test(hash) ||
    versionNumber(version) <= versionNumber(bundledVersion)
  ) {
    throw new Error('Invalid Flowseal version reference')
  }
  const bytes = await readFile(path.join(cache, hash + '.zip'))
  return unpackBundle(bytes, version, hash, cache)
}

export async function findBundleUpdate(current: string): Promise<BundleUpdate | undefined> {
  const response = await axios.get<Release>(
    `https://api.github.com/repos/${repository}/releases/latest`,
    request
  )
  return updateAsset(response.data, current)
}

export async function downloadBundle(cache: string, asset: BundleUpdate): Promise<Bundle> {
  const { data } = await axios.get<Buffer>(asset.url, { ...request, responseType: 'arraybuffer' })
  if (data.length !== asset.size) throw new Error('Incomplete Flowseal download')
  const bundle = await unpackBundle(data, asset.version, asset.hash, cache)
  const zip = path.join(cache, asset.hash + '.zip')
  await writeFile(zip + '.tmp', data)
  await rename(zip + '.tmp', zip)
  return bundle
}
