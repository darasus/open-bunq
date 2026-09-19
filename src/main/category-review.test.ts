import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import Database from 'better-sqlite3'
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { CategoryId } from '../shared/categories'
import type { CategoryRuleInput } from '../shared/ipc'
import { resetDb, seedAccount, seedTransaction, teardownDb } from './__tests__/helpers'
import { counterpartyCategory, ensureCounterparties, setCounterpartyCategory } from './categories'
import {
  createCategoryRule,
  deleteCategoryRule,
  listCategoryReview,
  listCategoryRules,
  previewCategoryRule,
  reviewCounterparties
} from './category-review'
import { getDb } from './db'
import { categoryRule, counterparty } from './db/schema'

const pending = { filter: 'pending' as const, limit: 100, offset: 0 }
const all = { ...pending, filter: 'all' as const }
const rule = (
  pattern: string,
  category: CategoryId = 'business_expenses',
  matchType: 'equals' | 'contains' = 'contains'
): CategoryRuleInput => ({ pattern, category, matchType })
function merchant(name: string, createdAt = 100, description = 'A purchase'): void {
  seedTransaction({
    accountId: 1,
    amountCents: -1000,
    createdAt,
    description,
    counterpartyName: name
  })
  ensureCounterparties()
}
function row(name: string) {
  return getDb().select().from(counterparty).where(eq(counterparty.name, name)).get()
}
function ai(name: string, category: CategoryId): void {
  merchant(name)
  getDb()
    .update(counterparty)
    .set({ category, source: 'ai' })
    .where(eq(counterparty.name, name))
    .run()
}

beforeEach(() => {
  resetDb()
  seedAccount({ id: 1, iban: 'OWN IBAN' })
})
afterAll(teardownDb)

describe('category review inbox', () => {
  it('includes all unreviewed AI assignments and unknown merchants, including AI Other', () => {
    merchant('Unknown')
    ai('Model suggestion', 'shopping')
    ai('Uncertain person', 'other')
    merchant('Jumbo')
    merchant('Reviewed')
    setCounterpartyCategory('Reviewed', 'other')
    merchant('Custom shop')
    createCategoryRule(rule('Custom shop', 'other', 'equals'))
    expect(listCategoryReview(pending).rows.map((r) => r.name)).toEqual([
      'Uncertain person',
      'Unknown',
      'Model suggestion'
    ])
    expect(listCategoryReview(all).total).toBe(6)
  })

  it('aggregates transaction counts and latest context across accounts without exposing own transfers', () => {
    merchant('A merchant', 100, 'Old purchase')
    seedAccount({ id: 2, currency: 'USD' })
    seedTransaction({
      accountId: 2,
      amountCents: -500,
      currency: 'USD',
      createdAt: 200,
      counterpartyName: 'A merchant',
      description: 'Latest purchase'
    })
    seedTransaction({
      accountId: 1,
      amountCents: -500,
      createdAt: 300,
      counterpartyName: 'A merchant',
      description: 'Internal movement',
      counterpartyIban: 'OWN IBAN'
    })
    seedTransaction({
      accountId: 1,
      amountCents: -500,
      createdAt: 400,
      counterpartyName: 'Savings',
      counterpartyIban: 'OWN IBAN'
    })
    seedTransaction({ accountId: 1, amountCents: -500, createdAt: 400, counterpartyName: '' })
    setCounterpartyCategory('No transactions', 'other')
    expect(listCategoryReview(all)).toEqual({
      total: 1,
      rows: [
        expect.objectContaining({
          name: 'A merchant',
          transactionCount: 2,
          lastSeen: 200,
          description: 'Latest purchase'
        })
      ]
    })
  })

  it('searches literally and paginates consistently', () => {
    for (const name of ['Merchant B', 'Merchant A', '100%_Store', 'Merchant C']) merchant(name)
    merchant('Merchant B')
    expect(listCategoryReview({ ...pending, search: 'MERCHANT', limit: 1 }).rows[0].name).toBe(
      'Merchant B'
    )
    expect(
      listCategoryReview({ ...pending, search: 'merchant', limit: 1, offset: 1 }).rows[0].name
    ).toBe('Merchant A')
    expect(listCategoryReview({ ...pending, search: '%_' }).rows.map((r) => r.name)).toEqual([
      '100%_Store'
    ])
    expect(listCategoryReview({ ...pending, search: "' OR 1=1 --" }).total).toBe(0)
  })

  it('confirms multiple suggestions without replacing their different categories', () => {
    ai('A', 'shopping')
    ai('B', 'dining')
    expect(reviewCounterparties({ names: ['A', 'B', 'A'] })).toBe(2)
    expect(row('A')).toMatchObject({ source: 'user', category: 'shopping' })
    expect(row('B')).toMatchObject({ source: 'user', category: 'dining' })
    expect(listCategoryReview(pending).total).toBe(0)
    merchant('A', 500)
    expect(row('A')).toMatchObject({ source: 'user', category: 'shopping' })
  })

  it('bulk corrections replace current categories and detach merchants from their old rules', () => {
    merchant('Brand A')
    merchant('Brand B')
    createCategoryRule(rule('Brand'))
    expect(reviewCounterparties({ names: ['Brand A', 'Brand B'], category: 'dining' })).toBe(2)
    for (const name of ['Brand A', 'Brand B'])
      expect(row(name)).toMatchObject({ category: 'dining', source: 'user', ruleId: null })
    createCategoryRule(rule('Brand A', 'shopping', 'equals'))
    expect(counterpartyCategory('Brand A')).toBe('dining')
  })

  it('rolls back the whole bulk review if a selected merchant no longer exists', () => {
    ai('A', 'shopping')
    expect(() => reviewCounterparties({ names: ['A', 'Missing'], category: 'dining' })).toThrow(
      'no longer exists'
    )
    expect(row('A')).toMatchObject({ category: 'shopping', source: 'ai' })
  })

  it('rejects invalid IPC inputs before writing', () => {
    expect(() => listCategoryReview({ ...pending, limit: 1000 })).toThrow()
    expect(() => listCategoryReview({ ...pending, offset: -1 })).toThrow()
    expect(() => reviewCounterparties({ names: [] })).toThrow()
    expect(() =>
      reviewCounterparties({ names: ['A'], category: 'invalid' as CategoryId })
    ).toThrow()
    expect(() => createCategoryRule(rule(' '))).toThrow()
    expect(() => createCategoryRule(rule('a'))).toThrow()
    expect(() => deleteCategoryRule(-1)).toThrow()
    expect(listCategoryRules()).toEqual([])
  })
})

