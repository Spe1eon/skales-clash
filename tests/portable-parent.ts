// Bundle the production launcher for the Windows release test. Electron exits
// like the real parent after the commit marker, letting the installer proceed.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { preparePortableUpdate } from '../src/main/resolve/portableHelper'

const [stage, version, digest] = process.argv.slice(2)
preparePortableUpdate(stage, version, digest, new AbortController().signal).catch((err) => {
  writeFileSync(join(stage, 'parent-error'), String(err))
  process.exitCode = 1
})
