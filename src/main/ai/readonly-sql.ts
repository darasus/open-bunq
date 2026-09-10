import Database from 'better-sqlite3'
import { getDbPath } from '../db'

/**
 * A separate read-only connection for the model's SQL escape hatch.
 * SQLite's `readonly` flag plus `query_only` make writes impossible at the
 * engine level; the statement check on top keeps the surface obvious.
 */
let readonly: Database.Database | null = null

const MAX_ROWS = 200
const FORBIDDEN =
  /\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|begin|commit|rollback|savepoint|release)\b/i

function connection(): Database.Database {
  if (!readonly) {
    readonly = new Database(getDbPath(), { readonly: true, fileMustExist: true })
    readonly.pragma('query_only = ON')
  }
  return readonly
}

export function closeReadonlyDb(): void {
  readonly?.close()
  readonly = null
}

export const SQL_SCHEMA_DESCRIPTION = `
Tables (SQLite, read-only):
- account(id, user_id, owner_kind, label 'personal'|'business', label_overridden, type, name, iban, currency, balance_cents, status 'ACTIVE'|'CANCELLED'|'FROZEN', newest_payment_id, oldest_payment_id, backfill_done, last_synced_at, created_at, updated_at)
- "transaction"(id, account_id, amount_cents, currency, balance_after_cents, description, type, sub_type, merchant_reference, counterparty_name, counterparty_iban, own_iban, created_at, updated_at)
Notes: amounts are integer cents, negative = money out. Timestamps are ms since epoch (UTC); use datetime(created_at/1000,'unixepoch','localtime'). Internal transfers are rows whose counterparty_iban is in (SELECT iban FROM account). Quote the transaction table name.`

export function runReadonlySql(query: string): {
  columns: string[]
  rows: unknown[][]
  truncated: boolean
} {
  const trimmed = query.trim().replace(/;\s*$/, '')
  if (!/^\s*(select|with)\b/i.test(trimmed)) throw new Error('Only SELECT statements are allowed')
  if (FORBIDDEN.test(trimmed)) throw new Error('Statement contains a forbidden keyword')
  if (trimmed.includes(';')) throw new Error('Only a single statement is allowed')

  const statement = connection().prepare(`SELECT * FROM (${trimmed}) LIMIT ${MAX_ROWS + 1}`)
  statement.raw(true)
  const rows = statement.all() as unknown[][]
  const columns = statement.columns().map((c) => c.name)
  const truncated = rows.length > MAX_ROWS
  return { columns, rows: truncated ? rows.slice(0, MAX_ROWS) : rows, truncated }
}
