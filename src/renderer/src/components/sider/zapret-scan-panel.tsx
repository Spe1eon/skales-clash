import type { ZapretCheck, ZapretScan } from '../../../../shared/zapret'

function reachable(result: ZapretCheck): number {
  return Number(result.apiMs !== null) + Number(result.gatewayMs !== null)
}

function order(a: ZapretCheck, b: ZapretCheck): number {
  return (
    reachable(b) - reachable(a) ||
    (a.gatewayMs ?? a.apiMs ?? Infinity) - (b.gatewayMs ?? b.apiMs ?? Infinity) ||
    a.profile.localeCompare(b.profile, 'en', { numeric: true })
  )
}

function time(value: number | null): string {
  return value === null ? '—' : `${value} ms`
}

export function ZapretScanPanel({
  scan,
  russian
}: {
  scan: ZapretScan
  russian: boolean
}): React.JSX.Element {
  const rows = [...scan.results].sort(order)
  let summary = `${scan.results.length} / ${scan.total}`
  if (scan.state === 'running' && scan.current) {
    summary += ` · ${scan.current.replace(/\.bat$/, '')}`
  }
  if (scan.state === 'restoring')
    summary += russian ? ' · Возвращаю исходный профиль' : ' · Restoring'
  if (scan.state === 'cancelled') summary += russian ? ' · Проверка отменена' : ' · Cancelled'
  if (scan.restoredProfile) {
    const restored = scan.restoredProfile.replace(/\.bat$/, '')
    summary += russian ? ` · Восстановлен ${restored}` : ` · Restored ${restored}`
  }

  return (
    <section className="grid gap-1">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {summary}
      </p>
      {scan.error && <p className="text-sm text-destructive">{scan.error}</p>}
      {rows.length > 0 && (
        <div className="max-h-52 overflow-auto rounded-md border border-stroke">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-card text-muted-foreground">
              <tr>
                <th scope="col" className="p-2">
                  {russian ? 'Профиль' : 'Profile'}
                </th>
                <th scope="col" className="p-2">
                  API
                </th>
                <th scope="col" className="p-2">
                  Gateway
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.profile} className="border-t border-stroke">
                  <th scope="row" className="p-2 font-medium" title={row.error}>
                    {row.profile.replace(/\.bat$/, '')}
                    {row.error && (
                      <span className="block text-muted-foreground">
                        {russian ? 'Ошибка проверки' : 'Check failed'}
                      </span>
                    )}
                  </th>
                  <td className="p-2 tabular-nums">{time(row.apiMs)}</td>
                  <td className="p-2 tabular-nums">{time(row.gatewayMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {russian
          ? 'Задержка установки соединения. Голос и демонстрации проверяются в звонке.'
          : 'Connection setup times. Test voice and screen sharing in a call.'}
      </p>
    </section>
  )
}
