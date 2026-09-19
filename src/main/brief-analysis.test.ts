import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { briefPeriods, buildBriefSnapshot } from './brief-analysis'
import { resetDb, seedAccount, seedTransaction, teardownDb } from './__tests__/helpers'
import { setCounterpartyCategory } from './categories'

const now = new Date(2026, 8, 19, 12)
const input = { month: '2026-09', scope: {} }
const date = (month: number, day = 10, hour = 10) => new Date(2026, month - 1, day, hour).getTime()
function pay(
  month: number,
  amountCents: number,
  name = 'Merchant',
  accountId = 1,
  currency = 'EUR'
) {
  return seedTransaction({
    accountId,
    amountCents,
    counterpartyName: name,
    currency,
    createdAt: date(month)
  })
}
beforeEach(() => {
  resetDb()
  seedAccount({ id: 1, name: 'Daily', backfillDone: true, lastSyncedAt: now.getTime() })
  seedAccount({
    id: 2,
    name: 'Business',
    label: 'business',
    backfillDone: true,
    lastSyncedAt: now.getTime()
  })
})
afterAll(teardownDb)

describe('brief periods', () => {
  it('compares the same local day and time and uses exclusive boundaries', () => {
    expect(briefPeriods(input, now)).toMatchObject({
      from: date(9, 1, 0),
      to: now.getTime(),
      previousFrom: date(8, 1, 0),
      previousTo: date(8, 19, 12),
      partial: true
    })
  })
  it('clamps a short previous month and handles leap years and January rollover', () => {
    expect(
      briefPeriods({ month: '2026-03', scope: {} }, new Date(2026, 2, 31, 12)).previousTo
    ).toBe(date(3, 1, 0))
    expect(
      briefPeriods({ month: '2024-03', scope: {} }, new Date(2024, 2, 29, 12)).previousTo
    ).toBe(new Date(2024, 1, 29, 12).getTime())
    expect(briefPeriods({ month: '2026-01', scope: {} }, now)).toMatchObject({
      previousFrom: new Date(2025, 11, 1).getTime(),
      previousTo: date(1, 1, 0),
      to: date(2, 1, 0),
      partial: false
    })
  })
  it('rejects invalid months, future periods and invalid scopes', () => {
    for (const month of ['2026-00', '2026-13', '1999-01', '2026-10', 'garbage'])
      expect(() => briefPeriods({ month, scope: {} }, now)).toThrow()
    expect(() => buildBriefSnapshot({ ...input, scope: { accountId: -1 } }, now)).toThrow()
    expect(() => buildBriefSnapshot({ ...input, scope: { accountId: 999 } }, now)).toThrow(
      'No accounts'
    )
  })
})

