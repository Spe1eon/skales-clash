import '@renderer/assets/home.css'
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
import Power from '@renderer/assets/on_icon.svg'
import Pause from '@renderer/assets/pause_icon.svg'
import Alert from '@renderer/assets/alert_icon.svg'
import dayjs from 'dayjs'
import { ZapretCard } from '@renderer/components/sider/zapret-card'
import {
  InfinityIcon,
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
import { CharacterMorph } from '@renderer/components/ui/character-morph'
import { Spinner } from '@renderer/components/ui/spinner'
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
  const expireDate =
    expireTimestamp > 0 ? dayjs.unix(expireTimestamp).format('L') : t('pages.home.never')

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
      <div className="mx-auto flex min-h-full w-full max-w-[560px] flex-col gap-3 px-4 py-2">
        <div
          className={
            compact
              ? 'my-auto flex flex-col gap-4'
              : 'my-auto flex flex-col gap-[clamp(16px,calc(12vh-56px),36px)]'
          }
        >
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
            <>
              <div className="flex justify-center">
                <button
                  type="button"
                  aria-label={
                    loading || coreProblem
                      ? status
                      : t(isSelected ? 'pages.home.disconnectVpn' : 'pages.home.connectVpn')
                  }
                  disabled={isDisabled}
                  onClick={() => (coreProblem ? reopenCoreError() : onValueChange(!isSelected))}
                  data-guide="home-power-toggle"
                  className={`relative group transition-transform active:scale-95 cursor-pointer ${connecting ? 'vpn-connecting' : ''}`}
                >
                  {(connecting || isSelected) && (
                    <>
                      <span className="vpn-wave" aria-hidden="true" />
                      <span className="vpn-wave" aria-hidden="true" />
                    </>
                  )}
                  <div
                    className={`${compact ? 'size-20' : 'size-[clamp(96px,calc(32vh-96px),128px)]'} rounded-full flex items-center justify-center transition-all duration-300 bg-radial-[at_30%_45%] bg-map-surface border-2 ${
                      isSelected
                        ? 'from-gradient-start-power-on/60 to-gradient-end-power-on/60 border-stroke-power-on'
                        : 'from-gradient-start-power-off/50 to-gradient-end-power-off/50 border-stroke-power-off'
                    }`}
                  >
                    <div className={compact ? 'relative size-16 scale-75' : 'relative size-16'}>
                      {/* Even a transparent spinning SVG keeps Chromium compositing the window. */}
                      {loading && (
                        <Spinner className="absolute inset-0 m-auto size-16 text-[#FAFAFA]" />
                      )}
                      <img
                        src={Pause}
                        alt=""
                        className={`absolute inset-0 size-16 fill-foreground transition-all duration-300 ease-out ${
                          !loading && isSelected ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
                        }`}
                      />
                      <img
                        src={Power}
                        alt=""
                        className={`absolute inset-0 size-16 fill-foreground transition-all duration-300 ease-out ${
                          !loading && !isSelected && !coreProblem
                            ? 'opacity-100 scale-100'
                            : 'opacity-0 scale-90'
                        }`}
                      />
                      <img
                        src={Alert}
                        alt=""
                        className={`absolute inset-0 size-16 fill-foreground transition-all duration-300 ease-out ${
                          !loading && coreProblem ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
                        }`}
                      />
                    </div>
                  </div>
                </button>
              </div>
              <section
                data-guide="home-connection"
                className="divide-y divide-stroke overflow-hidden rounded-2xl border border-stroke bg-card"
              >
                {firstGroup && (
                  <button
                    type="button"
                    data-guide="home-group-selector"
                    onClick={() => navigate('/proxies', { state: { fromHome: true } })}
                    className="relative flex h-10 w-full cursor-pointer items-center justify-center gap-3 bg-accent/35 px-10 text-sm font-semibold transition-colors hover:bg-accent"
                  >
                    <span className="truncate">{firstGroup.now || firstGroup.name}</span>
                    <ServerDelay group={firstGroup} profile={profileConfig?.current} />
                    <ChevronRight className="absolute right-4 size-4 text-muted-foreground" />
                  </button>
                )}

                {currentProfile && (
                  <div className="px-4 py-3">
                    <div data-guide="home-profile-header" className="flex items-center gap-3">
                      {currentProfile.logo && (
                        <img
                          src={currentProfile.logo}
                          alt=""
                          className="w-10 h-10 rounded-full"
                          onError={(e) => {
                            ;(e.target as HTMLImageElement).style.display = 'none'
                          }}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-base font-semibold">
                          {currentProfile.name}
                        </div>
                        <div
                          className="flex items-center gap-1.5 text-xs text-muted-foreground"
                          role="status"
                        >
                          <span
                            className={
                              isSelected
                                ? 'size-2 rounded-full bg-success'
                                : 'size-2 rounded-full bg-muted-foreground'
                            }
                          />
                          VPN · <CharacterMorph texts={[status]} />
                          <span hidden={!showConnectedTimer}>
                            <ConnectedTimer active={showConnectedTimer} />
                          </span>
                        </div>
                      </div>
                      {!compact && showConnectedTimer && <TrafficTotals />}
                      {currentProfile.type === 'remote' && (
                        <button
                          aria-label={t('common.update')}
                          onClick={handleUpdateProfile}
                          disabled={updating}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCcw className={`size-4 ${updating ? 'animate-spin' : ''}`} />
                        </button>
                      )}
                    </div>
                    {!compact && currentProfile.announce && (
                      <div
                        data-guide="home-profile-announce"
                        className="text-sm font-medium text-center mt-2 whitespace-pre-line"
                      >
                        {currentProfile.announce}
                      </div>
                    )}
                  </div>
                )}
                {/* Subscription expiry notice — replaces the stats block near the end of the period */}
                {subscription && showExpiryNotice ? (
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
                ) : (
                  !compact &&
                  subscription && (
                    <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center p-1">
                      <div className="flex flex-col items-center py-2 px-1">
                        <span className="text-xs text-muted-foreground">
                          {t('pages.home.trafficRemaining')}
                        </span>
                        <span className="font-bold text-base mt-0.5">
                          {trafficTotal > 0 ? formatBytes(trafficRemaining) : <InfinityIcon />}
                        </span>
                      </div>
                      <div className="h-8 w-px bg-stroke" />
                      <div className="flex flex-col items-center py-2 px-1">
                        <span className="text-xs text-muted-foreground">
                          {t('pages.home.daysRemaining')}
                        </span>
                        <span className="text-base font-bold mt-0.5">
                          {expireTimestamp > 0 ? daysRemaining : <InfinityIcon />}
                        </span>
                      </div>
                      <div className="h-8 w-px bg-stroke" />
                      <div className="flex flex-col items-center py-2 px-1">
                        <span className="text-xs text-muted-foreground">
                          {t('pages.home.expires')}
                        </span>
                        <span className="text-base font-bold mt-0.5">{expireDate}</span>
                      </div>
                    </div>
                  )
                )}
              </section>
            </>
          )}
          <ZapretCard hasProfiles={hasProfiles} />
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
