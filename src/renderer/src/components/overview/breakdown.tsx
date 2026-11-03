import { useState } from 'react'
import { CalendarClock } from 'lucide-react'
import type { CategoryTotal, CounterpartyTotal, MonthSummary, RecurringItem } from '@shared/ipc'
import { categoryLabel } from '@shared/categories'
import { CashflowChart } from '@/components/charts/cashflow-chart'
import { RankedRows } from '@/components/overview/ranked-rows'
import { Section } from '@/components/section'
import { Segmented } from '@/components/segmented'
import { categoryColor } from '@/lib/category-colors'
import { formatDate, formatMoney } from '@/lib/format'

const TOP = 8
const CADENCE: Record<RecurringItem['cadence'], string> = {
  weekly: 'weekly',
  monthly: 'monthly',
  quarterly: 'quarterly',
  yearly: 'yearly'
}

function Legend(): React.JSX.Element {
  return (
    <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-1.5 rounded-full" style={{ background: 'var(--viz-income)' }} />
        Income
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-1.5 rounded-full" style={{ background: 'var(--viz-spending)' }} />
        Spending
      </span>
    </div>
  )
}

/** Spending tab: six months of cash flow beside where this month's money went. */
export function SpendingView({
  months,
  categories,
  merchants,
  monthTitle,
  currency,
  activeCategory,
  activeSearch,
  onCategory,
  onCounterparty
}: {
  months: MonthSummary[]
  categories: CategoryTotal[]
  merchants: CounterpartyTotal[]
  monthTitle: string
  currency: string
  activeCategory?: string
  activeSearch: string
  onCategory: (id: string | undefined) => void
  onCounterparty: (name: string) => void
}): React.JSX.Element {
  const [view, setView] = useState<'categories' | 'merchants'>('categories')

  const categoryRows = categories.slice(0, TOP).map((c) => ({
    id: c.category,
    label: categoryLabel(c.category),
    cents: c.spentCents,
    color: categoryColor(c.category)
  }))
  const merchantRows = merchants.map((m) => ({
    id: m.name,
    label: m.name,
    cents: m.spentCents,
    meta: `×${m.count}`
  }))

  return (
    <div className="grid gap-x-10 gap-y-8 pt-6 animate-fade-in xl:grid-cols-2">
      <Section title="Cash flow" subtitle="Last 6 months" actions={<Legend />}>
        <CashflowChart months={months} currency={currency} />
      </Section>
      <Section
        title="Where it went"
        subtitle={monthTitle}
        actions={
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: 'categories', label: 'Categories' },
              { value: 'merchants', label: 'Merchants' }
            ]}
            aria-label="Breakdown by"
          />
        }
      >
        {view === 'categories' ? (
          <RankedRows
            rows={categoryRows}
            currency={currency}
            active={activeCategory}
            onPick={(id) => onCategory(activeCategory === id ? undefined : id)}
            empty="No spending recorded yet this month."
            showShare
          />
        ) : (
          <RankedRows
            rows={merchantRows}
            currency={currency}
            active={activeSearch || undefined}
            onPick={onCounterparty}
            empty="No spending recorded yet this month."
          />
        )}
      </Section>
    </div>
  )
}

/** Recurring tab: regular payments detected from the last six months, due-soon first. */
export function RecurringView({
  recurring,
  currency,
  activeSearch,
  onCounterparty
}: {
  recurring: RecurringItem[]
  currency: string
  activeSearch: string
  onCounterparty: (name: string) => void
}): React.JSX.Element {
  const [now] = useState(() => Date.now())
  const soon = now + 7 * 86_400_000
  const monthlyRecurring = recurring.reduce((a, r) => a + r.monthlyCents, 0)

  const recurringRows = recurring.map((r) => ({
    id: r.counterparty,
    label: r.counterparty,
    cents: r.averageCents,
    meta: CADENCE[r.cadence],
    color: categoryColor(r.category),
    note:
      r.nextExpectedAt <= soon ? (
        <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-warning">
          <CalendarClock className="size-3" />
          {r.nextExpectedAt < now ? 'due' : formatDate(r.nextExpectedAt)}
        </span>
      ) : undefined
  }))

  return (
    <div className="pt-6 animate-fade-in">
      <Section
        title="Recurring"
        subtitle={
          recurring.length > 0 ? (
            <>
              <span className="num text-foreground">{formatMoney(monthlyRecurring, currency)}</span>{' '}
              / month
            </>
          ) : (
            'Detected from the last 6 months'
          )
        }
      >
        <RankedRows
          rows={recurringRows}
          currency={currency}
          active={activeSearch || undefined}
          onPick={onCounterparty}
          empty="Needs at least three regular payments to the same counterparty."
        />
      </Section>
    </div>
  )
}
