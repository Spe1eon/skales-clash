import { expect, it } from 'vitest'
import { applyServiceRoutes } from '../src/main/core/service-routes'

const block = 'AND,((NETWORK,UDP),(DST-PORT,443/853)),REJECT-DROP'
const youtube = 'RULE-SET,youtube,📺 Youtube'
const voice = 'AND,((NETWORK,UDP),(RULE-SET,discord-voice-ips,no-resolve)),💬 Discord'
const direct = '🔓 Без VPN'
const selector = (name: string, ...proxies: string[]) => ({ name, type: 'select', proxies })

it('keeps VPN first, gives both services a direct route and preserves the game selector and its rules', () => {
  const discord = { ...selector('💬 Discord', '🛡️ VPN'), 'include-all': true }
  const video = selector('📺 Youtube', '🛡️ VPN')
  const games = { ...selector('🎮 Игры', direct, '🛡️ VPN'), 'include-all': false }
  const originalGames = structuredClone(games)
  const profile = {
    'proxy-groups': [discord, video, games, selector(direct, 'DIRECT')],
    rules: [
      'PROCESS-NAME-REGEX,discord,💬 Discord',
      voice,
      'RULE-SET,steam,🎮 Игры',
      block,
      youtube,
      'MATCH,PROXY'
    ]
  }
  applyServiceRoutes(profile)
  applyServiceRoutes(profile)
  expect(discord.proxies).toEqual(['🛡️ VPN', direct])
  expect(discord['include-all']).toBe(true)
  expect(video.proxies).toEqual(['🛡️ VPN', direct])
  expect(games).toEqual(originalGames)
  expect(profile.rules).toEqual([
    'PROCESS-NAME-REGEX,(?i)discord,💬 Discord',
    voice,
    'RULE-SET,steam,🎮 Игры',
    youtube,
    block,
    'MATCH,PROXY'
  ])
})

it('leaves other subscriptions and existing direct options alone', () => {
  const profile = {
    'proxy-groups': [selector('💬 Discord', 'VPN'), selector('🎮 Игры', 'VPN')],
    rules: [block, youtube]
  }
  const original = structuredClone(profile)
  applyServiceRoutes(profile)
  expect(profile).toEqual(original)
  const updated = {
    'proxy-groups': [
      selector('📺 Youtube', 'VPN', direct),
      selector('💬 Discord', 'VPN', 'DIRECT'),
      selector(direct, 'DIRECT')
    ],
    rules: [youtube, block]
  }
  const saved = structuredClone(updated)
  applyServiceRoutes(updated)
  expect(updated).toEqual(saved)
})
