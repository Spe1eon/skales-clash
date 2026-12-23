import { useGroups } from '@renderer/hooks/use-groups'
import { useSelectProxy } from '@renderer/hooks/use-select-proxy'
import {
  cancelZapretScan,
  getZapretStatus,
  scanZapretProfiles,
  selectZapretProfile,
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
import { Activity, Power } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import useSWR from 'swr'
import { ZapretScanPanel } from './zapret-scan-panel'

const selectStyle =
  'h-8 min-w-0 w-full cursor-pointer rounded-lg border border-stroke bg-background px-2 text-sm text-foreground disabled:opacity-60'

function ServiceSelectors(): React.JSX.Element | null {
  const { groups } = useGroups()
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
    <div className="grid grid-cols-2 gap-3">
      {services.map((group) => (
        <label key={group.name} className="grid min-w-0 gap-1 text-xs text-muted-foreground">
          {/discord/i.test(group.name) ? 'Discord' : 'YouTube'}
          <select
            className={selectStyle}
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
                {name === 'DIRECT' ? '🔓 Без VPN' : name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  )
}

const profileKey = 'zapret.selectedProfile'

export function ZapretCard({ hasProfiles }: { hasProfiles: boolean }): React.JSX.Element | null {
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
  const scan = zapret.scan
  const scanning = scan?.state === 'running' || scan?.state === 'restoring'
  const enabled = active && !scanning
  const runningProfile = enabled ? zapret.profile : undefined
  const profile =
    runningProfile ??
    zapret.selected ??
    (selected && zapret.profiles.includes(selected) ? selected : zapret.profiles[0])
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
      className="flex flex-col gap-2.5 rounded-2xl border border-stroke bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Zapret</h2>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
            <span
              aria-hidden="true"
              className={
                enabled
                  ? 'size-2 shrink-0 rounded-full bg-success'
                  : 'size-2 shrink-0 rounded-full bg-muted-foreground'
              }
            />
            {t(`zapret.${scanning ? 'scanning' : zapret.state}`)}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={enabled}
          className={
            enabled
              ? 'border border-stroke-power-on bg-map-surface bg-radial-[at_30%_45%] from-gradient-start-power-on/60 to-gradient-end-power-on/60 font-semibold text-white hover:brightness-110'
              : 'border border-stroke-power-off bg-map-surface bg-radial-[at_30%_45%] from-gradient-start-power-off/50 to-gradient-end-power-off/50 font-semibold text-white hover:brightness-110'
          }
          disabled={pending || !profile}
          onClick={() => void change(active ? stopZapret : () => startZapret(profile))}
        >
          <Power aria-hidden="true" />
          {t(enabled ? 'zapret.stop' : 'zapret.start')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('zapret.checkProfiles')}
          title={t('zapret.checkProfiles')}
          disabled={!zapret.profiles.length}
          onClick={() => {
            setDialogOpen(true)
            if (!pending && !vpnActive && !scan) void change(scanZapretProfiles)
          }}
        >
          {appConfig?.compactHome ? <Activity /> : t('zapret.checkProfiles')}
        </Button>
      </div>
      <label className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="shrink-0">{t('zapret.profile')}</span>
        <select
          className={selectStyle}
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
      {hasProfiles && (controledMihomoConfig?.mode ?? 'rule') === 'rule' && <ServiceSelectors />}
      {zapret.error && !scanning && (
        <p role="alert" className="text-xs text-destructive">
          {zapret.error}
        </p>
      )}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[620px]">
          <DialogHeader>
            <DialogTitle>{t('zapret.checkProfiles')}</DialogTitle>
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
              onSelect={pending ? undefined : chooseProfile}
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