describe('saved rules', () => {
  it('previews changes and protected manual choices without changing their categories', () => {
    merchant('Brand A')
    ai('Brand B', 'shopping')
    merchant('Brand C')
    setCounterpartyCategory('Brand C', 'dining')
    expect(previewCategoryRule(rule('brand'))).toEqual({
      affected: 2,
      protected: 1,
      names: ['Brand A', 'Brand B']
    })
    expect(row('Brand A')).toMatchObject({ source: 'rule', category: 'other' })
    expect(row('Brand B')).toMatchObject({ source: 'ai', category: 'shopping' })
    expect(listCategoryRules()).toEqual([])
    expect(createCategoryRule(rule('brand')).affected).toBe(2)
    expect(row('Brand C')).toMatchObject({ source: 'user', category: 'dining' })
  })

  it('applies to current and newly discovered merchants with normalized literal matching', () => {
    merchant('BRAND   Shop A')
    const saved = createCategoryRule(rule('  brand shop  '))
    expect(row('BRAND   Shop A')).toMatchObject({
      category: 'business_expenses',
      source: 'custom_rule',
      ruleId: saved.id
    })
    merchant('Brand Shop B')
    expect(row('Brand Shop B')).toMatchObject({
      category: 'business_expenses',
      source: 'custom_rule',
      ruleId: saved.id
    })
    expect(listCategoryRules()[0].pattern).toBe('brand shop')
    createCategoryRule(rule('100%_', 'shopping'))
    merchant('100%_store')
    merchant('1000store')
    expect(counterpartyCategory('100%_store')).toBe('shopping')
    expect(counterpartyCategory('1000store')).toBe('other')
  })

  it('exact rules do not match a longer merchant name', () => {
    createCategoryRule(rule('A', 'shopping', 'equals'))
    merchant(' a ')
    merchant('Another Merchant')
    expect(counterpartyCategory(' a ')).toBe('shopping')
    expect(counterpartyCategory('Another Merchant')).toBe('other')
  })

  it('uses the newest matching rule for both current and future merchants', () => {
    merchant('Brand Shop')
    const first = createCategoryRule(rule('Brand Shop', 'shopping', 'equals'))
    const second = createCategoryRule(rule('brand', 'dining'))
    expect(row('Brand Shop')).toMatchObject({ category: 'dining', ruleId: second.id })
    merchant('BRAND SHOP')
    expect(row('BRAND SHOP')).toMatchObject({ category: 'dining', ruleId: second.id })
    expect(listCategoryRules().map((r) => r.id)).toEqual([second.id, first.id])
  })

  it('rejects duplicate normalized rules without changing existing assignments', () => {
    merchant('Brand Shop')
    createCategoryRule(rule('brand shop', 'shopping'))
    expect(() => createCategoryRule(rule('  BRAND   SHOP ', 'dining'))).toThrow('already exists')
    expect(counterpartyCategory('Brand Shop')).toBe('shopping')
    expect(listCategoryRules()).toHaveLength(1)
  })

  it('falls back to remaining rules when a rule is removed and keeps manual corrections', () => {
    merchant('Brand A')
    merchant('Brand B')
    const older = createCategoryRule(rule('brand', 'shopping'))
    const newer = createCategoryRule(rule('Brand A', 'dining', 'equals'))
    setCounterpartyCategory('Brand B', 'education')
    deleteCategoryRule(newer.id)
    expect(row('Brand A')).toMatchObject({
      category: 'shopping',
      source: 'custom_rule',
      ruleId: older.id
    })
    expect(row('Brand B')).toMatchObject({ category: 'education', source: 'user', ruleId: null })
    deleteCategoryRule(older.id)
    expect(row('Brand A')).toMatchObject({ category: 'other', source: 'rule', ruleId: null })
    expect(row('Brand B')?.category).toBe('education')
    expect(listCategoryReview(pending).rows.map((r) => r.name)).toEqual(['Brand A'])
  })

  it('restores built-in categories on removal without resetting unrelated AI assignments', () => {
    merchant('Jumbo')
    ai('Unrelated merchant', 'shopping')
    const saved = createCategoryRule(rule('Jumbo', 'business_expenses', 'equals'))
    expect(counterpartyCategory('Jumbo')).toBe('business_expenses')
    deleteCategoryRule(saved.id)
    expect(row('Jumbo')).toMatchObject({ category: 'groceries', source: 'rule', ruleId: null })
    expect(row('Unrelated merchant')).toMatchObject({ category: 'shopping', source: 'ai' })
  })

  it('caps saved rules', () => {
    getDb()
      .insert(categoryRule)
      .values(
        Array.from({ length: 100 }, (_, i) => ({
          pattern: `pattern ${i}`,
          matchType: 'equals' as const,
          category: 'shopping',
          createdAt: 1
        }))
      )
      .run()
    expect(() => createCategoryRule(rule('extra'))).toThrow('up to 100')
  })
})

