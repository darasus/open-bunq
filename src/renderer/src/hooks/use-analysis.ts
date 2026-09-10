import { useQuery } from '@tanstack/react-query'
import type { AnalysisScope } from '@shared/ipc'

/** All analysis queries share this prefix so a finished sync can invalidate them together. */
export const analysisKey = ['analysis'] as const

export function useMonthly(scope: AnalysisScope, months = 6) {
  return useQuery({
    queryKey: [...analysisKey, 'monthly', scope, months],
    queryFn: () => window.openbunq.analysis.monthly({ scope, months })
  })
}

export function useBalanceHistory(scope: AnalysisScope, days = 90) {
  return useQuery({
    queryKey: [...analysisKey, 'balance', scope, days],
    queryFn: () => window.openbunq.analysis.balanceHistory({ scope, days })
  })
}

export function useTopCounterparties(scope: AnalysisScope, month: string, limit = 8) {
  return useQuery({
    queryKey: [...analysisKey, 'top', scope, month, limit],
    queryFn: () => window.openbunq.analysis.topCounterparties({ scope, month, limit })
  })
}

export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(key: string, style: 'short' | 'long' = 'short'): string {
  const [year, month] = key.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', {
    month: style,
    year: style === 'long' ? 'numeric' : undefined
  }).format(new Date(year, month - 1, 1))
}

export function useCategorySummary(scope: AnalysisScope, from: number, to: number) {
  return useQuery({
    queryKey: [...analysisKey, 'categories', scope, from, to],
    queryFn: () => window.openbunq.categories.summary({ scope, from, to })
  })
}

export function useRecurring(scope: AnalysisScope, months = 6) {
  return useQuery({
    queryKey: [...analysisKey, 'recurring', scope, months],
    queryFn: () => window.openbunq.analysis.recurring({ scope, months })
  })
}

export function useInsights(scope: AnalysisScope) {
  return useQuery({
    queryKey: [...analysisKey, 'insights', scope],
    queryFn: () => window.openbunq.analysis.insights({ scope })
  })
}
