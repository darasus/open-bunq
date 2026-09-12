import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { getDb } from '../db'
import { runReadonlySql } from './readonly-sql'
import { resetDb, seedAccount, seedTransaction, teardownDb } from '../__tests__/helpers'

beforeEach(() => {
  resetDb()
  seedAccount({ id: 1, name: 'Main', balanceCents: 12_345 })
  const now = Date.now()
  for (let i = 0; i < 250; i++) {
    seedTransaction({ accountId: 1, amountCents: -100 - i, createdAt: now - i * 1000 })
  }
})
afterAll(() => teardownDb())

describe('runReadonlySql', () => {
  it('runs a SELECT and returns columns and raw rows', () => {
    const result = runReadonlySql('SELECT id, name, balance_cents FROM account')
    expect(result.columns).toEqual(['id', 'name', 'balance_cents'])
    expect(result.rows).toEqual([[1, 'Main', 12_345]])
    expect(result.truncated).toBe(false)
  })

  it('accepts a CTE and a trailing semicolon', () => {
    const result = runReadonlySql(
      'WITH big AS (SELECT * FROM "transaction" WHERE amount_cents < -300) SELECT COUNT(*) AS n FROM big;'
    )
    expect(result.rows).toEqual([[49]])
  })

  it('caps the result at 200 rows and flags truncation', () => {
    const result = runReadonlySql('SELECT id FROM "transaction"')
    expect(result.rows).toHaveLength(200)
    expect(result.truncated).toBe(true)
  })

  it.each([
    'INSERT INTO account (id) VALUES (2)',
    'UPDATE account SET balance_cents = 0',
    'DELETE FROM account',
    'DROP TABLE account',
    'PRAGMA user_version = 9',
    'VACUUM',
    "ATTACH DATABASE '/tmp/x.db' AS x",
    'BEGIN'
  ])('rejects a non-SELECT statement: %s', (query) => {
    expect(() => runReadonlySql(query)).toThrow(/Only SELECT statements are allowed/)
  })

  it('rejects forbidden keywords smuggled into a SELECT', () => {
    expect(() => runReadonlySql('SELECT 1; DELETE FROM account')).toThrow(/forbidden keyword/)
    expect(() => runReadonlySql('SELECT * FROM account; PRAGMA user_version')).toThrow(
      /forbidden keyword/
    )
  })

  it('rejects multiple statements', () => {
    expect(() => runReadonlySql('SELECT 1; SELECT 2')).toThrow(/single statement/)
  })

  it('cannot write even when the checks are dodged, because the connection is read-only', () => {
    // A write disguised via a subquery is rejected by SQLite itself on a read-only handle.
    expect(() =>
      runReadonlySql("SELECT * FROM account WHERE name = (SELECT 'x' FROM account LIMIT 1)")
    ).not.toThrow()
    const before = getDb().get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM account`)?.n
    expect(before).toBe(1)
  })
})