describe('brief facts', () => {
  it('keeps currencies separate, excludes own transfers, respects scope and time bounds', () => {
    pay(9, 10000)
    pay(9, -2000)
    pay(8, -1000)
    pay(9, -3000, 'Work', 2)
    pay(9, -4000, 'USD shop', 1, 'USD')
    seedTransaction({
      accountId: 1,
      amountCents: -90000,
      createdAt: date(9),
      counterpartyIban: 'NL00BUNQ0000000002'
    })
    seedTransaction({ accountId: 1, amountCents: -777, createdAt: date(8, 19, 12) })
    seedTransaction({ accountId: 1, amountCents: -888, createdAt: now.getTime() })
    const { snapshot, evidence } = buildBriefSnapshot(
      { ...input, scope: { label: 'personal' } },
      now
    )
    expect(snapshot.totals).toEqual([
      {
        currency: 'EUR',
        incomeCents: 10000,
        spendingCents: 2000,
        netCents: 8000,
        previousIncomeCents: 0,
        previousSpendingCents: 1000,
        previousNetCents: -1000
      },
      {
        currency: 'USD',
        incomeCents: 0,
        spendingCents: 4000,
        netCents: -4000,
        previousIncomeCents: 0,
        previousSpendingCents: 0,
        previousNetCents: 0
      }
    ])
    expect(evidence.map((r) => r.amountCents)).not.toContain(-777)
    expect(evidence.map((r) => r.amountCents)).not.toContain(-888)
    expect(evidence.map((r) => r.amountCents)).not.toContain(-90000)
  })
  it('includes disappearing categories and maps each change to complete evidence', () => {
    const previous = pay(8, -9000, 'Cafe')
    const current = pay(9, -1000, 'Bookshop')
    setCounterpartyCategory('Cafe', 'dining')
    setCounterpartyCategory('Bookshop', 'shopping')
    const { snapshot } = buildBriefSnapshot(input, now)
    expect(
      snapshot.facts.find((f) => f.title === 'Restaurants & bars: spending down')
    ).toMatchObject({
      transactionIds: [previous]
    })
    expect(snapshot.facts.find((f) => f.title === 'Shopping: spending up')).toMatchObject({
      transactionIds: [current]
    })
  })
  it('detects a new monthly pattern and a price rise with their historical payments', () => {
    for (const m of [7, 8, 9]) pay(m, -1500, 'New service')
    for (const m of [6, 7, 8]) pay(m, -2000, 'Old service')
    pay(9, -2500, 'Old service')
    const { snapshot } = buildBriefSnapshot(input, now)
    expect(snapshot.facts.find((f) => f.kind === 'recurring')?.transactionIds).toHaveLength(3)
    expect(snapshot.facts.find((f) => f.kind === 'price')?.transactionIds).toHaveLength(4)
  })
  it('does not infer increases from irregular payments or another account’s history', () => {
    for (const m of [6, 7, 8]) pay(m, -2000, 'Service', 2)
    pay(9, -2500, 'Service', 1)
    for (const m of [6, 7, 8]) pay(m, -2000 * m, 'Variable', 1)
    pay(9, -30000, 'Variable')
    expect(buildBriefSnapshot(input, now).snapshot.facts.filter((f) => f.kind === 'price')).toEqual(
      []
    )
  })
  it('uses only scoped prior history to identify unusual payments', () => {
    for (const m of [6, 7, 8]) pay(m, -1000, 'Shop')
    const unusual = pay(9, -6000, 'Shop')
    pay(9, -120000, 'First seen')
    const facts = buildBriefSnapshot(input, now).snapshot.facts.filter((f) => f.kind === 'unusual')
    expect(facts).toHaveLength(2)
    expect(facts[0].transactionIds).toContain(unusual)
  })
  it('fingerprints corrections, sync additions, day changes and comparison cutoff changes', () => {
    pay(9, -1000)
    seedTransaction({ accountId: 1, amountCents: -1234, createdAt: date(8, 19, 13) })
    const original = buildBriefSnapshot(input, now).snapshot.fingerprint
    expect(buildBriefSnapshot(input, new Date(2026, 8, 19, 12, 1)).snapshot.fingerprint).toBe(
      original
    )
    expect(buildBriefSnapshot(input, new Date(2026, 8, 19, 14)).snapshot.fingerprint).not.toBe(
      original
    )
    expect(buildBriefSnapshot(input, new Date(2026, 8, 20, 12)).snapshot.fingerprint).not.toBe(
      original
    )
    setCounterpartyCategory('Merchant', 'groceries')
    expect(buildBriefSnapshot(input, now).snapshot.fingerprint).not.toBe(original)
    const corrected = buildBriefSnapshot(input, now).snapshot.fingerprint
    pay(9, -333)
    expect(buildBriefSnapshot(input, now).snapshot.fingerprint).not.toBe(corrected)
  })
  it('reports missing and incomplete history without inventing activity', () => {
    seedAccount({ id: 3 })
    pay(9, -1000)
    const { snapshot } = buildBriefSnapshot(input, now)
    expect(snapshot.warnings.join(' ')).toContain('Historical sync is incomplete')
    expect(snapshot.warnings.join(' ')).toContain('No transactions in the comparison period')
    expect(snapshot.warnings.join(' ')).toContain('No earlier history')
    expect(buildBriefSnapshot({ month: '2025-01', scope: {} }, now).snapshot.totals).toEqual([])
  })
})
