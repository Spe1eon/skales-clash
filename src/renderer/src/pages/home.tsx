import '@renderer/assets/home.css'
import { Button } from '@renderer/components/ui/button'
import { ServiceSelectors } from '@renderer/components/sider/service-selectors'
import { ServerDelay } from '@renderer/components/sider/server-delay'
import { toast } from 'sonner'
import BasePage from '@renderer/components/base/base-page'
import { useAppConfig } from '@renderer/hooks/use-app-config'
import { useControledMihomoConfig } from '@renderer/hooks/use-controled-mihomo-config'
import { useProfileConfig } from '@renderer/hooks/use-profile-config'
import { useGroups } from '@renderer/hooks/use-groups'
import { isConnectionSwitchBlocked, setConnectionEnabled } from '@renderer/utils/connection'
import { useMixedPort } from '@renderer/hooks/use-mixed-port'
import { useTranslation } from 'react-i18next'
import { memo, useEffect, useMemo, useReducer, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { ZapretCard } from '@renderer/components/sider/zapret-card'
import {
  Minimize2,
  Maximize2,
  Shield,
  PlusCircle,
  ChevronRight,
  Globe,
  ArrowUp,
  ArrowDown,
  RefreshCcw,
  CalendarClock,
  CreditCard
} from 'lucide-react'
import { SiTelegram } from 'react-icons/si'
import ImportProfileModal from '@renderer/components/profiles/import-profile-modal'
import { Spinner } from '@renderer/components/ui/spinner'
import { cn } from '@renderer/lib/utils'
import { calcTraffic } from '@renderer/utils/calc'
import { useTrafficStore } from '@renderer/store/traffic-store'
import { reopenCoreError, useCoreLifecycleStore } from '@renderer/store/core-lifecycle-store'

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  return `${(bytes / Math.pow(1024, i)).toFixed(i > 1 ? 1 : 0)} ${units[i]}`
}

// Days left at which the stats block is replaced by the renewal notice
const EXPIRY_WARNING_DAYS = 3

// Module-level variable: persists across component mounts/unmounts
let connectionStartTime: number | null = null

const ConnectedTimer = memo(({ active }: { active: boolean }) => {
  const [elapsed, setElapsed] = useState(() =>
    active && connectionStartTime !== null
      ? Math.floor((Date.now() - connectionStartTime) / 1000)
      : 0
  )

  useEffect(() => {
    if (!active) {
      connectionStartTime = null
      return undefined
    }

    const start = connectionStartTime ?? Date.now()
    connectionStartTime = start
    const interval = setInterval(() => {
      setElapsed(Math.floor((Date.now() - start) / 1000))
    }, 1000)
    return () => clearInterval(interval)
  }, [active])

  const hours = Math.floor(elapsed / 3600)
  const minutes = Math.floor((elapsed % 3600) / 60)
  const seconds = elapsed % 60
  return (
    <span>
      {String(hours).padStart(2, '0')}:{String(minutes).padStart(2, '0')}:
      {String(seconds).padStart(2, '0')}
    </span>
  )
})
ConnectedTimer.displayName = 'ConnectedTimer'

// Traffic ticks every second; subscribing here keeps them from re-rendering the whole page
const TrafficTotals = memo(() => {
  const upTotal = useTrafficStore((s) => s.traffic.upTotal)
  const downTotal = useTrafficStore((s) => s.traffic.downTotal)
  return (
    <>
      <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowUp className="size-3.5 text-success" />
        <span>{calcTraffic(upTotal)}</span>
      </div>
      <div className="h-3 w-px bg-stroke" />
      <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowDown className="size-3.5 text-success" />
        <span>{calcTraffic(downTotal)}</span>
      </div>
    </>
  )
})
TrafficTotals.displayName = 'TrafficTotals'

