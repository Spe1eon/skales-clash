import { version } from '../../../package.json'

// Keep the identifier recognized by existing subscription servers.
export function getUserAgent(): string {
  return `koala-clash/${version}`
}
