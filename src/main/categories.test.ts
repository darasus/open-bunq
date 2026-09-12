import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import {
  categorizationStatus,
  categoryByRule,
  counterpartyCategory,
  ensureCounterparties,
  setCounterpartyCategory
} from './categories'
import { getDb } from './db'
import { resetDb, seedAccount, seedTransaction, teardownDb } from './__tests__/helpers'

beforeEach(() => resetDb())
afterAll(() => teardownDb())

describe('categoryByRule', () => {
  it.each([
    ['Albert Heijn 1234 AMSTERDAM', 'groceries'],
    ['AH to go Centraal', 'groceries'],
    ['Jumbo Supermarkten', 'groceries'],
    ['Thuisbezorgd.nl', 'dining'],
    ['NS Reizigers', 'transport'],
    ['NS-GROEP N.V.', 'transport'],
    ['Shell Express Amsterdam', 'transport'],
    ['KLM Royal Dutch Airlines', 'travel'],
    ['Netflix.com', 'subscriptions'],
    ['Belastingdienst Apeldoorn', 'taxes'],
    ['Zilveren Kruis Zorgverzekeringen', 'insurance'],
    ['Apotheek De Brug', 'health'],
    ['bol.com b.v.', 'shopping'],
    ['Eneco Services', 'utilities'],
    ['Vesteda Investment Management', 'housing'],
    ['bunq B.V.', 'fees'],
    ['Salaris september', 'income'],
    ['DEGIRO B.V.', 'investments'],
    ['Geldmaat Amsterdam', 'cash'],
    ['Pathé Arena', 'entertainment'],
    ['Universiteit van Amsterdam', 'education'],
    ['Unive Verzekeringen', 'insurance'],
    ['Rijksmuseum', 'entertainment'],
    ['Kinderopvang Zonnetje', 'family']
  ])('classifies %s as %s', (name, category) => {
    expect(categoryByRule(name)).toBe(category)
  })

  it('is case-insensitive and normalises whitespace', () => {
    expect(categoryByRule('ALBERT   HEIJN')).toBe('groceries')
    expect(categoryByRule('albert heijn')).toBe('groceries')
  })

  it('does not let a short keyword match inside a longer word', () => {
    // "ah " needs the trailing space; "Ahmed" is a person, not a supermarket.
    expect(categoryByRule('Ahmed')).toBe('other')
    // "ns " must not fire on "Hans", and "unive" must not fire on "universiteit".
    expect(categoryByRule('Hans Anders')).toBe('health')
    expect(categoryByRule('Secret Cinema')).toBe('other')
    expect(categoryByRule('NS Groep')).toBe('transport')
  })

  it('falls back to other', () => {
    expect(categoryByRule('J. Jansen')).toBe('other')
    expect(categoryByRule('')).toBe('other')
  })
})

describe('counterparty table', () => {
  it('ensureCounterparties inserts a rule-categorised row for every new name', () => {
    seedAccount({ id: 1 })
    const now = Date.now()
    seedTransaction({ accountId: 1, amountCents: -1000, createdAt: now, counterpartyName: 'Jumbo' })
    seedTransaction({ accountId: 1, amountCents: -2000, createdAt: now, counterpartyName: 'Jumbo' })
    seedTransaction({
      accountId: 1,
      amountCents: -500,
      createdAt: now,
      counterpartyName: 'J. Jansen'
    })
    seedTransaction({ accountId: 1, amountCents: -500, createdAt: now, counterpartyName: '' })

    expect(ensureCounterparties()).toBe(2)
    expect(counterpartyCategory('Jumbo')).toBe('groceries')
    expect(counterpartyCategory('J. Jansen')).toBe('other')
    expect(categorizationStatus()).toEqual({ total: 2, uncategorized: 1 })

    // Idempotent: a second pass finds nothing new.
    expect(ensureCounterparties()).toBe(0)
  })

  it('a user override wins and is never overwritten by the rule pass', () => {
    seedAccount({ id: 1 })
    seedTransaction({
      accountId: 1,
      amountCents: -1000,
      createdAt: Date.now(),
      counterpartyName: 'Jumbo'
    })
    setCounterpartyCategory('Jumbo', 'business_expenses')
    ensureCounterparties()

    expect(counterpartyCategory('Jumbo')).toBe('business_expenses')
    const row = getDb().get<{ source: string }>(
      sql`SELECT source FROM counterparty WHERE name = 'Jumbo'`
    )
    expect(row?.source).toBe('user')
    expect(categorizationStatus().uncategorized).toBe(0)
  })

  it('unknown names read as other', () => {
    expect(counterpartyCategory('nobody')).toBe('other')
  })
})
