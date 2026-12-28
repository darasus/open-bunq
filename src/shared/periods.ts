/** A local calendar month (YYYY-MM) or a rolling preset. */
export type Period = 'month' | 'lastMonth' | '90d' | 'all' | `${number}-${number}`

export function periodRange(period: Period, now = new Date()): { from?: number; to?: number } {
  const year = now.getFullYear()
  const month = now.getMonth()
  if (period === 'all') return {}
  if (period === '90d') {
    return {
      from: new Date(year, month, now.getDate() - 89).getTime(),
      to: new Date(year, month, now.getDate() + 1).getTime()
    }
  }
  const [y, m] =
    period === 'month'
      ? [year, month + 1]
      : period === 'lastMonth'
        ? [year, month]
        : period.split('-').map(Number)
  return { from: new Date(y, m - 1, 1).getTime(), to: new Date(y, m, 1).getTime() }
}
