import useSWR from 'swr'
import { useTranslation } from 'react-i18next'
import { useCoreLifecycleStore } from '@renderer/store/core-lifecycle-store'
import { getProviderName } from '@renderer/utils/delay-test'
import { delayColorClass } from '@renderer/utils/ping-display'
import { mihomoProxyDelay } from '@renderer/utils/ipc'

export function ServerDelay({
  group,
  profile
}: {
  group: ControllerMixedGroup
  profile?: string
}): React.JSX.Element | null {
  const { i18n } = useTranslation()
  const startedAt = useCoreLifecycleStore((state) => state.startedAt)
  const server = group.all.find((proxy) => proxy.name === group.now)
  const enabled = server && !['Direct', 'Reject', 'RejectDrop', 'Pass'].includes(server.type)
  const provider = server && getProviderName(server)
  const { data } = useSWR(
    enabled
      ? ['server-delay', startedAt, profile, group.name, server.name, provider, group.testUrl]
      : null,
    async () => {
      if (!server) return 0
      try {
        const { delay } = await mihomoProxyDelay(server.name, group.testUrl, provider)
        return delay ?? 0
      } catch {
        return 0
      }
    },
    { refreshInterval: 60000, dedupingInterval: 10000 }
  )
  if (!enabled) return null
  const ms = data ?? server.history?.at(-1)?.delay
  const ru = i18n.language.startsWith('ru')
  return (
    <span
      data-guide="server-delay"
      className={`shrink-0 text-xs tabular-nums ${ms === undefined ? 'text-muted-foreground' : delayColorClass(ms)}`}
    >
      {ms === undefined ? '…' : ms > 0 ? ms + (ru ? ' мс' : ' ms') : ru ? 'Нет ответа' : 'Timeout'}
    </span>
  )
}
