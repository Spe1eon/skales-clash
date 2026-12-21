import {
  cancelZapretScan,
  checkZapretProfile,
  getZapretStatus,
  scanZapretProfiles,
  setZapretParallel,
  startZapret,
  stopZapret
} from '@renderer/utils/ipc'
import { useGroups } from '@renderer/hooks/use-groups'
import { useSelectProxy } from '@renderer/hooks/use-select-proxy'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import { useControledMihomoConfig } from '@renderer/hooks/use-controled-mihomo-config'
import { isConnectionOn } from '@renderer/utils/connection'
import type { ZapretCheck } from '../../../../shared/zapret'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { Switch } from '@renderer/components/ui/switch'
import { Spinner } from '@renderer/components/ui/spinner'
import { SlidersHorizontal, Zap } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import useSWR from 'swr'
import { ZapretScanPanel } from './zapret-scan-panel'

function ServiceSelectors(): React.JSX.Element | null {
  const { groups } = useGroups()
  const selectProxy = useSelectProxy()
  const [saving, setSaving] = useState(false)
  const services = groups?.filter(
    (group) =>
      group.type === 'Selector' &&
      ['💬 Discord', '📺 Youtube', '📺 YouTube'].includes(group.name) &&
      group.all.some((option) => option.name === '🔓 Без VPN')
  )
  if (!services?.length) return null
  return (
    <div className="mt-3 grid grid-cols-2 gap-3">
      {services.map((group) => (
        <label key={group.name} className="grid min-w-0 gap-1 text-xs font-medium text-blue-50">
          {group.name.includes('Discord') ? 'Discord' : 'YouTube'}
          <select
            className="h-9 w-full cursor-pointer truncate rounded-lg border border-white/20 bg-black/20 px-2 text-sm text-white disabled:opacity-60"
            disabled={saving}
            value={group.now}
            onChange={(event) => {
              setSaving(true)
              void selectProxy(group.name, event.target.value)
                .catch((error) => toast.error(String(error)))
                .finally(() => setSaving(false))
            }}
          >
            {group.all.map(({ name }) => (
              <option className="bg-card text-foreground" key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  )
}

export function ZapretCard({ hasProfiles }: { hasProfiles: boolean }): React.JSX.Element | null {
  const { t, i18n } = useTranslation()
  const { appConfig } = useAppConfig()
  const { controledMihomoConfig } = useControledMihomoConfig()
  const vpnActive = isConnectionOn(appConfig, controledMihomoConfig)
  const {
    data: zapret,
    error,
    mutate: refreshZapret
  } = useSWR('zapret-status', getZapretStatus, {
    refreshInterval: (status) => (status?.available ? 1000 : 0)
  })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedProfile, setSelectedProfile] = useState('general.bat')
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<Record<string, ZapretCheck>>({})
  const zapretActive = zapret?.state === 'running'
  const isRussian = i18n.language.startsWith('ru')

  if (error && !zapret)
    return (
      <p role="alert" className="text-destructive">
        {String(error)}
      </p>
    )
  if (!zapret?.available) return null
  const profile = zapret.profile ?? zapret.profiles[0]
  const scan = zapret.scan
  const scanning = scan?.state === 'running' || scan?.state === 'restoring'
  const result = results[selectedProfile]
  const pending = busy || scanning || zapret.state === 'starting' || zapret.state === 'stopping'
  const change = (action: () => Promise<unknown>): void => {
    setBusy(true)
    void action()
      .catch((error) => toast.error(String(error)))
      .finally(async () => {
        await refreshZapret()
        setBusy(false)
      })
  }

  return (
    <>
      <section aria-label="Zapret" className="skales-zapret rounded-3xl p-5 text-white">
        <div className="flex items-center gap-3">
          <div className="grid size-13 shrink-0 place-items-center rounded-2xl bg-white/18">
            {pending ? (
              <Spinner className="size-6" />
            ) : (
              <Zap className="size-6" fill={zapretActive ? 'currentColor' : 'none'} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-bold tracking-tight">Zapret</h2>
            <div className="flex items-center gap-2 text-sm text-blue-50" role="status">
              <span
                className={
                  zapretActive && !scanning
                    ? 'size-2 rounded-full bg-emerald-300'
                    : 'size-2 rounded-full bg-white/60'
                }
              />
              {t(`zapret.${scanning ? 'scanning' : zapret.state}`)}
            </div>
          </div>
          <Button
            className="h-11 cursor-pointer rounded-xl bg-white px-5 font-semibold text-[#101629] hover:bg-blue-50"
            disabled={pending || (!zapretActive && !profile)}
            onClick={() => change(zapretActive ? stopZapret : () => startZapret(profile))}
          >
            {t(zapretActive ? 'zapret.stop' : 'zapret.start')}
          </Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/20 pt-3">
          <button
            type="button"
            aria-label={t('zapret.settings')}
            className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg bg-white/15 px-3 py-2 text-sm font-medium hover:bg-white/25"
            onClick={() => {
              if (!scanning && profile) setSelectedProfile(profile)
              setDialogOpen(true)
            }}
          >
            <SlidersHorizontal className="size-4 shrink-0" />
            <span className="truncate">
              {t('zapret.profile')} · {profile?.replace(/\.bat$/, '') ?? '—'}
            </span>
          </button>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            {t('zapret.parallel')}
            <Switch
              checked={zapret.parallel}
              disabled={pending}
              className="cursor-pointer data-[state=unchecked]:bg-black/35! data-[state=checked]:bg-[#1660eb]! ring-1 ring-white/40"
              onCheckedChange={(enabled) => change(() => setZapretParallel(enabled))}
            />
          </label>
        </div>
        {hasProfiles && !zapret.parallel && (vpnActive || zapretActive) && (
          <p className="mt-3 text-xs text-blue-50">
            {vpnActive
              ? isRussian
                ? 'При запуске Zapret VPN отключится.'
                : 'Starting Zapret will disconnect the VPN.'
              : isRussian
                ? 'При подключении VPN Zapret выключится.'
                : 'Connecting the VPN will stop Zapret.'}
          </p>
        )}
        {hasProfiles &&
          zapret.parallel &&
          (controledMihomoConfig?.mode === 'global' ? (
            <p className="mt-3 text-xs text-blue-50">
              {isRussian
                ? 'Для выбора маршрутов Discord и YouTube включите режим «По правилам».'
                : 'Switch to Rule mode to route Discord and YouTube separately.'}
            </p>
          ) : (
            <ServiceSelectors />
          ))}
        {zapret.error && !scanning && (
          <p role="alert" className="mt-3 text-sm">
            {zapret.error}
          </p>
        )}
      </section>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Zapret</DialogTitle>
            <DialogDescription>
              {zapretActive
                ? isRussian
                  ? `Активен ${zapret.profile?.replace(/\.bat$/, '')}`
                  : `Running ${zapret.profile?.replace(/\.bat$/, '')}`
                : isRussian
                  ? 'Выберите профиль Flowseal.'
                  : 'Choose a Flowseal profile.'}
            </DialogDescription>
          </DialogHeader>
          <label className="grid gap-2 text-sm font-medium">
            {t('zapret.profile')}
            <select
              className="h-9 w-full rounded-md border border-stroke bg-background px-2"
              value={selectedProfile}
              onChange={(event) => setSelectedProfile(event.target.value)}
              disabled={pending}
            >
              {zapret.profiles.map((profile) => (
                <option key={profile} value={profile}>
                  {profile.replace(/\.bat$/, '')}
                  {results[profile] &&
                    (results[profile].gatewayMs === null ? ' · Gateway ✗' : ' · Gateway ✓')}
                </option>
              ))}
            </select>
          </label>
          {zapret?.error && <p className="text-sm text-destructive">{zapret.error}</p>}
          {result && !scanning && (
            <p className="text-sm" aria-live="polite">
              Discord API {result.apiMs === null ? '✗' : `✓ ${result.apiMs} ms`}
              {' · '}Gateway {result.gatewayMs === null ? '✗' : `✓ ${result.gatewayMs} ms`}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={
                pending ||
                !zapret.profiles.length ||
                (zapretActive && zapret.profile === selectedProfile)
              }
              onClick={() => change(() => startZapret(selectedProfile))}
            >
              {t(zapretActive ? 'zapret.apply' : 'zapret.start')}
            </Button>
            {zapretActive && (
              <>
                <Button
                  variant="outline"
                  disabled={pending || vpnActive || zapret.profile !== selectedProfile}
                  onClick={() =>
                    change(async () => {
                      const check = await checkZapretProfile()
                      setResults((previous) => ({ ...previous, [check.profile]: check }))
                    })
                  }
                >
                  {isRussian ? 'Проверить Discord' : 'Check Discord'}
                </Button>
                <Button variant="ghost" disabled={pending} onClick={() => change(stopZapret)}>
                  {t('zapret.stop')}
                </Button>
              </>
            )}
            {scanning ? (
              <Button
                variant="outline"
                disabled={scan.state === 'restoring'}
                onClick={() => void cancelZapretScan().catch((error) => toast.error(String(error)))}
              >
                {isRussian ? 'Остановить проверку' : 'Stop scan'}
              </Button>
            ) : (
              <Button
                variant="outline"
                disabled={pending || vpnActive || !zapret.profiles.length}
                onClick={() => change(scanZapretProfiles)}
              >
                {isRussian ? 'Проверить все профили' : 'Check all profiles'}
              </Button>
            )}
          </div>
          {vpnActive && (
            <p className="text-sm text-muted-foreground">
              {isRussian
                ? 'Для проверки профилей отключите VPN.'
                : 'Turn off VPN to check profiles.'}
            </p>
          )}
          {scan && <ZapretScanPanel scan={scan} russian={isRussian} />}
        </DialogContent>
      </Dialog>
    </>
  )
}
