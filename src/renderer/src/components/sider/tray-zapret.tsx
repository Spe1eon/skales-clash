import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { getZapretStatus, selectZapretProfile, startZapret, stopZapret } from '@renderer/utils/ipc'

export function TrayZapret(): React.JSX.Element | null {
  const { t } = useTranslation()
  const { data, mutate } = useSWR('zapret-status', getZapretStatus, {
    refreshInterval: (status) => (status?.available ? 1000 : 0)
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!data?.available) return null
  const active = data.state === 'running'
  const locked =
    busy ||
    data.updating ||
    data.scan?.state === 'running' ||
    data.scan?.state === 'restoring' ||
    data.state === 'starting' ||
    data.state === 'stopping'
  const profile = (active && data.profile) || data.selected || data.profiles[0]
  async function change(action: () => Promise<void>): Promise<void> {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
      void mutate()
    }
  }
  return (
    <div className="mx-2 mb-2 rounded-xl border border-stroke bg-card/50 p-2">
      <div className="flex items-center gap-2">
        <button
          className="cursor-pointer rounded-lg border border-stroke px-2 py-1 text-xs font-medium aria-pressed:border-stroke-power-on aria-pressed:bg-gradient-start-power-on/25 disabled:opacity-60"
          disabled={locked || !profile}
          aria-pressed={active}
          onClick={() => void change(active ? stopZapret : () => startZapret(profile))}
        >
          {t(active ? 'zapret.stop' : 'zapret.start')}
        </button>
        <select
          className="min-w-0 flex-1 rounded-md bg-background p-1 text-xs"
          aria-label={t('zapret.profile')}
          value={profile}
          disabled={locked}
          onChange={(event) => {
            const name = event.target.value
            void change(() => selectZapretProfile(name))
          }}
        >
          {data.profiles.map((name) => (
            <option key={name} value={name}>
              {name.replace(/\.bat$/, '')}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <div role="alert" className="text-xs text-destructive">
          {error}
        </div>
      )}
    </div>
  )
}
