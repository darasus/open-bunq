import { desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { CATEGORY_IDS, type CategoryId } from '../shared/categories'
import type {
  CategoryReviewInput,
  CategoryReviewQuery,
  CategoryReviewRow,
  CategoryRuleInput,
  CategoryRulePreview,
  CategoryRuleRow
} from '../shared/ipc'
import { categoryByRule, ensureCounterparties, setCounterpartyCategory } from './categories'
import { matchesCategoryRule, normalizeMerchant } from './category-rules'
import { getDb } from './db'
import { categoryRule, counterparty } from './db/schema'

const querySchema = z.object({
  search: z.string().max(200).optional(),
  filter: z.enum(['pending', 'all']),
  limit: z.number().int().min(1).max(100),
  offset: z.number().int().min(0)
})
const ruleSchema = z
  .object({
    pattern: z.string().trim().min(1).max(200).transform(normalizeMerchant),
    matchType: z.enum(['equals', 'contains']),
    category: z.enum(CATEGORY_IDS)
  })
  .refine((input) => input.matchType !== 'contains' || input.pattern.length >= 2, {
    message: 'Contains rules need at least two characters'
  })
const reviewSchema = z.object({
  names: z.array(z.string().min(1).max(1000)).min(1).max(100),
  category: z.enum(CATEGORY_IDS).optional()
})

/** All history across accounts, excluding transfers to our own IBANs. No currencies are added together. */
export function listCategoryReview(input: CategoryReviewQuery): {
  rows: CategoryReviewRow[]
  total: number
} {
  const query = querySchema.parse(input)
  ensureCounterparties()
  const db = getDb()
  const eligible = sql`
    SELECT c.name, c.category, c.source, c.rule_id AS ruleId,
      COUNT(*) AS transactionCount, MAX(t.created_at) AS lastSeen,
      (SELECT recent.description FROM "transaction" recent
        WHERE recent.counterparty_name = c.name
          AND (recent.counterparty_iban IS NULL OR recent.counterparty_iban NOT IN
            (SELECT iban FROM account WHERE iban IS NOT NULL))
        ORDER BY recent.created_at DESC, recent.id DESC LIMIT 1) AS description
    FROM counterparty c JOIN "transaction" t ON t.counterparty_name = c.name
    WHERE (t.counterparty_iban IS NULL OR t.counterparty_iban NOT IN
      (SELECT iban FROM account WHERE iban IS NOT NULL))
      AND ${query.filter === 'pending' ? sql`(c.source = 'ai' OR (c.category = 'other' AND c.source = 'rule'))` : sql`1 = 1`}
      AND ${query.search?.trim() ? sql`instr(lower(c.name), lower(${query.search.trim()})) > 0` : sql`1 = 1`}
    GROUP BY c.name
  `
  return {
    rows: db.all<CategoryReviewRow>(sql`SELECT * FROM (${eligible})
      ORDER BY CASE WHEN category = 'other' THEN 0 ELSE 1 END, transactionCount DESC, name ASC
      LIMIT ${query.limit} OFFSET ${query.offset}`),
    total: db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM (${eligible})`)?.n ?? 0
  }
}

/** With no category, confirm each merchant's current category. Confirmation is a durable user override. */
export function reviewCounterparties(input: CategoryReviewInput): number {
  const { names: requested, category } = reviewSchema.parse(input)
  const names = [...new Set(requested)]
  const db = getDb()
  return db.transaction(() => {
    for (const name of names) {
      const row = db.select().from(counterparty).where(eq(counterparty.name, name)).get()
      if (!row) throw new Error('A selected merchant no longer exists. Refresh and try again.')
      setCounterpartyCategory(name, category ?? (row.category as CategoryId))
    }
    return names.length
  })
}

export function listCategoryRules(): CategoryRuleRow[] {
  return getDb()
    .select()
    .from(categoryRule)
    .orderBy(desc(categoryRule.id))
    .all() as CategoryRuleRow[]
}

export function previewCategoryRule(input: CategoryRuleInput): CategoryRulePreview {
  const rule = ruleSchema.parse(input)
  ensureCounterparties()
  const matches = getDb()
    .select()
    .from(counterparty)
    .orderBy(counterparty.name)
    .all()
    .filter((row) => matchesCategoryRule(row.name, rule))
  const affected = matches.filter((row) => row.source !== 'user')
  return {
    affected: affected.length,
    protected: matches.length - affected.length,
    names: affected.slice(0, 8).map((row) => row.name)
  }
}

export function createCategoryRule(input: CategoryRuleInput): { id: number; affected: number } {
  const rule = ruleSchema.parse(input)
  ensureCounterparties()
  const db = getDb()
  return db.transaction((tx) => {
    const rules = listCategoryRules()
    if (rules.length >= 100)
      throw new Error('You can save up to 100 rules. Remove one before adding another.')
    if (rules.some((r) => r.pattern === rule.pattern && r.matchType === rule.matchType))
      throw new Error('This rule already exists. Remove it before adding a replacement.')
    const saved = tx
      .insert(categoryRule)
      .values({ ...rule, createdAt: Date.now() })
      .returning()
      .get()
    let affected = 0
    for (const row of tx.select().from(counterparty).all()) {
      if (row.source === 'user' || !matchesCategoryRule(row.name, rule)) continue
      affected += tx
        .update(counterparty)
        .set({
          category: rule.category,
          source: 'custom_rule',
          ruleId: saved.id,
          updatedAt: Date.now()
        })
        .where(eq(counterparty.name, row.name))
        .run().changes
    }
    return { id: saved.id, affected }
  })
}

/** Recompute only merchants owned by the removed rule. Explicit user choices remain untouched. */
export function deleteCategoryRule(input: number): void {
  const id = z.number().int().positive().parse(input)
  const db = getDb()
  db.transaction((tx) => {
    const remaining = listCategoryRules().filter((rule) => rule.id !== id)
    for (const row of tx.select().from(counterparty).where(eq(counterparty.ruleId, id)).all()) {
      if (row.source === 'user') continue
      const rule = remaining.find((candidate) => matchesCategoryRule(row.name, candidate))
      tx.update(counterparty)
        .set({
          category: rule?.category ?? categoryByRule(row.name),
          source: rule ? 'custom_rule' : 'rule',
          ruleId: rule?.id ?? null,
          updatedAt: Date.now()
        })
        .where(eq(counterparty.name, row.name))
        .run()
    }
    tx.delete(categoryRule).where(eq(categoryRule.id, id)).run()
  })
}
