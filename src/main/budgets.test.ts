import { setAccountLabel } from './queries'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  budgetOverview,
  budgetPayments,
  copyPreviousBudgets,
  deleteBudget,
  saveBudget
} from './budgets'
import { parseBudgetAmount, type BudgetInput, type BudgetQuery } from '../shared/budgets'
import { resetDb, seedAccount, seedTransaction, teardownDb } from './__tests__/helpers'
import { setCounterpartyCategory } from './categories'
import { getDb, closeDb } from './db'
import { categoryBudget } from './db/schema'
import { setSetting } from './settings'
import { wipeFinancialData } from './bunq/sync'

const now = new Date(2026, 8, 19, 12)
const query: BudgetQuery = { month: '2026-09', scope: {}, currency: 'EUR' }
const limit: BudgetInput = { ...query, category: 'groceries', limitCents: 10000 }
const at = (month: number, day = 10, hour = 12) => new Date(2026, month - 1, day, hour).getTime()
function pay(amountCents = -1000, other: Partial<Parameters<typeof seedTransaction>[0]> = {}) {
  return seedTransaction({
    accountId: 1,
    amountCents,
    createdAt: at(9),
    counterpartyName: 'Shop',
    ...other
  })
}
beforeEach(() => {
  resetDb()
  seedAccount({ id: 1, name: 'Daily', backfillDone: true, lastSyncedAt: now.getTime() })
  seedAccount({
    id: 2,
    name: 'Work',
    label: 'business',
    backfillDone: true,
    lastSyncedAt: now.getTime()
  })
  setCounterpartyCategory('Shop', 'groceries')
})
afterAll(teardownDb)

describe('budget persistence', () => {
  it('saves and updates one unique limit without creating duplicates', () => {
    saveBudget(limit)
    saveBudget({ ...limit, limitCents: 25000 })
    expect(budgetOverview(query, now).budgets).toMatchObject([
      {
        category: 'groceries',
        limitCents: 25000,
        spentCents: 0,
        remainingCents: 25000,
        status: 'within'
      }
    ])
    expect(getDb().select().from(categoryBudget).all()).toHaveLength(1)
  })
  it('keeps limits independent across months, scopes and currencies', () => {
    saveBudget(limit)
    saveBudget({ ...limit, month: '2026-08', limitCents: 20000 })
    saveBudget({ ...limit, scope: { accountId: 1 }, limitCents: 30000 })
    saveBudget({ ...limit, scope: { label: 'business' }, limitCents: 40000 })
    saveBudget({ ...limit, currency: 'USD', limitCents: 50000 })
    expect(budgetOverview(query, now).limitCents).toBe(10000)
    expect(budgetOverview({ ...query, month: '2026-08' }, now).limitCents).toBe(20000)
    expect(budgetOverview({ ...query, scope: { accountId: 1 } }, now).limitCents).toBe(30000)
    expect(budgetOverview({ ...query, scope: { label: 'business' } }, now).limitCents).toBe(40000)
    expect(budgetOverview({ ...query, currency: 'USD' }, now).limitCents).toBe(50000)
  })
  it('persists across database reopen and allows removal without changing payments', () => {
    saveBudget(limit)
    pay()
    const id = budgetOverview(query, now).budgets[0].id
    closeDb()
    expect(budgetOverview(query, now).budgets[0].limitCents).toBe(10000)
    deleteBudget(id)
    expect(budgetOverview(query, now)).toMatchObject({ budgets: [], totalSpentCents: 1000 })
  })
  it('copies only missing prior-month limits and preserves existing targets', () => {
    saveBudget({ ...limit, month: '2026-08' })
    saveBudget({ ...limit, month: '2026-08', category: 'dining', limitCents: 20000 })
    saveBudget({ ...limit, month: '2026-08', currency: 'USD', category: 'shopping' })
    saveBudget({ ...limit, month: '2026-08', scope: { accountId: 1 }, category: 'housing' })
    saveBudget({ ...limit, limitCents: 15000 })
    expect(copyPreviousBudgets(query)).toBe(1)
    expect(copyPreviousBudgets(query)).toBe(0)
    expect(budgetOverview(query, now).budgets.map((b) => [b.category, b.limitCents])).toEqual([
      ['dining', 20000],
      ['groceries', 15000]
    ])
    expect(
      budgetOverview({ ...query, month: '2026-08' }, now).budgets.find(
        (b) => b.category === 'groceries'
      )?.limitCents
    ).toBe(10000)
  })
  it('copies December into January and returns zero when no prior limits exist', () => {
    saveBudget({ ...limit, month: '2025-12' })
    expect(copyPreviousBudgets({ ...query, month: '2026-01' })).toBe(1)
    expect(copyPreviousBudgets({ ...query, month: '2026-06' })).toBe(0)
  })
  it('rejects invalid or nonexistent scopes, invalid categories, months and amounts', () => {
    for (const patch of [
      { limitCents: 0 },
      { limitCents: -1 },
      { limitCents: 1.5 },
      { limitCents: Infinity },
      { limitCents: 100_000_000_000 },
      { category: 'invalid' },
      { month: '2026-13' },
      { month: '1999-01' },
      { currency: 'eur' },
      { scope: { accountId: 999 } },
      { scope: { accountId: 1, label: 'personal' } }
    ])
      expect(() => saveBudget({ ...limit, ...patch } as BudgetInput)).toThrow()
    expect(() => copyPreviousBudgets({ ...query, scope: { accountId: 999 } })).toThrow(
      'No accounts'
    )
    expect(() => deleteBudget(-1)).toThrow()
  })
  it('works offline and removes limits during a financial data wipe', () => {
    setSetting('ai.localOnly', 'true')
    saveBudget(limit)
    expect(budgetOverview(query, now).budgets).toHaveLength(1)
    wipeFinancialData()
    expect(budgetOverview(query, now)).toMatchObject({ budgets: [], totalSpentCents: 0 })
  })
})

