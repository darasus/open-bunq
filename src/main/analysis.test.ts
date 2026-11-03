import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  balanceHistory,
  categorySummary,
  findRecurring,
  insights,
  monthlySummary
} from './analysis'
import { ensureCounterparties } from './categories'
import {
  DAY,
  daysAgo,
  resetDb,
  seedAccount,
  seedTransaction,
  teardownDb
} from './__tests__/helpers'

const OWN_IBAN_A = 'NL00BUNQ0000000001'
const OWN_IBAN_B = 'NL00BUNQ0000000002'

beforeEach(() => {
  resetDb()
  seedAccount({ id: 1, iban: OWN_IBAN_A, balanceCents: 100_000, label: 'personal' })
  seedAccount({ id: 2, iban: OWN_IBAN_B, balanceCents: 50_000, label: 'business' })
})
afterAll(() => teardownDb())

/** Pays `name` every `everyDays` days, `count` times, ending `endDaysAgo` days ago. */
function payRegularly(
  name: string,
  cents: number,
  everyDays: number,
  count: number,
  endDaysAgo = 1,
  jitterCents = 0
): void {
  for (let i = 0; i < count; i++) {
    seedTransaction({
      accountId: 1,
      amountCents: -(cents + (i % 2 === 0 ? jitterCents : -jitterCents)),
      createdAt: daysAgo(endDaysAgo + (count - 1 - i) * everyDays),
      counterpartyName: name
    })
  }
}

describe('findRecurring', () => {
  it('detects a monthly subscription with a stable amount', () => {
    payRegularly('Netflix', 1599, 30, 4)
    ensureCounterparties()

    const [item] = findRecurring({}, 6)
    expect(item).toMatchObject({
      counterparty: 'Netflix',
      category: 'subscriptions',
      cadence: 'monthly',
      averageCents: 1599,
      monthlyCents: 1599,
      payments: 4
    })
    // Seeds fall on local calendar days, so a clock change between payments skews the average gap.
    const drift = item.nextExpectedAt - (item.lastPaidAt + 30 * DAY)
    expect(Math.abs(drift)).toBeLessThanOrEqual(DAY / 24)
  })

  it('tolerates small amount and date jitter', () => {
    payRegularly('Eneco', 12_000, 31, 4, 2, 200)
    expect(findRecurring({}, 6)).toHaveLength(1)
  })

  it('needs at least three payments', () => {
    payRegularly('Spotify', 999, 30, 2)
    expect(findRecurring({}, 6)).toEqual([])
  })

  it('ignores three weekly payments but accepts six', () => {
    payRegularly('Bakkerij', 450, 7, 3)
    expect(findRecurring({}, 6)).toEqual([])

    payRegularly('Sportschool', 2500, 7, 6)
    const items = findRecurring({}, 6)
    expect(items.map((i) => i.counterparty)).toEqual(['Sportschool'])
    expect(items[0].cadence).toBe('weekly')
    expect(items[0].monthlyCents).toBe(Math.round(2500 * 4.33))
  })

  it('rejects irregular intervals and unstable amounts', () => {
    // Same counterparty, gaps of 3, 40 and 5 days.
    for (const d of [50, 47, 7, 2]) {
      seedTransaction({
        accountId: 1,
        amountCents: -3000,
        createdAt: daysAgo(d),
        counterpartyName: 'Random Shop'
      })
    }
    // Regular dates, amounts all over the place.
    for (const [i, cents] of [1000, 9000, 1500, 12_000].entries()) {
      seedTransaction({
        accountId: 1,
        amountCents: -cents,
        createdAt: daysAgo(1 + i * 30),
        counterpartyName: 'Restaurant'
      })
    }
    expect(findRecurring({}, 6)).toEqual([])
  })

  it('classifies quarterly and yearly cadences and normalises to a monthly amount', () => {
    payRegularly('Waterschap', 9000, 91, 3)
    payRegularly('ANWB', 12_000, 365, 3)
    const byName = Object.fromEntries(findRecurring({}, 30).map((i) => [i.counterparty, i]))
    expect(byName.Waterschap.cadence).toBe('quarterly')
    expect(byName.Waterschap.monthlyCents).toBe(3000)
    expect(byName.ANWB.cadence).toBe('yearly')
    expect(byName.ANWB.monthlyCents).toBe(1000)
  })

  it('excludes transfers between own accounts and respects the scope', () => {
    payRegularly('Netflix', 1599, 30, 4)
    for (let i = 0; i < 4; i++) {
      seedTransaction({
        accountId: 1,
        amountCents: -50_000,
        createdAt: daysAgo(3 + i * 30),
        counterpartyName: 'My savings',
        counterpartyIban: OWN_IBAN_B
      })
    }
    expect(findRecurring({}, 6).map((i) => i.counterparty)).toEqual(['Netflix'])
    expect(findRecurring({ accountId: 2 }, 6)).toEqual([])
    expect(findRecurring({ label: 'business' }, 6)).toEqual([])
    expect(findRecurring({ label: 'personal' }, 6)).toHaveLength(1)
  })
})

