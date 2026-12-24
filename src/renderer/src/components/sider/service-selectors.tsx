import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { cn } from '@renderer/lib/utils'
import { useGroups } from '@renderer/hooks/use-groups'
import { useSelectProxy } from '@renderer/hooks/use-select-proxy'

export function ServiceSelectors({ compact }: { compact: boolean }): React.JSX.Element | null {
  const { groups } = useGroups()
  const { t } = useTranslation()
  const selectProxy = useSelectProxy()
  const [saving, setSaving] = useState(false)
  const services = groups?.filter(
    (group) =>
      group.type === 'Selector' &&
      /^[^a-z0-9]*(discord|youtube)$/i.test(group.name.trim()) &&
      group.all.length > 0
  )
  if (!services?.length) return null
  return (
    <div className="divide-y divide-stroke">
      {services.map((group) => (
        <label
          key={group.name}
          className={cn(
            'flex items-center justify-between gap-3 px-4 py-1 text-sm text-muted-foreground',
            compact ? 'min-h-8' : 'min-h-9'
          )}
        >
          {/discord/i.test(group.name) ? 'Discord' : 'YouTube'}
          <select
            className={cn(
              'min-w-0 max-w-[65%] cursor-pointer rounded-md bg-card text-right text-xs text-foreground disabled:opacity-60',
              compact ? 'h-6' : 'h-7'
            )}
            value={group.now}
            disabled={saving}
            onChange={(event) => {
              setSaving(true)
              void selectProxy(group.name, event.target.value)
                .catch((error) => toast.error(String(error)))
                .finally(() => setSaving(false))
            }}
          >
            {group.all.map(({ name }) => (
              <option key={name} value={name}>
                {name === 'DIRECT' ? t('pages.home.withoutVpn') : name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  )
}
