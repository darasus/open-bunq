import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { cashForecast, advanceDue } from './forecast'
import type { ForecastInput } from '../shared/forecast'
import { resetDb, seedAccount, seedTransaction, teardownDb } from './__tests__/helpers'
import { setCounterpartyCategory } from './categories'
import { setSetting } from './settings'

const now = new Date(2026, 8, 19, 14)
const input: ForecastInput = { scope: {}, days: 30, includeIncome: true, excludedPatternIds: [] }
const at = (month: number, day = 20, year = 2026) => new Date(year, month - 1, day, 12).getTime()
function monthly(
  name: string,
  amountCents = -10000,
  accountId = 1,
  day = 20,
  months = [6, 7, 8],
  currency = 'EUR'
) {
  return months.map((month) =>
    seedTransaction({
      accountId,
      amountCents,
      counterpartyName: name,
      currency,
      createdAt: at(month, day)
    })
  )
}
function intervals(
  name: string,
  gap: number,
  count: number,
  last = at(9, 17),
  amountCents = -1000
) {
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(last)
    d.setDate(d.getDate() - gap * i)
    seedTransaction({ accountId: 1, amountCents, counterpartyName: name, createdAt: d.getTime() })
  }
}
beforeEach(() => {
  resetDb()
  seedAccount({
    id: 1,
    name: 'Daily',
    balanceCents: 15000,
    backfillDone: true,
    lastSyncedAt: now.getTime()
  })
  seedAccount({
    id: 2,
    name: 'Work',
    label: 'business',
    balanceCents: 900000,
    backfillDone: true,
    lastSyncedAt: now.getTime()
  })
})
afterAll(teardownDb)

describe('calendar schedules', () => {
  it('clamps February without letting later occurrences drift', () => {
    const last = at(1, 31)
    expect(advanceDue(last, 'monthly', 1, true)).toBe(at(2, 28))
    expect(advanceDue(last, 'monthly', 2, true)).toBe(at(3, 31))
    expect(advanceDue(at(1, 30), 'monthly', 2, false)).toBe(at(3, 30))
  })
  it('handles leap days, annual rollover and quarterly anchors', () => {
    expect(advanceDue(at(2, 29, 2024), 'yearly', 1, true)).toBe(at(2, 28, 2025))
    expect(advanceDue(at(12, 31), 'monthly', 1, true)).toBe(at(1, 31, 2027))
    expect(advanceDue(at(11, 30), 'quarterly', 1, true)).toBe(at(2, 28, 2027))
  })
  it('keeps weekly and fortnightly occurrences on local calendar dates through DST', () => {
    expect(advanceDue(at(3, 25), 'weekly', 1, false)).toBe(at(4, 1))
    expect(advanceDue(at(10, 20), 'fortnightly', 1, false)).toBe(at(11, 3))
    expect(new Date(advanceDue(at(3, 25), 'weekly', 1, false)).getHours()).toBe(12)
  })
})

