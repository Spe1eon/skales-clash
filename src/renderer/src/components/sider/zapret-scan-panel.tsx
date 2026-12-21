import type { ZapretScan } from '../../../../shared/zapret'

export function ZapretScanPanel({
  scan,
  russian,
  selected,
  onSelect
}: {
  scan: ZapretScan
  russian: boolean
  selected?: string
  onSelect?: (profile: string) => void
}): React.JSX.Element {
  const rows = [...scan.results].sort(
    (a, b) =>
      (a.apiMs ?? Infinity) - (b.apiMs ?? Infinity) ||
      a.profile.localeCompare(b.profile, 'en', { numeric: true })
  )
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
      {scan.error && <p className="text-sm text-destructive">{scan.error}</p>}
      {rows.length > 0 && (
        <div className="max-h-60 overflow-auto rounded-md border border-stroke">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-card text-muted-foreground">
              <tr>
                <th scope="col" className="p-2">
                  {russian ? 'Профиль' : 'Profile'}
                </th>
                <th scope="col" className="p-2">
                  Discord API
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
                        disabled={!onSelect || row.apiMs === null}
                        onChange={() => onSelect?.(row.profile)}
                      />
                      {row.profile.replace(/\.bat$/, '')}
                    </label>
                  </th>
                  <td className="p-2 tabular-nums">
                    {row.apiMs === null
                      ? russian
                        ? 'Нет ответа'
                        : 'No response'
                      : `${row.apiMs} ms`}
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
