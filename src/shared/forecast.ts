import type { AnalysisScope } from './ipc'

export type ForecastInput = {
  scope: AnalysisScope
  days: 30 | 60 | 90
  includeIncome: boolean
  excludedPatternIds: string[]
}
export type ForecastPattern = {
  id: string
  accountId: number
  accountName: string
  currency: string
  counterparty: string
  category: string
  direction: 'income' | 'expense'
  cadence: 'weekly' | 'fortnightly' | 'monthly' | 'quarterly' | 'yearly'
  amountCents: number
  nextDueAt: number
  status: 'expected' | 'late' | 'inactive'
  included: boolean
  evidence: { id: number; createdAt: number; amountCents: number }[]
}
export type ForecastEvent = {
  patternId: string
  accountId: number
  dueAt: number
  /** Late estimates are placed on today, preserving their original expected date above. */
  projectedAt: number
  amountCents: number
}
export type AccountForecast = {
  accountId: number
  name: string
  currency: string
  lastSyncedAt: number | null
  openingCents: number
  incomeCents: number
  expensesCents: number
  endingCents: number
  lowestCents: number
  firstShortfallAt: number | null
  points: { date: number; balanceCents: number; lowCents: number }[]
}
export type CashForecast = {
  asOf: number
  through: number
  patterns: ForecastPattern[]
  events: ForecastEvent[]
  accounts: AccountForecast[]
  warnings: string[]
}