describe('monthlySummary', () => {
  it('splits income and spending per month, skipping internal transfers, with a stable axis', () => {
    const now = new Date()
    const thisMonth = new Date(now.getFullYear(), now.getMonth(), 2, 12).getTime()
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 2, 12).getTime()

    seedTransaction({
      accountId: 1,
      amountCents: 300_000,
      createdAt: thisMonth,
      counterpartyName: 'Employer'
    })
    seedTransaction({
      accountId: 1,
      amountCents: -12_000,
      createdAt: thisMonth,
      counterpartyName: 'Jumbo'
    })
    seedTransaction({
      accountId: 1,
      amountCents: -50_000,
      createdAt: thisMonth,
      counterpartyName: 'Savings',
      counterpartyIban: OWN_IBAN_B
    })
    seedTransaction({
      accountId: 2,
      amountCents: 50_000,
      createdAt: thisMonth,
      counterpartyName: 'Main',
      counterpartyIban: OWN_IBAN_A
    })
    seedTransaction({
      accountId: 1,
      amountCents: -8_000,
      createdAt: lastMonth,
      counterpartyName: 'Jumbo'
    })

    const months = monthlySummary({}, 3)
    expect(months).toHaveLength(3)
    expect(months[0]).toMatchObject({ incomeCents: 0, spendingCents: 0, netCents: 0 })
    expect(months[1]).toMatchObject({ incomeCents: 0, spendingCents: 8_000, netCents: -8_000 })
    expect(months[2]).toMatchObject({
      incomeCents: 300_000,
      spendingCents: 12_000,
      netCents: 288_000
    })

    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    expect(months[2].month).toBe(key)

    expect(monthlySummary({ accountId: 2 }, 1)[0]).toMatchObject({
      incomeCents: 0,
      spendingCents: 0
    })
  })
})

describe('categorySummary', () => {
  it('groups spending by counterparty category, with unknown names as other', () => {
    const now = Date.now()
    seedTransaction({
      accountId: 1,
      amountCents: -1000,
      createdAt: now - DAY,
      counterpartyName: 'Jumbo'
    })
    seedTransaction({
      accountId: 1,
      amountCents: -2500,
      createdAt: now - DAY,
      counterpartyName: 'Albert Heijn'
    })
    seedTransaction({
      accountId: 1,
      amountCents: -999,
      createdAt: now - DAY,
      counterpartyName: 'J. Jansen'
    })
    seedTransaction({
      accountId: 1,
      amountCents: 5000,
      createdAt: now - DAY,
      counterpartyName: 'Refund'
    })
    seedTransaction({
      accountId: 1,
      amountCents: -7000,
      createdAt: now - 40 * DAY,
      counterpartyName: 'Jumbo'
    })
    ensureCounterparties()

    const totals = categorySummary({}, now - 10 * DAY, now)
    expect(totals).toEqual([
      { category: 'groceries', spentCents: 3500, count: 2 },
      { category: 'other', spentCents: 999, count: 1 }
    ])
  })
})

describe('balanceHistory', () => {
  it('reconstructs daily balances backwards from the current balance', () => {
    seedTransaction({ accountId: 1, amountCents: -10_000, createdAt: daysAgo(0) })
    seedTransaction({ accountId: 1, amountCents: 30_000, createdAt: daysAgo(1) })
    seedTransaction({ accountId: 2, amountCents: -5_000, createdAt: daysAgo(1) })

    const points = balanceHistory({ accountId: 1 }, 3)
    expect(points.map((p) => p.balanceCents)).toEqual([80_000, 110_000, 100_000])

    const all = balanceHistory({}, 3)
    expect(all.map((p) => p.balanceCents)).toEqual([135_000, 160_000, 150_000])
  })
})

describe('insights', () => {
  it('returns nothing on an empty database', () => {
    expect(insights({})).toEqual([])
  })

  it('reports recurring payments and unusually large first-time payments', () => {
    payRegularly('Netflix', 1599, 30, 4)
    seedTransaction({
      accountId: 1,
      amountCents: -250_000,
      createdAt: daysAgo(2),
      counterpartyName: 'Coolblue'
    })
    ensureCounterparties()

    const byKind = Object.fromEntries(insights({}).map((i) => [i.kind, i]))
    expect(byKind.recurring.title).toMatch(/1 recurring payment/)
    expect(byKind.unusual.title).toMatch(/1 unusually large payment/)
    expect(byKind.unusual.detail).toContain('Coolblue')
    expect(byKind.unusual.detail).toContain('first time')
  })
})
