import { rankProfiles } from '../../../../shared/zapret-ranking'
import { useTranslation } from 'react-i18next'
import type { ZapretScan } from '../../../../shared/zapret'

export function ZapretScanPanel({
  scan,
  russian,
  selected,
  availableProfiles,
  currentVersion,
  onSelect
}: {
  scan: ZapretScan
  russian: boolean
  selected?: string
  availableProfiles: string[]
  currentVersion?: string
  onSelect?: (profile: string) => void
}): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const rows = rankProfiles(scan.results, scan.state === 'done')
  const labels = russian
    ? {
        recommended: 'Рекомендуется',
        working: 'Работает',
        partial: 'Частично',
        failed: 'Недоступен'
      }
    : { recommended: 'Recommended', working: 'Working', partial: 'Partial', failed: 'Unavailable' }
  const time = (ms: number | null): string =>
    ms === null ? (russian ? 'Ошибка' : 'Error') : ms + (russian ? ' мс' : ' ms')
  let summary = `${scan.results.length} / ${scan.total}`
  if (scan.state === 'running' && scan.current)
    summary += ` · ${scan.current.replace(/\.bat$/, '')}`
  if (scan.state === 'restoring') summary += russian ? ' · Возвращаем профиль' : ' · Restoring'
  if (scan.state === 'cancelled') summary += russian ? ' · Проверка отменена' : ' · Cancelled'

  return (
    <section className="grid gap-1">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {summary}
      </p>
      {typeof scan.completedAt === 'number' && Number.isFinite(scan.completedAt) && (
        <p className="text-xs text-muted-foreground">
          {t('zapret.checkedAt', {
            date: new Intl.DateTimeFormat(i18n.language, {
              dateStyle: 'medium',
              timeStyle: 'short'
            }).format(scan.completedAt)
          })}
          {scan.version && ` · Flowseal ${scan.version}`}
        </p>
      )}
      {scan.version && currentVersion && scan.version !== currentVersion && (
        <p className="text-xs text-warning">{t('zapret.scanVersionChanged')}</p>
      )}
      {scan.error && <p className="text-sm text-destructive">{scan.error}</p>}
      {rows.length > 0 && (
        <div className="max-h-[42vh] overflow-auto rounded-md border border-stroke">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-card text-muted-foreground">
              <tr>
                <th scope="col" className="p-2">
                  {russian ? 'Профиль' : 'Profile'}
                </th>
                <th scope="col" className="p-2">
                  Discord API
                </th>
                <th scope="col" className="p-2">
                  YouTube
                </th>
                <th scope="col" className="p-2">
                  {russian ? 'Результат' : 'Result'}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.profile} className="border-t border-stroke">
                  <th scope="row" className="p-2 font-medium" title={row.error}>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="zapret-profile"
                        checked={row.profile === selected}
                        disabled={
                          !onSelect ||
                          row.result === 'failed' ||
                          !availableProfiles.includes(row.profile)
                        }
                        onChange={() => onSelect?.(row.profile)}
                      />
                      {row.profile.replace(/\.bat$/, '')}
                    </label>
                  </th>
                  <td className="p-2 tabular-nums whitespace-nowrap">{time(row.apiMs)}</td>
                  <td className="p-2 tabular-nums whitespace-nowrap">{time(row.youtubeMs)}</td>
                  <td className="p-2">
                    <span
                      className={
                        row.result === 'failed'
                          ? 'text-destructive'
                          : row.result === 'partial'
                            ? 'text-warning'
                            : row.result === 'recommended'
                              ? 'rounded-md bg-success/15 px-1.5 py-1 font-semibold text-success'
                              : 'text-success'
                      }
                    >
                      {labels[row.result]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
