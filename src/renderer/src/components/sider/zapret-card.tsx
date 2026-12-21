import {
  cancelZapretScan,
  getZapretStatus,
  scanZapretProfiles,
  startZapret,
  stopZapret
} from '@renderer/utils/ipc'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import { useControledMihomoConfig } from '@renderer/hooks/use-controled-mihomo-config'
import { isConnectionOn } from '@renderer/utils/connection'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { Zap } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import useSWR from 'swr'
import { ZapretScanPanel } from './zapret-scan-panel'

export function ZapretCard(): React.JSX.Element | null {
  const { t, i18n } = useTranslation()
  const { appConfig } = useAppConfig()
  const { controledMihomoConfig } = useControledMihomoConfig()
  const vpnActive = isConnectionOn(appConfig, controledMihomoConfig)
  const {
    data: zapret,
    error,
    mutate
  } = useSWR('zapret-status', getZapretStatus, {
    refreshInterval: (status) => (status?.available ? 1000 : 0)
  })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selected, setSelected] = useState<string>()
  const [busy, setBusy] = useState(false)

  if (!zapret?.available)
    return error ? (
      <p role="alert" className="text-sm text-destructive">
        {String(error)}
      </p>
    ) : null

  const active = zapret.state === 'running'
  const scan = zapret.scan
  const scanning = scan?.state === 'running' || scan?.state === 'restoring'
  const runningProfile = active && !scanning ? zapret.profile : undefined
  const profile = selected ?? runningProfile ?? zapret.profile ?? zapret.profiles[0]
  const pending = busy || scanning || zapret.state === 'starting' || zapret.state === 'stopping'
  const change = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      toast.error(String(error))
    } finally {
      setBusy(false)
      void mutate()
    }
  }

  return (
    <section
      aria-label="Zapret"
      className="flex flex-col gap-3 rounded-2xl border border-stroke bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Zap className="size-4 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Zapret</h2>
          <p className="truncate text-xs text-muted-foreground" role="status">
            {t(`zapret.${scanning ? 'scanning' : zapret.state}`)}
            {!scanning && profile && ` · ${(runningProfile ?? profile).replace(/\.bat$/, '')}`}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={pending || !profile}
          onClick={() => void change(active ? stopZapret : () => startZapret(profile))}
        >
          {t(active ? 'zapret.stop' : 'zapret.start')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!zapret.profiles.length}
          onClick={() => {
            setDialogOpen(true)
            if (!pending && !vpnActive && !scan) void change(scanZapretProfiles)
          }}
        >
          {t('zapret.checkProfiles')}
        </Button>
      </div>
      {zapret.error && !scanning && (
        <p role="alert" className="text-xs text-destructive">
          {zapret.error}
        </p>
      )}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('zapret.checkProfiles')}</DialogTitle>
            <DialogDescription>
              {t(vpnActive ? 'zapret.disconnectToScan' : 'zapret.scanDescription')}
            </DialogDescription>
          </DialogHeader>
          {scan && (
            <ZapretScanPanel
              scan={scan}
              russian={i18n.language.startsWith('ru')}
              selected={profile}
              onSelect={pending ? undefined : setSelected}
            />
          )}
          {scanning ? (
            <Button
              variant="outline"
              disabled={scan.state === 'restoring'}
              onClick={() => void cancelZapretScan().catch((error) => toast.error(String(error)))}
            >
              {t('zapret.cancelScan')}
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={pending || vpnActive || !zapret.profiles.length}
              onClick={() => void change(scanZapretProfiles)}
            >
              {t(scan ? 'zapret.rescan' : 'zapret.checkProfiles')}
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
