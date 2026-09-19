import type { CategoryRuleInput } from '../shared/ipc'

export function normalizeMerchant(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Literal matching, not regular expressions or SQL wildcards. */
export function matchesCategoryRule(
  name: string,
  rule: Pick<CategoryRuleInput, 'pattern' | 'matchType'>
): boolean {
  const normalized = normalizeMerchant(name)
  const pattern = normalizeMerchant(rule.pattern)
  return rule.matchType === 'equals' ? normalized === pattern : normalized.includes(pattern)
}
