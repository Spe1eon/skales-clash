interface Selector {
  name: string
  type: string
  proxies?: string[]
  hidden?: boolean
  'include-all'?: boolean
}

// Adapt older Skales subscriptions at runtime. Other profiles and the source YAML
// are left alone. Remnawave supplies the VPN nodes after the explicit choices.
export function applyServiceRoutes(profile: {
  'proxy-groups'?: Selector[]
  rules?: string[]
}): void {
  const groups = profile['proxy-groups']
  if (!Array.isArray(groups)) return
  const direct = groups.find((g) => g?.name === '🔓 Без VPN')
  if (direct?.type !== 'select' || direct.proxies?.length !== 1 || direct.proxies[0] !== 'DIRECT')
    return

  for (const group of groups) {
    if (group?.type !== 'select' || !Array.isArray(group.proxies)) continue
    if (group.name === '🎮 Игры' && group.proxies.includes(direct.name)) {
      // Retain a valid target for existing rules, including user-defined rules.
      group.hidden = true
      group.proxies = [direct.name]
      group['include-all'] = false
    }
    if (!['💬 Discord', '📺 Youtube', '📺 YouTube'].includes(group.name)) continue
    if (
      group.proxies.length &&
      !group.proxies.includes(direct.name) &&
      !group.proxies.includes('DIRECT')
    ) {
      group.proxies = [...group.proxies, direct.name]
    }
  }

  const rules = profile.rules
  if (!Array.isArray(rules)) return
  // Voice and desktop traffic must match even when Windows reports Discord.exe.
  for (const process of ['discord', 'vesktop']) {
    const index = rules.indexOf(`PROCESS-NAME-REGEX,${process},💬 Discord`)
    if (index >= 0) rules[index] = `PROCESS-NAME-REGEX,(?i)${process},💬 Discord`
  }
  const block = rules.indexOf('AND,((NETWORK,UDP),(DST-PORT,443/853)),REJECT-DROP')
  const youtube = rules.findIndex(
    (rule) => rule === 'RULE-SET,youtube,📺 Youtube' || rule === 'RULE-SET,youtube,📺 YouTube'
  )
  if (block >= 0 && youtube > block) rules.splice(block, 0, ...rules.splice(youtube, 1))
}
