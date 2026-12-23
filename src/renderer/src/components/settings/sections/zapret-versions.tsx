import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import useSWR from 'swr'
import { Button } from '@renderer/components/ui/button'
import {
  checkZapretUpdate,
  getZapretStatus,
  installZapretUpdate,
  rollbackZapretUpdate
} from '@renderer/utils/ipc'
import { Group } from '../ui'

export function ZapretVersions(): React.JSX.Element | null {
  const { t } = useTranslation()
  const { data, mutate } = useSWR('zapret-status', getZapretStatus, { refreshInterval: 5000 })
  const [busy, setBusy] = useState(false)
  if (!data?.available) return null

  const blocked =
    busy || data.updating || data.scan?.state === 'running' || data.scan?.state === 'restoring'
  const update = data.updateVersion
  const change = async (action: () => Promise<void>, checking = false): Promise<void> => {
    setBusy(true)
    try {
      await action()
      const current = await mutate()
      if (checking && !current?.updateVersion) toast.info(t('zapret.noUpdate'))
    } catch (error) {
      toast.error(String(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Group title="Zapret">
      <div className="flex flex-col gap-3 p-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-sm font-medium">
            {t('zapret.currentVersion', { version: data.version })}
          </span>
          {update && (
            <span className="text-sm text-muted-foreground">
              {t('zapret.updateAvailable', { version: update })}
            </span>
          )}
        </div>
        {data.state === 'running' && (update || data.rollbackVersion) && (
          <p className="text-xs text-muted-foreground">{t('zapret.versionRestart')}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {update ? (
            <Button
              size="sm"
              disabled={blocked}
              onClick={() => void change(() => installZapretUpdate(update))}
            >
              {t(data.updating ? 'zapret.versionBusy' : 'zapret.installVersion', {
                version: update
              })}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={blocked}
              onClick={() => void change(checkZapretUpdate, true)}
            >
              {t('zapret.checkVersion')}
            </Button>
          )}
          {data.rollbackVersion && (
            <Button
              size="sm"
              variant="outline"
              disabled={blocked}
              onClick={() => void change(rollbackZapretUpdate)}
            >
              {t('zapret.rollbackVersion', { version: data.rollbackVersion })}
            </Button>
          )}
        </div>
      </div>
    </Group>
  )
}