const Home: React.FC = () => {
  const { t } = useTranslation()
  const { appConfig, patchAppConfig } = useAppConfig()
  const { proxyMode = false } = appConfig || {}
  const { controledMihomoConfig, patchControledMihomoConfig } = useControledMihomoConfig()
  const { tun } = controledMihomoConfig || {}

  const { profileConfig, addProfileItem } = useProfileConfig()
  const mixedPort = useMixedPort(profileConfig?.current)
  const { groups } = useGroups()
  const navigate = useNavigate()
  const hasProfiles = (profileConfig?.items?.length ?? 0) > 0
  const [showEditModal, setShowEditModal] = useState(false)
  const [editingItem, setEditingItem] = useState<ProfileItem | null>(null)
  const [updating, setUpdating] = useState(false)

  const handleAddProfile = (): void => {
    const newProfile: ProfileItem = {
      id: '',
      name: '',
      type: 'remote',
      url: '',
      useProxy: false,
      autoUpdate: true
    }
    setEditingItem(newProfile)
    setShowEditModal(true)
  }

  const [loading, setLoading] = useState(false)
  const [loadingDirection, setLoadingDirection] = useState<'connecting' | 'disconnecting'>(
    'connecting'
  )

  // A dead core cannot carry traffic, whatever the saved switch state says
  const coreProblem = useCoreLifecycleStore((s) => s.coreState.status === 'error')
  const isSelected = !coreProblem && ((tun?.enable ?? false) || proxyMode)

  const isDisabled =
    loading || (!coreProblem && !isSelected && isConnectionSwitchBlocked(appConfig, mixedPort))

  const status = loading
    ? loadingDirection === 'connecting'
      ? t('pages.home.connecting')
      : t('pages.home.disconnecting')
    : coreProblem
      ? t('pages.home.coreProblem')
      : isSelected
        ? t('pages.home.connected')
        : t('pages.home.disconnected')
  const showConnectedTimer = !loading && isSelected

  // Current profile & subscription
  const currentProfile = useMemo(() => {
    if (!profileConfig?.current || !profileConfig?.items) return null
    return profileConfig.items.find((item) => item.id === profileConfig.current) ?? null
  }, [profileConfig])

  const handleUpdateProfile = async (): Promise<void> => {
    if (!currentProfile || updating) return
    setUpdating(true)
    try {
      await addProfileItem(currentProfile)
    } catch (e) {
      toast.error(`${e}`)
    } finally {
      setUpdating(false)
    }
  }

  const subscription = currentProfile?.extra
  const trafficUsed = (subscription?.upload ?? 0) + (subscription?.download ?? 0)
  const trafficTotal = subscription?.total ?? 0
  const trafficRemaining = trafficTotal > 0 ? trafficTotal - trafficUsed : 0
  const expireTimestamp = subscription?.expire ?? 0
  const expireDate = expireTimestamp > 0 ? dayjs.unix(expireTimestamp).format('L') : ''

  // Re-evaluate the countdown while the window stays open so the notice appears on time
  const [, refreshExpiry] = useReducer((tick: number) => tick + 1, 0)
  useEffect(() => {
    if (expireTimestamp <= 0) return undefined
    const interval = setInterval(refreshExpiry, 60_000)
    return () => clearInterval(interval)
  }, [expireTimestamp])

  const expiresAt = expireTimestamp > 0 ? dayjs.unix(expireTimestamp) : null
  const now = dayjs()
  const daysRemaining = expiresAt ? Math.max(0, expiresAt.diff(now, 'day')) : 0
  const isExpired = expiresAt?.isBefore(now) ?? false

  const showExpiryNotice = expireTimestamp > 0 && daysRemaining <= EXPIRY_WARNING_DAYS
  const renewAction =
    currentProfile?.homeName && currentProfile?.home
      ? { url: currentProfile.home, label: currentProfile.homeName }
      : currentProfile?.supportUrl
        ? { url: currentProfile.supportUrl, label: t('pages.home.renewSubscription') }
        : null
  const expiryTitle = isExpired
    ? t('pages.home.subscriptionExpired')
    : daysRemaining === 0
      ? t('pages.home.subscriptionExpiringToday')
      : t('pages.home.subscriptionExpiring', { count: daysRemaining })

  const firstGroup = groups?.[0]
  const compact = !!appConfig?.compactHome
  const sizeLabel = t(compact ? 'zapret.expand' : 'zapret.compact')
  const connecting = loading && loadingDirection === 'connecting'
  const supportUrl = currentProfile?.supportUrl
  const supportLinkInfo = useMemo(() => {
    if (!supportUrl) return null
    try {
      const parsed = new URL(supportUrl)
      const normalized = `${parsed.hostname}${parsed.pathname}`.toLowerCase()
      return {
        href: parsed.toString(),
        isTelegram:
          parsed.protocol === 'tg:' ||
          normalized.includes('t.me') ||
          normalized.includes('telegram')
      }
    } catch {
      return null
    }
  }, [supportUrl])

  const onValueChange = async (enable: boolean): Promise<void> => {
    setLoading(true)
    setLoadingDirection(enable ? 'connecting' : 'disconnecting')
    try {
      await setConnectionEnabled(enable, {
        appConfig,
        controledMihomoConfig,
        mixedPort,
        patchAppConfig,
        patchControledMihomoConfig
      })
    } catch (e) {
      toast.error(`${e}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <BasePage
      contentClassName={compact ? '[scrollbar-width:none]' : undefined}
      header={
        <button
          type="button"
          className="app-nodrag grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          title={sizeLabel}
          aria-label={sizeLabel}
          aria-pressed={compact}
          onClick={() => patchAppConfig({ compactHome: !compact })}
        >
          {compact ? <Maximize2 className="size-4" /> : <Minimize2 className="size-4" />}
        </button>
      }
    >
      <div
        className={cn(
          'mx-auto flex min-h-full w-full max-w-[560px] flex-col px-4',
          compact ? 'gap-2 py-2' : 'gap-3 pt-3 pb-2'
        )}
      >
        <div className={compact ? 'my-auto grid gap-2.5' : 'my-auto grid gap-5'}>
          {!hasProfiles ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-stroke bg-card p-6 text-center">
              <Shield className="size-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{t('pages.home.addVpn')}</p>
              <button
                onClick={handleAddProfile}
                data-guide="home-add-profile-btn"
                className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground hover:opacity-90"
              >
                <PlusCircle className="size-4" />
                {t('pages.profiles.addProfile')}
              </button>
              {showEditModal && editingItem && (
                <ImportProfileModal
                  item={editingItem}
                  addProfile={(item) => addProfileItem(item, { throwOnError: true })}
                  onClose={() => {
                    setShowEditModal(false)
                    setEditingItem(null)
                  }}
                />
              )}
            </div>
          ) : (
            <section
              aria-label="VPN"
              data-guide="home-connection"
              className="divide-y divide-stroke rounded-2xl border border-stroke bg-card"
            >
              <div
                className={cn(
                  'flex items-center justify-between gap-2 px-4',
                  compact ? 'py-2' : 'py-3'
                )}
              >
                <div className="min-w-0">
                  <h2 className="text-base font-semibold">VPN</h2>
                  <div
                    className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"
                    role="status"
                  >
                    <span
                      className={
                        isSelected
                          ? 'size-2 shrink-0 rounded-full bg-success'
                          : loading
                            ? 'size-2 shrink-0 rounded-full bg-muted-foreground'
                            : 'size-2 shrink-0 rounded-full bg-red-600/80 dark:bg-red-400/75'
                      }
                    />
                    <span>{status}</span>
                    <span hidden={!showConnectedTimer}>
                      <ConnectedTimer active={showConnectedTimer} />
                    </span>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={isSelected || connecting ? 'ghost' : 'destructive'}
                  aria-pressed={isSelected}
                  disabled={isDisabled}
                  onClick={() => (coreProblem ? reopenCoreError() : onValueChange(!isSelected))}
                  data-guide="home-power-toggle"
                  className={`relative border font-semibold ${
                    isSelected || connecting
                      ? 'border-stroke-power-on bg-gradient-end-power-on/65 text-white hover:bg-gradient-end-power-on/80'
                      : 'border-red-500/35 bg-red-500/10 text-foreground hover:bg-red-500/15'
                  } ${connecting ? 'vpn-connecting' : ''}`}
                >
                  {(connecting || isSelected) && (
                    <>
                      <span className="vpn-wave" aria-hidden="true" />
                      <span className="vpn-wave" aria-hidden="true" />
                    </>
                  )}
                  {loading && <Spinner />}
                  {loading || coreProblem
                    ? status
                    : t(isSelected ? 'pages.home.disconnectVpn' : 'pages.home.connectVpn')}
                </Button>
              </div>
              {firstGroup && (
                <button
                  type="button"
                  data-guide="home-group-selector"
                  onClick={() => navigate('/proxies', { state: { fromHome: true } })}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2 px-4 text-sm font-semibold transition-colors hover:bg-accent',
                    compact ? 'min-h-8 py-1.5' : 'min-h-10 py-2'
                  )}
                >
                  <span className="min-w-0 flex-1 truncate text-left">
                    {firstGroup.now || firstGroup.name}
                  </span>
                  <ServerDelay group={firstGroup} profile={profileConfig?.current} />
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </button>
              )}
              {(controledMihomoConfig?.mode ?? 'rule') === 'rule' && (
                <ServiceSelectors compact={compact} />
              )}
              {currentProfile && (
                <div
                  data-guide="home-profile-header"
                  className={cn('space-y-1 px-4', compact ? 'py-1.5' : 'py-2.5')}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                      {currentProfile.name}
                    </span>
                    {showConnectedTimer && <TrafficTotals />}
                    {currentProfile.type === 'remote' && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('common.update')}
                        onClick={handleUpdateProfile}
                        disabled={updating}
                      >
                        <RefreshCcw className={updating ? 'animate-spin' : undefined} />
                      </Button>
                    )}
                  </div>
                  {currentProfile.announce && (
                    <div
                      data-guide="home-profile-announce"
                      className="whitespace-pre-line text-xs text-muted-foreground"
                    >
                      {currentProfile.announce}
                    </div>
                  )}
                  {subscription && (
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {trafficTotal <= 0 && expireTimestamp <= 0 ? (
                        <span>{t('pages.home.unlimitedSubscription')}</span>
                      ) : (
                        <>
                          {trafficTotal > 0 ? (
                            <span>
                              {t('pages.home.trafficRemaining')}{' '}
                              <strong className="text-foreground">
                                {formatBytes(trafficRemaining)}
                              </strong>
                            </span>
                          ) : (
                            <span>{t('pages.home.unlimitedTraffic')}</span>
                          )}
                          {expireTimestamp > 0 && (
                            <span>{t('pages.home.subscriptionUntil', { date: expireDate })}</span>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
              {subscription && showExpiryNotice && (
                <div role="status" className="px-4 py-3">
                  <div className="flex flex-col items-center text-center">
                    <div className="flex items-center justify-center gap-2.5">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/15 text-destructive">
                        <CalendarClock className="size-5" aria-hidden />
                      </div>
                      <p className="text-base font-semibold leading-snug text-destructive">
                        {expiryTitle}
                      </p>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground text-balance">
                      {isExpired
                        ? t('pages.home.subscriptionExpiredHint')
                        : t('pages.home.subscriptionExpiringHint', { date: expireDate })}
                    </p>
                  </div>
                  {renewAction && (
                    <button
                      type="button"
                      onClick={() => open(renewAction.url)}
                      className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-stroke-power-on bg-gradient-start-power-on/50 px-4 text-sm font-semibold text-foreground transition-colors hover:bg-gradient-start-power-on/40 active:scale-[0.99] cursor-pointer"
                    >
                      <CreditCard className="size-4 shrink-0" aria-hidden />
                      <span className="truncate">{renewAction.label}</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
          <ZapretCard />
        </div>
        {supportLinkInfo && (
          <div className="flex justify-center text-sm text-muted-foreground">
            <button
              data-guide="home-support-link"
              type="button"
              onClick={() => open(supportLinkInfo.href)}
              className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors cursor-pointer"
            >
              {supportLinkInfo.isTelegram ? (
                <SiTelegram className="size-4" />
              ) : (
                <Globe className="size-4" />
              )}
              <span>{t('pages.profiles.support')}</span>
            </button>
          </div>
        )}
      </div>
    </BasePage>
  )
}

export default Home
