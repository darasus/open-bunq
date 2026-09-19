import type { AnalysisScope } from './ipc'

export type BriefInput = { month: string; scope: AnalysisScope }
export type BriefTransaction = {
  id: number
  accountId: number
  account: string
  name: string
  amountCents: number
  currency: string
  createdAt: number
  category: string
}
export type BriefFact = {
  id: string
  kind: 'totals' | 'category' | 'merchant' | 'unusual' | 'recurring' | 'price'
  title: string
  detail: string
  transactionIds: number[]
}
export type BriefTotals = {
  currency: string
  incomeCents: number
  spendingCents: number
  netCents: number
  previousIncomeCents: number
  previousSpendingCents: number
  previousNetCents: number
}
export type BriefSnapshot = {
  input: BriefInput
  scopeLabel: string
  from: number
  to: number
  previousFrom: number
  previousTo: number
  partial: boolean
  warnings: string[]
  totals: BriefTotals[]
  facts: BriefFact[]
  fingerprint: string
}
export type BriefNarrative = {
  findings: { title: string; explanation: string; factIds: string[] }[]
}
export type SavedBrief = {
  id: number
  createdAt: number
  model: string
  snapshot: BriefSnapshot
  narrative: BriefNarrative
}
export type BriefSummary = { id: number; month: string; scopeLabel: string; createdAt: number }