describe('pattern detection', () => {
  it('detects monthly bills with source evidence and categories', () => {
    const ids = monthly('Rent')
    setCounterpartyCategory('Rent', 'housing')
    const result = cashForecast(input, now)
    expect(result.patterns[0]).toMatchObject({
      counterparty: 'Rent',
      cadence: 'monthly',
      amountCents: -10000,
      nextDueAt: at(9, 20),
      category: 'housing',
      included: true,
      status: 'expected'
    })
    expect(result.patterns[0].evidence.map((p) => p.id)).toEqual(ids)
    expect(result.events).toHaveLength(1)
  })
  it('requires six weekly and four fortnightly observations', () => {
    intervals('Weekly', 7, 6)
    intervals('Too few weekly', 7, 5)
    intervals('Fortnightly', 14, 4)
    intervals('Too few fortnightly', 14, 3)
    expect(
      cashForecast(input, now)
        .patterns.map((p) => p.counterparty)
        .sort()
    ).toEqual(['Fortnightly', 'Weekly'])
  })
  it('detects quarterly and yearly patterns from available history', () => {
    monthly('Quarterly', -30000, 1, 20, [12, 3, 6]) // Dec is future and excluded; provide previous December.
    seedTransaction({
      accountId: 1,
      amountCents: -30000,
      counterpartyName: 'Quarterly',
      createdAt: at(12, 20, 2025)
    })
    for (const year of [2024, 2025, 2026])
      seedTransaction({
        accountId: 1,
        amountCents: -12000,
        counterpartyName: 'Annual',
        createdAt: at(8, 20, year)
      })
    const result = cashForecast(input, now)
    expect(result.patterns.find((p) => p.counterparty === 'Quarterly')?.cadence).toBe('quarterly')
    expect(result.patterns.find((p) => p.counterparty === 'Annual')?.cadence).toBe('yearly')
    expect(result.events).toHaveLength(1) // Annual payment is outside this horizon.
  })
  it('does not classify irregular dates, variable amounts or two payments as recurring', () => {
    monthly('Irregular', -1000, 1, 20, [5, 7, 8])
    monthly('Only two', -1000, 1, 20, [7, 8])
    monthly('Variable', -1000, 1, 20, [6, 7])
    monthly('Variable', -10000, 1, 20, [8])
    expect(cashForecast(input, now).patterns).toEqual([])
  })
  it('keeps accounts, currencies and payment directions separate', () => {
    monthly('Service', -1000, 1)
    monthly('Service', -2000, 2)
    monthly('Service', 30000, 1)
    monthly('USD service', -4000, 1, 20, [6, 7, 8], 'USD')
    const result = cashForecast(input, now)
    expect(result.patterns).toHaveLength(3)
    expect(new Set(result.patterns.map((p) => p.id)).size).toBe(3)
    expect(result.accounts[0].incomeCents).toBe(30000)
    expect(result.accounts[0].expensesCents).toBe(1000)
    expect(result.accounts[1].expensesCents).toBe(2000)
    expect(result.warnings.join(' ')).toContain('different currency')
  })
  it('never combines incomplete histories across accounts', () => {
    monthly('Same merchant', -1000, 1, 20, [7, 8])
    monthly('Same merchant', -1000, 2, 20, [6])
    expect(cashForecast(input, now).patterns).toEqual([])
  })
  it('excludes internal transfers, inactive accounts and future payments', () => {
    seedAccount({ id: 3, status: 'CANCELLED' })
    monthly('Closed', -1000, 3)
    for (const month of [6, 7, 8])
      seedTransaction({
        accountId: 1,
        amountCents: -1000,
        counterpartyName: 'Internal',
        counterpartyIban: 'NL00BUNQ0000000002',
        createdAt: at(month)
      })
    monthly('Future', -1000, 1, 20, [8, 9, 10])
    expect(cashForecast(input, now).patterns).toEqual([])
    expect(cashForecast(input, now).accounts).toHaveLength(2)
  })
  it('uses a median amount and a stable identity after another payment or category correction', () => {
    monthly('Service', -1000, 1, 20, [6, 7])
    monthly('Service', -1100, 1, 20, [8])
    const before = cashForecast(input, now).patterns[0]
    expect(before.amountCents).toBe(-1000)
    monthly('Service', -1100, 1, 20, [9])
    setCounterpartyCategory('Service', 'subscriptions')
    const after = cashForecast(input, new Date(2026, 8, 21)).patterns[0]
    expect(after.id).toBe(before.id)
    expect(after.amountCents).toBe(-1100)
  })
  it('retains month-end anchors after a short month', () => {
    for (const [month, day] of [
      [12, 31],
      [1, 31],
      [2, 28]
    ])
      seedTransaction({
        accountId: 1,
        amountCents: -1000,
        counterpartyName: 'Month end',
        createdAt: at(month, day, month === 12 ? 2025 : 2026)
      })
    const result = cashForecast(input, new Date(2026, 2, 10))
    expect(result.patterns[0].nextDueAt).toBe(at(3, 31))
  })
})

