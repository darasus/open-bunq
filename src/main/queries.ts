import { and, desc, eq, gte, inArray, like, lt, or, sql, type SQL } from 'drizzle-orm'
import type { AccountLabel, AccountRow, TransactionQuery, TransactionRow } from '../shared/ipc'
import { getDb } from './db'
import { account, counterparty, transaction } from './db/schema'

export function listAccounts(): AccountRow[] {
  return getDb()
    .select({
      id: account.id,
      type: account.type,
      ownerKind: account.ownerKind,
      label: account.label,
      labelOverridden: account.labelOverridden,
      name: account.name,
      iban: account.iban,
      currency: account.currency,
      balanceCents: account.balanceCents,
      status: account.status,
      backfillDone: account.backfillDone,
      lastSyncedAt: account.lastSyncedAt
    })
    .from(account)
    .orderBy(account.type, account.name)
    .all()
}

export function setAccountLabel(accountId: number, label: AccountLabel): void {
  getDb()
    .update(account)
    .set({ label, labelOverridden: true, updatedAt: Date.now() })
    .where(eq(account.id, accountId))
    .run()
}

export function listTransactions(query: TransactionQuery): {
  rows: TransactionRow[]
  total: number
} {
  const db = getDb()
  const filters: SQL[] = []
  if (query.accountId) filters.push(eq(transaction.accountId, query.accountId))
  if (query.label) {
    filters.push(
      inArray(
        transaction.accountId,
        db.select({ id: account.id }).from(account).where(eq(account.label, query.label))
      )
    )
  }
  if (query.search) {
    const pattern = `%${query.search.replace(/[%_]/g, '')}%`
    filters.push(
      or(like(transaction.counterpartyName, pattern), like(transaction.description, pattern))!
    )
  }
  if (query.category) {
    filters.push(
      query.category === 'transfers'
        ? sql`${transaction.counterpartyIban} IN (SELECT iban FROM account WHERE iban IS NOT NULL)`
        : query.category === 'other'
          ? sql`COALESCE(${counterparty.category}, 'other') = 'other' AND (${transaction.counterpartyIban} IS NULL OR ${transaction.counterpartyIban} NOT IN (SELECT iban FROM account WHERE iban IS NOT NULL))`
          : sql`${counterparty.category} = ${query.category}`
    )
  }
  if (query.from) filters.push(gte(transaction.createdAt, query.from))
  if (query.to) filters.push(lt(transaction.createdAt, query.to))
  const where = filters.length > 0 ? and(...filters) : undefined
  const ownIbans = db
    .select({ iban: account.iban })
    .from(account)
    .where(sql`${account.iban} IS NOT NULL`)
  const limit = Math.min(Math.max(query.limit, 1), 500)

  const rows = db
    .select({
      id: transaction.id,
      accountId: transaction.accountId,
      amountCents: transaction.amountCents,
      currency: transaction.currency,
      balanceAfterCents: transaction.balanceAfterCents,
      description: transaction.description,
      type: transaction.type,
      subType: transaction.subType,
      counterpartyName: transaction.counterpartyName,
      counterpartyIban: transaction.counterpartyIban,
      internal: sql<boolean>`${transaction.counterpartyIban} IN ${ownIbans}`.mapWith(Boolean),
      category: sql<string>`CASE WHEN ${transaction.counterpartyIban} IN ${ownIbans} THEN 'transfers' ELSE COALESCE(${counterparty.category}, 'other') END`,
      createdAt: transaction.createdAt
    })
    .from(transaction)
    .leftJoin(counterparty, eq(counterparty.name, transaction.counterpartyName))
    .where(where)
    .orderBy(desc(transaction.createdAt), desc(transaction.id))
    .limit(limit)
    .offset(Math.max(query.offset, 0))
    .all()

  const total =
    db
      .select({ count: sql<number>`count(*)` })
      .from(transaction)
      .leftJoin(counterparty, eq(counterparty.name, transaction.counterpartyName))
      .where(where)
      .get()?.count ?? 0
  return { rows, total }
}
