/** Fixed spending taxonomy shared by main and renderer. Ids are stored in SQLite. */
export const CATEGORIES = [
  { id: 'groceries', label: 'Groceries' },
  { id: 'dining', label: 'Restaurants & bars' },
  { id: 'transport', label: 'Transport' },
  { id: 'housing', label: 'Housing' },
  { id: 'utilities', label: 'Utilities & telecom' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'health', label: 'Health' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'subscriptions', label: 'Subscriptions & digital' },
  { id: 'travel', label: 'Travel' },
  { id: 'entertainment', label: 'Entertainment' },
  { id: 'education', label: 'Education' },
  { id: 'family', label: 'Kids & family' },
  { id: 'taxes', label: 'Taxes & government' },
  { id: 'fees', label: 'Fees & interest' },
  { id: 'income', label: 'Salary & income' },
  { id: 'business_income', label: 'Business revenue' },
  { id: 'business_expenses', label: 'Business expenses' },
  { id: 'investments', label: 'Savings & investments' },
  { id: 'cash', label: 'Cash' },
  { id: 'transfers', label: 'Own transfers' },
  { id: 'other', label: 'Other' }
] as const

export type CategoryId = (typeof CATEGORIES)[number]['id']
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [CategoryId, ...CategoryId[]]

export function categoryLabel(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id
}

export function isCategoryId(value: unknown): value is CategoryId {
  return typeof value === 'string' && (CATEGORY_IDS as string[]).includes(value)
}