describe('spending against limits', () => {
  it('uses local month boundaries and excludes future timestamps', () => {
    saveBudget(limit)
    pay(-1000, { createdAt: at(9, 1, 0) })
    pay(-2000, { createdAt: at(8, 31, 23) })
    pay(-3000, { createdAt: now.getTime() })
    pay(-4000, { createdAt: at(10, 1, 0) })
    expect(budgetOverview(query, now).totalSpentCents).toBe(1000)
    expect(budgetOverview({ ...query, month: '2026-08' }, now).totalSpentCents).toBe(2000)
    expect(budgetOverview({ ...query, month: '2026-10' }, now).totalSpentCents).toBe(0)
  })
  it('counts gross outgoing payments, excludes internal transfers, and keeps currencies separate', () => {
    saveBudget(limit)
    pay(-1000)
    pay(500)
    pay(-5000, { counterpartyIban: 'NL00BUNQ0000000002' })
    pay(-3000, { currency: 'USD' })
    expect(budgetOverview(query, now)).toMatchObject({
      totalSpentCents: 1000,
      budgetedSpentCents: 1000
    })
    expect(budgetOverview({ ...query, currency: 'USD' }, now).totalSpentCents).toBe(3000)
    expect(budgetOverview(query, now).currencies).toEqual(['EUR', 'USD'])
  })
  it('does not pool overlapping scopes and follows current account labels', () => {
    saveBudget(limit)
    saveBudget({ ...limit, scope: { accountId: 1 } })
    pay(-1000)
    pay(-2000, { accountId: 2 })
    expect(budgetOverview(query, now)).toMatchObject({ limitCents: 10000, totalSpentCents: 3000 })
    expect(budgetOverview({ ...query, scope: { label: 'business' } }, now)).toMatchObject({
      limitCents: 0,
      totalSpentCents: 2000
    })
    expect(budgetOverview({ ...query, scope: { accountId: 1 } }, now).totalSpentCents).toBe(1000)
    setAccountLabel(1, 'business')
    expect(budgetOverview({ ...query, scope: { label: 'business' } }, now).totalSpentCents).toBe(
      3000
    )
    expect(budgetOverview(query, now).limitCents).toBe(10000)
  })
  it('counts historical spending from closed accounts', () => {
    seedAccount({ id: 3, status: 'CANCELLED' })
    pay(-1000, { accountId: 3 })
    expect(budgetOverview(query, now).totalSpentCents).toBe(1000)
  })
  it.each([
    [7999, 'within'],
    [8000, 'near'],
    [10000, 'at'],
    [10001, 'over']
  ] as const)('marks spending %i as %s', (spent, status) => {
    saveBudget(limit)
    pay(-spent)
    expect(budgetOverview(query, now).budgets[0]).toMatchObject({
      spentCents: spent,
      remainingCents: 10000 - spent,
      status
    })
  })
  it('shows unbudgeted categories and reflects manual category corrections immediately', () => {
    saveBudget(limit)
    pay(-3000)
    pay(-2000, { counterpartyName: 'Unknown merchant' })
    expect(budgetOverview(query, now).unbudgeted).toEqual([
      { category: 'other', spentCents: 2000, payments: 1 }
    ])
    setCounterpartyCategory('Shop', 'dining')
    const result = budgetOverview(query, now)
    expect(result.budgetedSpentCents).toBe(0)
    expect(result.unbudgeted.map((c) => c.category)).toEqual(['dining', 'other'])
    expect(result.totalSpentCents).toBe(5000)
  })
  it('returns only contributing transactions, with stable pagination and reconciled totals', () => {
    for (let i = 0; i < 55; i++) pay(-100)
    pay(500)
    pay(-100, { currency: 'USD' })
    pay(-100, { counterpartyName: 'Another' })
    pay(-100, { createdAt: at(8) })
    pay(-100, { counterpartyIban: 'NL00BUNQ0000000002' })
    const first = budgetPayments({ ...query, category: 'groceries', offset: 0 }, now)
    const second = budgetPayments({ ...query, category: 'groceries', offset: 50 }, now)
    expect(first.total).toBe(55)
    expect(first.rows).toHaveLength(50)
    expect(second.rows).toHaveLength(5)
    const rows = [...first.rows, ...second.rows]
    expect(new Set(rows.map((r) => r.id)).size).toBe(55)
    expect(-rows.reduce((sum, r) => sum + r.amountCents, 0)).toBe(
      budgetOverview(query, now).unbudgeted.find((r) => r.category === 'groceries')?.spentCents
    )
    expect(() => budgetPayments({ ...query, category: 'groceries', offset: -1 }, now)).toThrow()
  })
  it('reports missing history and stale syncs rather than treating an empty scope as complete', () => {
    seedAccount({ id: 3 })
    expect(budgetOverview(query, now).warnings.join(' ')).toContain('Historical sync is incomplete')
    expect(budgetOverview(query, now).warnings.join(' ')).toContain('last 24 hours')
    expect(
      budgetOverview({ ...query, scope: { accountId: 999 } }, now).warnings.join(' ')
    ).toContain('No accounts')
  })
})

describe('decimal input', () => {
  it('parses exact cents with either decimal separator and no floating-point errors', () => {
    expect(parseBudgetAmount('0.29')).toBe(29)
    expect(parseBudgetAmount(' 12,5 ')).toBe(1250)
    expect(parseBudgetAmount('500')).toBe(50000)
    expect(parseBudgetAmount('999999999.99')).toBe(99_999_999_999)
  })
  it('rejects zero, negative values, ambiguous grouping and excess precision', () => {
    for (const text of [
      '',
      '0',
      '-1',
      '1e3',
      '1,000',
      '1.001',
      '1,000.00',
      '10 000',
      'Infinity',
      '1000000000',
      '1.'
    ])
      expect(parseBudgetAmount(text)).toBeNull()
  })
})
