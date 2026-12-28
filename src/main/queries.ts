import { and, desc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm'
import type {
  AccountLabel,
  AccountRow,
  AnalysisScope,
  TransactionQuery,
  TransactionPage
} from '../shared/ipc'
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

export function transactionCurrencies(scope: AnalysisScope): string[] {
  return getDb()
    .selectDistinct({ currency: transaction.currency })
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .where(
      and(
        scope.accountId ? eq(account.id, scope.accountId) : undefined,
        scope.label ? eq(account.label, scope.label) : undefined
      )
    )
    .all()
    .map((row) => row.currency)
}

export function listTransactions(query: TransactionQuery): TransactionPage {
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
  const internal = sql`COALESCE(${transaction.counterpartyIban} IN (SELECT iban FROM account WHERE iban IS NOT NULL), 0)`
  const category = sql<string>`CASE WHEN ${internal} THEN 'transfers' ELSE COALESCE(${counterparty.category}, 'other') END`
  if (query.currency) filters.push(eq(transaction.currency, query.currency))
  if (query.counterparty !== undefined)
    filters.push(eq(transaction.counterpartyName, query.counterparty))
  if (query.search) {
    // Literal substring search, including merchant names containing % and _.
    filters.push(sql`(instr(lower(${transaction.counterpartyName}), lower(${query.search})) > 0
      OR instr(lower(${transaction.description}), lower(${query.search})) > 0)`)
  }
  if (query.category) filters.push(eq(category, query.category))
  if (query.flow === 'transfers') filters.push(internal)
  else if (query.flow) {
    filters.push(sql`NOT ${internal}`)
    if (query.flow === 'income') filters.push(sql`${transaction.amountCents} > 0`)
    if (query.flow === 'spending') filters.push(sql`${transaction.amountCents} < 0`)
  }
  if (query.from !== undefined) filters.push(gte(transaction.createdAt, query.from))
  if (query.to !== undefined) filters.push(lt(transaction.createdAt, query.to))
  const where = and(...filters)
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
      internal: internal.mapWith(Boolean),
      category,
      createdAt: transaction.createdAt
    })
    .from(transaction)
    .leftJoin(counterparty, eq(counterparty.name, transaction.counterpartyName))
    .where(where)
    .orderBy(desc(transaction.createdAt), desc(transaction.id))
    .limit(limit)
    .offset(Math.max(query.offset, 0))
    .all()

  const summary = db
    .select({
      count: sql<number>`count(*)`,
      ...(query.currency
        ? {
            incomeCents: sql<number>`COALESCE(SUM(CASE WHEN NOT ${internal} AND ${transaction.amountCents} > 0 THEN ${transaction.amountCents} END), 0)`,
            spendingCents: sql<number>`COALESCE(SUM(CASE WHEN NOT ${internal} AND ${transaction.amountCents} < 0 THEN -${transaction.amountCents} END), 0)`
          }
        : {})
    })
    .from(transaction)
    .leftJoin(counterparty, eq(counterparty.name, transaction.counterpartyName))
    .where(where)
    .get()
  return {
    rows,
    total: summary?.count ?? 0,
    totals: query.currency
      ? { incomeCents: summary?.incomeCents ?? 0, spendingCents: summary?.spendingCents ?? 0 }
      : undefined
  }
}