describe('category review migration', () => {
  it('preserves existing AI and user assignments when upgrading a pre-inbox database', () => {
    const directory = mkdtempSync(join(tmpdir(), 'openbunq-category-upgrade-'))
    const sqlite = new Database(join(directory, 'upgrade.db'))
    try {
      sqlite.pragma('foreign_keys = ON')
      const migrations = readdirSync('drizzle')
        .filter((file) => file.endsWith('.sql'))
        .sort()
      const upgrade = migrations.find((file) => file.startsWith('0005_'))!
      for (const migration of migrations.filter((file) => file < upgrade))
        sqlite.exec(readFileSync(join('drizzle', migration), 'utf8'))
      sqlite.exec(
        "INSERT INTO counterparty (name, category, source, updated_at) VALUES ('Manual', 'shopping', 'user', 123), ('AI', 'dining', 'ai', 456)"
      )
      sqlite.exec(readFileSync(join('drizzle', upgrade), 'utf8'))
      expect(sqlite.prepare('SELECT * FROM counterparty ORDER BY name').all()).toEqual([
        { name: 'AI', category: 'dining', source: 'ai', updated_at: 456, rule_id: null },
        { name: 'Manual', category: 'shopping', source: 'user', updated_at: 123, rule_id: null }
      ])
      expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    } finally {
      sqlite.close()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
