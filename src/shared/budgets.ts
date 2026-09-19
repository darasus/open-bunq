import type { AnalysisScope } from './ipc'
import type { CategoryId } from './categories'

export type BudgetQuery = { month: string; scope: AnalysisScope; currency: string }
export type BudgetInput = BudgetQuery & { category: CategoryId; limitCents: number }
export type BudgetProgress = {
  id: number
  category: CategoryId
  limitCents: number
  spentCents: number
  remainingCents: number
  payments: number
  status: 'within' | 'near' | 'at' | 'over'
}
export type BudgetOverview = {
  scopeLabel: string
  currencies: string[]
  budgets: BudgetProgress[]
  unbudgeted: { category: CategoryId; spentCents: number; payments: number }[]
  limitCents: number
  budgetedSpentCents: number
  totalSpentCents: number
  warnings: string[]
}
export type BudgetPayment = {
  id: number
  accountName: string
  counterpartyName: string
  description: string
  createdAt: number
  amountCents: number
}

/** Decimal entry without floating-point rounding or ambiguous thousands separators. */
export function parseBudgetAmount(value: string): number | null {
  if (!/^\d{1,9}([.,]\d{1,2})?$/.test(value.trim())) return null
  const [whole, fraction = ''] = value.trim().split(/[.,]/)
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return cents > 0 && cents <= 99_999_999_999 ? cents : null
}
