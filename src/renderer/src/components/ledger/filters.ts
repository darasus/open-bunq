export type Period = 'month' | 'lastMonth' | '90d' | 'all'

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: '90d', label: '90 days' },
  { value: 'all', label: 'All' }
]

export type LedgerFilters = {
  search: string
  category?: string
  period: Period
}

export const DEFAULT_FILTERS: LedgerFilters = { search: '', category: undefined, period: 'month' }

export function periodRange(period: Period): { from?: number; to?: number } {
  const now = new Date()
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  switch (period) {
    case 'month':
      return { from: startOfMonth }
    case 'lastMonth':
      return {
        from: new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(),
        to: startOfMonth
      }
    case '90d': {
      const from = new Date(now)
      from.setDate(from.getDate() - 90)
      from.setHours(0, 0, 0, 0)
      return { from: from.getTime() }
    }
    default:
      return {}
  }
}