describe('projections and scenarios', () => {
  it('projects each account separately and flags a shortfall that a pooled balance would hide', () => {
    monthly('Rent', -20000)
    const result = cashForecast(input, now)
    expect(result.accounts[0]).toMatchObject({
      openingCents: 15000,
      endingCents: -5000,
      lowestCents: -5000,
      firstShortfallAt: at(9, 20)
    })
    expect(result.accounts[1]).toMatchObject({ endingCents: 900000, firstShortfallAt: null })
    expect(result.accounts[0].points).toHaveLength(30)
    expect(result.through).toBe(at(10, 18))
  })
  it('checks bills before income on the same day even if the closing balance is positive', () => {
    monthly('Rent', -20000)
    monthly('Salary', 300000)
    const a = cashForecast(input, now).accounts[0]
    expect(a.endingCents).toBe(295000)
    expect(a.lowestCents).toBe(-5000)
    expect(a.firstShortfallAt).toBe(at(9, 20))
    expect(a.points[1]).toMatchObject({ lowCents: -5000, balanceCents: 295000 })
  })
  it('repeats payments within the selected inclusive horizon without counting paid occurrences again', () => {
    monthly('Service', -1000, 1, 19, [7, 8, 9])
    const result = cashForecast({ ...input, days: 90 }, now)
    expect(result.events.map((e) => e.dueAt)).toEqual([at(10, 19), at(11, 19)])
    expect(result.accounts[0].expensesCents).toBe(2000)
  })
  it('includes payments due exactly on the last day and excludes the next day', () => {
    monthly('Last day', -1000, 1, 18, [7, 8, 9])
    monthly('After window', -1000, 1, 19, [7, 8, 9])
    const result = cashForecast(input, now)
    expect(result.events).toHaveLength(1)
    expect(result.events[0].dueAt).toBe(at(10, 18))
  })
  it('places a recently missed estimate on today and does not roll old misses forward', () => {
    monthly('Late', -1000, 1, 17)
    monthly('Stopped', -1000, 1, 10)
    const result = cashForecast(input, now)
    expect(result.patterns.find((p) => p.counterparty === 'Late')).toMatchObject({
      status: 'late',
      included: true
    })
    expect(result.patterns.find((p) => p.counterparty === 'Stopped')).toMatchObject({
      status: 'inactive',
      included: false
    })
    expect(result.events[0]).toMatchObject({ dueAt: at(9, 17), projectedAt: at(9, 19) })
    expect(result.events).toHaveLength(2) // Late Sep 17 and next Oct 17.
  })
  it('supports income-off and individual exclusions without changing stored data', () => {
    monthly('Bill', -1000)
    monthly('Salary', 30000)
    const original = cashForecast(input, now)
    const id = original.patterns.find((p) => p.counterparty === 'Bill')!.id
    const result = cashForecast({ ...input, includeIncome: false, excludedPatternIds: [id] }, now)
    expect(result.events).toEqual([])
    expect(result.accounts[0].endingCents).toBe(15000)
    expect(result.patterns.every((p) => !p.included)).toBe(true)
    expect(cashForecast(input, now)).toEqual(original)
  })
  it('preserves independent non-EUR accounts without conversion', () => {
    seedAccount({
      id: 3,
      currency: 'USD',
      balanceCents: 100000,
      backfillDone: true,
      lastSyncedAt: now.getTime()
    })
    monthly('US bill', -5000, 3, 20, [6, 7, 8], 'USD')
    expect(cashForecast(input, now).accounts.find((a) => a.accountId === 3)).toMatchObject({
      currency: 'USD',
      endingCents: 95000
    })
  })
  it('honors account and personal/business scope for both balances and patterns', () => {
    monthly('Personal', -1000)
    monthly('Work', -2000, 2)
    const result = cashForecast({ ...input, scope: { label: 'business' } }, now)
    expect(result.accounts.map((a) => a.accountId)).toEqual([2])
    expect(result.patterns.map((p) => p.counterparty)).toEqual(['Work'])
    expect(
      cashForecast({ ...input, scope: { accountId: 1, label: 'business' } }, now).accounts
    ).toEqual([])
  })
  it('works without provider keys in local-only mode and returns history/freshness caveats', () => {
    setSetting('ai.localOnly', 'true')
    seedAccount({ id: 3 })
    const result = cashForecast(input, now)
    expect(result.warnings.join(' ')).toContain('Historical sync is incomplete')
    expect(result.warnings.join(' ')).toContain('last 24 hours')
    expect(result.events).toEqual([])
    expect(result.accounts[0].endingCents).toBe(15000)
  })
  it('flags an already-negative balance even without detected payments', () => {
    seedAccount({ id: 3, balanceCents: -100 })
    expect(cashForecast(input, now).accounts.find((a) => a.accountId === 3)).toMatchObject({
      lowestCents: -100,
      firstShortfallAt: at(9, 19)
    })
  })
  it('rejects invalid IPC inputs and returns a useful empty scope', () => {
    for (const patch of [
      { days: 365 },
      { includeIncome: 'yes' },
      { scope: { accountId: -1 } },
      { excludedPatternIds: ['bad'] },
      { scope: { label: 'unknown' } }
    ])
      expect(() => cashForecast({ ...input, ...patch } as ForecastInput, now)).toThrow()
    expect(cashForecast({ ...input, scope: { accountId: 999 } }, now)).toMatchObject({
      accounts: [],
      patterns: [],
      events: []
    })
  })
})
