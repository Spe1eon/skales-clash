import {
  cancelZapretScan,
  getZapretStatus,
  scanZapretProfiles,
  selectZapretProfile,
  startZapret,
  stopZapret
} from '@renderer/utils/ipc'
import { cn } from '@renderer/lib/utils'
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
import { ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import useSWR from 'swr'
import { ZapretScanPanel } from './zapret-scan-panel'

const selectStyle =
  'h-7 min-w-0 max-w-[65%] cursor-pointer rounded-md bg-card text-right text-xs text-foreground disabled:opacity-60'

const profileKey = 'zapret.selectedProfile'

export function ZapretCard(): React.JSX.Element | null {
  const { t, i18n } = useTranslation()
  const { appConfig } = useAppConfig()
  const compact = !!appConfig?.compactHome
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
  const [selected, setSelected] = useState(() => localStorage.getItem(profileKey))
  const [busy, setBusy] = useState(false)

  // Older versions saved the profile only in this window. Share it with the tray.
  useEffect(() => {
    if (
      zapret?.available &&
      !zapret.selected &&
      zapret.state === 'idle' &&
      selected &&
      zapret.profiles.includes(selected) &&
      !zapret.scan &&
      !busy
    ) {
      void selectZapretProfile(selected)
        .then(() => mutate())
        .catch(() => {})
    }
  }, [zapret, selected, busy, mutate])

  if (!zapret?.available)
    return error ? (
      <p role="alert" className="text-sm text-destructive">
        {String(error)}
      </p>
    ) : null

  const active = zapret.state === 'running'
  const scanning = zapret.scan?.state === 'running' || zapret.scan?.state === 'restoring'
  const scan = scanning ? zapret.scan : (zapret.savedScan ?? zapret.scan)
  const workingCount = zapret.savedScan?.results.filter(
    (row) => row.apiMs !== null && row.youtubeMs !== null && zapret.profiles.includes(row.profile)
  ).length
  const enabled = active && !scanning
  const runningProfile = enabled ? zapret.profile : undefined
  const profile =
    runningProfile ??
    zapret.selected ??
    (selected && zapret.profiles.includes(selected) ? selected : zapret.profiles[0])
  const pending =
    busy ||
    zapret.updating ||
    scanning ||
    zapret.state === 'starting' ||
    zapret.state === 'stopping'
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

  const chooseProfile = (name: string): void => {
    void change(async () => {
      await selectZapretProfile(name)
      setSelected(name)
      localStorage.setItem(profileKey, name)
    })
  }

  return (
    <section
      aria-label="Zapret"
      className="divide-y divide-stroke rounded-2xl border border-stroke bg-card"
    >
      <div className={cn('flex flex-wrap items-center gap-2 px-4', compact ? 'py-2' : 'py-3')}>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Zapret</h2>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
            <span
              aria-hidden="true"
              className={
                enabled
                  ? 'size-2 shrink-0 rounded-full bg-success'
                  : pending
                    ? 'size-2 shrink-0 rounded-full bg-muted-foreground'
                    : 'size-2 shrink-0 rounded-full bg-red-600/80 dark:bg-red-400/75'
              }
            />
            {t(`zapret.${scanning ? 'scanning' : zapret.state}`)}
          </p>
        </div>
        <Button
          size="sm"
          variant={active || zapret.state === 'starting' ? 'ghost' : 'destructive'}
          aria-pressed={enabled}
          className={
            active || zapret.state === 'starting'
              ? 'border border-stroke-power-on bg-map-surface bg-radial-[at_30%_45%] from-gradient-start-power-on/60 to-gradient-end-power-on/60 font-semibold text-white hover:brightness-110'
              : 'border border-red-500/35 bg-red-500/10 text-foreground hover:bg-red-500/15 font-semibold'
          }
          disabled={pending || !profile}
          onClick={() => void change(active ? stopZapret : () => startZapret(profile))}
        >
          {t(active ? 'zapret.stop' : 'zapret.start')}
        </Button>
      </div>
      <label
        className={cn(
          'flex items-center justify-between gap-3 px-4 py-1 text-sm text-muted-foreground',
          compact ? 'min-h-8' : 'min-h-9'
        )}
      >
        <span className="shrink-0">{t('zapret.profile')}</span>
        <select
          className={cn(selectStyle, compact && 'h-6')}
          value={profile}
          disabled={pending || !profile}
          onChange={(event) => chooseProfile(event.target.value)}
        >
          {zapret.profiles.map((name) => (
            <option key={name} value={name}>
              {name.replace(/\.bat$/, '')}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={cn(
          'flex w-full cursor-pointer items-center gap-2 rounded-b-2xl px-4 text-left text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-60',
          compact ? 'min-h-8 py-1.5' : 'min-h-10 py-2'
        )}
        disabled={!zapret.profiles.length}
        onClick={() => {
          setDialogOpen(true)
          if (!pending && !vpnActive && !scan) void change(scanZapretProfiles)
        }}
      >
        <span className="flex-1">{t('zapret.profileCheck')}</span>
        {workingCount !== undefined && (
          <span className="text-xs font-normal text-muted-foreground">
            {t('zapret.workingProfiles', { count: workingCount })}
          </span>
        )}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      {zapret.error && !scanning && (
        <p role="alert" className="px-4 py-2 text-xs text-destructive">
          {zapret.error}
        </p>
      )}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[620px]">
          <DialogHeader>
            <DialogTitle>{t('zapret.profileCheck')}</DialogTitle>
            <DialogDescription>
              {t(vpnActive ? 'zapret.disconnectToScan' : 'zapret.scanDescription')}
            </DialogDescription>
          </DialogHeader>
          {(!vpnActive || scan) && (
            <p className="rounded-lg bg-accent/50 px-3 py-2 text-sm text-foreground">
              {t('zapret.scanHint')}
            </p>
          )}
          {scan && (
            <ZapretScanPanel
              scan={scan}
              russian={i18n.language.startsWith('ru')}
              selected={profile}
              availableProfiles={zapret.profiles}
              currentVersion={zapret.version}
              onSelect={pending ? undefined : chooseProfile}
            />
          )}
          {scanning ? (
            <Button
              variant="outline"
              disabled={zapret.scan?.state === 'restoring'}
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
