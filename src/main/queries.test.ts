import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { periodRange } from '../shared/periods'
import {
  balanceHistory,
  categorySummary,
  findRecurring,
  insights,
  monthlySummary,
  topCounterparties
} from './analysis'
import { ensureCounterparties } from './categories'
import { listTransactions, transactionCurrencies } from './queries'
import { daysAgo, resetDb, seedAccount, seedTransaction, teardownDb } from './__tests__/helpers'

const page = { limit: 60, offset: 0, currency: 'EUR' }
const own = 'NL00BUNQ0000000002'

beforeEach(() => {
  resetDb()
  seedAccount({ id: 1, balanceCents: 5000 })
  seedAccount({ id: 2, iban: own, label: 'business', currency: 'USD', balanceCents: 2000 })
})
afterAll(teardownDb)

describe('transaction drill-down', () => {
  it('totals all matches across pages, excluding own transfers and other currencies', () => {
    const row = { accountId: 1, createdAt: Date.now(), counterpartyName: 'Jumbo' }
    seedTransaction({ ...row, amountCents: 500 })
    seedTransaction({ ...row, amountCents: -1000 })
    seedTransaction({ ...row, amountCents: -250 })
    seedTransaction({ ...row, amountCents: -700, counterpartyIban: own })
    seedTransaction({ ...row, amountCents: -2000, currency: 'USD' })
    seedTransaction({ ...row, amountCents: 2500, accountId: 2, currency: 'USD' })
    ensureCounterparties()

    const first = listTransactions({ ...page, limit: 1 })
    expect(first.rows).toHaveLength(1)
    expect(first.total).toBe(4)
    expect(first.totals).toEqual({ incomeCents: 500, spendingCents: 1250 })
    expect(listTransactions({ ...page, offset: 1, limit: 1 }).totals).toEqual(first.totals)
    expect(listTransactions({ ...page, currency: undefined }).totals).toBeUndefined()
    expect(listTransactions({ ...page, flow: 'external' }).total).toBe(3)
    expect(listTransactions({ ...page, flow: 'transfers' }).rows).toMatchObject([
      { internal: true, category: 'transfers' }
    ])
    expect(listTransactions({ ...page, flow: 'income' }).rows).toMatchObject([
      { internal: false, amountCents: 500 }
    ])
    const spending = listTransactions({ ...page, category: 'groceries', flow: 'spending' })
    expect(spending.total).toBe(2)
    expect(spending.totals?.spendingCents).toBe(
      monthlySummary({ currency: 'EUR' }, 1)[0].spendingCents
    )
    expect(spending.totals?.spendingCents).toBe(
      categorySummary({ currency: 'EUR' }, 0, Date.now() + 1)[0].spentCents
    )
    expect(transactionCurrencies({ label: 'personal' }).sort()).toEqual(['EUR', 'USD'])
    expect(transactionCurrencies({ accountId: 2 })).toEqual(['USD'])
    expect(listTransactions({ ...page, currency: 'USD', label: 'business' }).totals).toEqual({
      incomeCents: 2500,
      spendingCents: 0
    })
  })

  it('distinguishes an exact merchant from literal substring searches and unnamed payments', () => {
    const row = { accountId: 1, createdAt: Date.now(), amountCents: -100 }
    seedTransaction({ ...row, counterpartyName: 'Shop' })
    seedTransaction({ ...row, counterpartyName: 'Shop_2' })
    seedTransaction({ ...row, counterpartyName: '', description: 'SHOP 50% off' })
    expect(listTransactions({ ...page, counterparty: 'Shop' }).total).toBe(1)
    expect(listTransactions({ ...page, counterparty: '', search: '%' }).total).toBe(1)
    expect(listTransactions({ ...page, search: '_' }).total).toBe(1)
    expect(listTransactions({ ...page, search: 'shop' }).total).toBe(3)
    expect(listTransactions({ ...page, search: '%', counterparty: 'Shop' }).total).toBe(0)
  })

  it('matches category totals up to the exclusive end of the month', () => {
    const range = periodRange('2024-02')
    for (const createdAt of [range.from! - 1, range.from!, range.to! - 1, range.to!]) {
      seedTransaction({ accountId: 1, amountCents: -100, createdAt })
    }
    const result = listTransactions({ ...page, ...range, flow: 'spending', category: 'other' })
    expect(result.total).toBe(2)
    expect(result.totals?.spendingCents).toBe(200)
    expect(topCounterparties({ currency: 'EUR' }, '2024-02', 8)).toMatchObject([
      { count: 2, spentCents: 200 }
    ])
    expect(topCounterparties({ currency: 'USD' }, '2024-02', 8)).toEqual([])
  })

  it('keeps balance history, recurring payments and insights in the selected currency', () => {
    for (const n of [0, 30, 60, 90]) {
      seedTransaction({ accountId: 2, currency: 'USD', createdAt: daysAgo(n), amountCents: -1234 })
    }
    const usd = { currency: 'USD' }
    const eur = { currency: 'EUR' }
    expect(balanceHistory(usd, 2).map((p) => p.balanceCents)).toEqual([3234, 2000])
    expect(balanceHistory(eur, 2).map((p) => p.balanceCents)).toEqual([5000, 5000])
    expect(findRecurring(eur, 6)).toEqual([])
    expect(findRecurring(usd, 6)).toHaveLength(1)
    expect(insights(usd).find((i) => i.kind === 'recurring')?.title).toContain('$')
    expect(insights(eur)).toEqual([])
  })
})

describe('local calendar filters', () => {
  it('counts today in the 90-day range across summer time changes', () => {
    expect(periodRange('90d', new Date(2026, 3, 1, 16))).toEqual({
      from: new Date(2026, 0, 2).getTime(),
      to: new Date(2026, 3, 2).getTime()
    })
  })
  it('handles year and leap month boundaries', () => {
    expect(periodRange('lastMonth', new Date(2026, 0, 31))).toEqual({
      from: new Date(2025, 11, 1).getTime(),
      to: new Date(2026, 0, 1).getTime()
    })
    expect(periodRange('month', new Date(2024, 1, 29))).toEqual({
      from: new Date(2024, 1, 1).getTime(),
      to: new Date(2024, 2, 1).getTime()
    })
  })
})
