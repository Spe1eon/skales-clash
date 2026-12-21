import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useSidebar } from '@renderer/components/ui/sidebar'
import { useOutboundMode } from '@renderer/hooks/use-outbound-mode'
import {
  cancelZapretScan,
  checkZapretProfile,
  getZapretStatus,
  scanZapretProfiles,
  setZapretParallel,
  startZapret,
  stopZapret
} from '@renderer/utils/ipc'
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
import { cn } from '@renderer/lib/utils'
import { Globe, Route, Zap } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import useSWR from 'swr'
import { ZapretScanPanel } from './zapret-scan-panel'

const SIDEBAR_ANIMATION_MS = 200

const OutboundModeSwitcher: React.FC = () => {
  const { t, i18n } = useTranslation()
  const { state, isMobile } = useSidebar()
  const collapsed = state === 'collapsed'
  const { mode, setMode } = useOutboundMode()
  const { appConfig } = useAppConfig()
  const { controledMihomoConfig } = useControledMihomoConfig()
  const vpnActive = isConnectionOn(appConfig, controledMihomoConfig)
  const { data: zapret, mutate: refreshZapret } = useSWR('zapret-status', getZapretStatus, {
    refreshInterval: (status) => (status?.available ? 1000 : 0)
  })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedProfile, setSelectedProfile] = useState('general.bat')
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<Record<string, ZapretCheck>>({})
  const zapretActive = zapret?.state === 'running'
  const isRussian = i18n.language.startsWith('ru')

  // Sync layout switch with sidebar animation:
  // - Collapsing: switch to icon-only immediately (shrink before sidebar narrows)
  // - Expanding: wait for sidebar to finish widening, then switch
  const [iconOnly, setIconOnly] = useState(collapsed)
  const fading = iconOnly !== collapsed

  useEffect(() => {
    if (!fading) return
    const timer = setTimeout(() => setIconOnly(collapsed), collapsed ? 50 : SIDEBAR_ANIMATION_MS)
    return () => clearTimeout(timer)
  }, [collapsed, fading])

  if (!mode && !zapret?.available) return null

  const modes = [
    { value: 'rule' as const, icon: Route, label: t('sider.ruleMode') },
    { value: 'global' as const, icon: Globe, label: t('common.global') },
    ...(zapret?.available ? [{ value: 'zapret' as const, icon: Zap, label: 'Zapret' }] : [])
  ]
  const activeMode = zapretActive && !vpnActive ? 'zapret' : mode
  const selectedModeIndex = modes.findIndex(({ value }) => value === activeMode)
  const scan = zapret?.scan
  const scanning = scan?.state === 'running' || scan?.state === 'restoring'
  const result = results[selectedProfile]
  const pending = busy || scanning || zapret?.state === 'starting' || zapret?.state === 'stopping'
  const change = (action: () => Promise<unknown>): void => {
    setBusy(true)
    void action()
      .catch((error) => toast.error(String(error)))
      .finally(() => {
        setBusy(false)
        void refreshZapret()
      })
  }

  return (
    <>
      <div
        role="radiogroup"
        aria-label={t('settings.shortcuts.groups.proxyMode')}
        className={cn(
          // 4px, not 3: whole device pixels at 125% and 175% Windows scaling too, so the thumb
          // sits as far from the top as from the bottom
          'grid rounded-lg border border-stroke bg-foreground/5 p-1 transition-opacity duration-150',
          iconOnly
            ? modes.length === 3
              ? 'grid-rows-3'
              : 'grid-rows-2'
            : modes.length === 3
              ? 'w-full grid-cols-3'
              : 'w-full grid-cols-2',
          fading ? 'opacity-0' : 'opacity-100'
        )}
      >
        {/* Shares the first button's grid cell, so it has the very same box. A new one for each
          layout: otherwise it would slide across when the layout turns */}
        <span
          key={iconOnly ? 'column' : 'row'}
          aria-hidden
          className={cn(
            'col-start-1 row-start-1 rounded-md border border-stroke bg-card shadow-sm transition-transform duration-200 ease-out motion-reduce:transition-none',
            selectedModeIndex < 0 && 'invisible'
          )}
          style={{
            transform: iconOnly
              ? `translateY(${selectedModeIndex * 100}%)`
              : `translateX(${selectedModeIndex * 100}%)`
          }}
        />
        {modes.map(({ value, icon: Icon, label }, i) => (
          <Tooltip key={value}>
            <TooltipTrigger asChild>
              <button
                type="button"
                role="radio"
                aria-checked={activeMode === value}
                aria-label={iconOnly ? label : undefined}
                onClick={() => {
                  if (value === 'zapret') {
                    if (!scanning && zapret?.profile) setSelectedProfile(zapret.profile)
                    setDialogOpen(true)
                  } else
                    void setMode(value)
                      .catch((error) => toast.error(String(error)))
                      .finally(() => refreshZapret())
                }}
                className={cn(
                  'relative flex min-w-0 cursor-pointer items-center justify-center rounded-md font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  iconOnly ? 'size-8' : cn('h-10 flex-col gap-1 px-1 text-xs leading-none'),
                  activeMode === value
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
                style={{
                  gridRowStart: iconOnly ? i + 1 : 1,
                  gridColumnStart: iconOnly ? 1 : i + 1
                }}
              >
                <Icon
                  className={cn(
                    'size-4 shrink-0',
                    value === 'zapret' && zapretActive && 'text-green-500'
                  )}
                  aria-hidden
                />
                {!iconOnly && <span className="max-w-full truncate">{label}</span>}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" hidden={!iconOnly || isMobile}>
              {label}
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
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
                  ? 'Выбери профиль Flowseal.'
                  : 'Choose a Flowseal profile.'}
            </DialogDescription>
          </DialogHeader>
          <label className="grid gap-2 text-sm font-medium">
            {isRussian ? 'Профиль' : 'Profile'}
            <select
              className="h-9 w-full rounded-md border border-stroke bg-background px-2"
              value={selectedProfile}
              onChange={(event) => setSelectedProfile(event.target.value)}
              disabled={pending}
            >
              {zapret?.profiles.map((profile) => (
                <option key={profile} value={profile}>
                  {profile.replace(/\.bat$/, '')}
                  {results[profile] &&
                    (results[profile].gatewayMs === null ? ' · Gateway ✗' : ' · Gateway ✓')}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={zapret?.parallel === true}
              disabled={pending}
              onChange={(event) => {
                const enabled = event.target.checked
                change(() => setZapretParallel(enabled))
              }}
            />
            {isRussian ? 'Разрешить Zapret вместе с VPN' : 'Allow Zapret alongside VPN'}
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
                !zapret?.profiles.length ||
                (zapretActive && zapret.profile === selectedProfile)
              }
              onClick={() => change(() => startZapret(selectedProfile))}
            >
              {zapretActive
                ? isRussian
                  ? 'Применить профиль'
                  : 'Apply profile'
                : isRussian
                  ? 'Включить Zapret'
                  : 'Start Zapret'}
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
                  {isRussian ? 'Выключить Zapret' : 'Stop Zapret'}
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
                disabled={pending || vpnActive || !zapret?.profiles.length}
                onClick={() => change(scanZapretProfiles)}
              >
                {isRussian ? 'Проверить все профили' : 'Check all profiles'}
              </Button>
            )}
          </div>
          {vpnActive && (
            <p className="text-sm text-muted-foreground">
              {isRussian ? 'Для проверки профилей отключи VPN.' : 'Turn off VPN to check profiles.'}
            </p>
          )}
          {scan && <ZapretScanPanel scan={scan} russian={isRussian} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

export default OutboundModeSwitcher
