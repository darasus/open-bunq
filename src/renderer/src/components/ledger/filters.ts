import type { TransactionFlow } from '@shared/ipc'
import type { Period } from '@shared/periods'

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'all', label: 'All time' }
]

export const FLOWS: Record<TransactionFlow, string> = {
  income: 'Income',
  spending: 'Spending',
  external: 'Exclude transfers',
  transfers: 'Own transfers'
}

export type LedgerFilters = {
  search: string
  counterparty?: string
  category?: string
  flow?: TransactionFlow
  period: Period
}

export const DEFAULT_FILTERS: LedgerFilters = { search: '', period: 'month' }
