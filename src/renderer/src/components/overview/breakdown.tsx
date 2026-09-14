import { useState } from 'react'
import { AlertTriangle, CalendarClock, Info } from 'lucide-react'
import type {
  CategoryTotal,
  CounterpartyTotal,
  Insight,
  MonthSummary,
  RecurringItem
} from '@shared/ipc'
import { categoryLabel } from '@shared/categories'
import { CashflowChart } from '@/components/charts/cashflow-chart'
import { RankedRows } from '@/components/overview/ranked-rows'
import { Section } from '@/components/section'
import { Segmented } from '@/components/segmented'
import { categoryColor } from '@/lib/category-colors'
import { formatDate, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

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

/** The analysis half of the overview: four sections in a two-column grid, no boxes. */
export function Breakdown({
  months,
  categories,
  merchants,
  recurring,
  insights,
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
  recurring: RecurringItem[]
  insights: Insight[]
  monthTitle: string
  currency: string
  activeCategory?: string
  activeSearch: string
  onCategory: (id: string | undefined) => void
  onCounterparty: (name: string) => void
}): React.JSX.Element {
  const [view, setView] = useState<'categories' | 'merchants'>('categories')
  const [now] = useState(() => Date.now())
  const soon = now + 7 * 86_400_000
  const monthlyRecurring = recurring.reduce((a, r) => a + r.monthlyCents, 0)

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
  const recurringRows = recurring.slice(0, TOP).map((r) => ({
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
    <div className="space-y-8">
      <div className="grid gap-x-10 gap-y-8 xl:grid-cols-2">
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

      <div className="grid gap-x-10 gap-y-8 xl:grid-cols-2">
        <Section
          title="Recurring"
          subtitle={
            recurring.length > 0 ? (
              <>
                <span className="num text-foreground">
                  {formatMoney(monthlyRecurring, currency)}
                </span>{' '}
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
        <Section title="Insights" subtitle="This month so far">
          {insights.length === 0 ? (
            <p className="py-2 text-xs text-muted-foreground">
              Nothing notable yet. Check back after a few days of activity.
            </p>
          ) : (
            <ul className="-mx-2">
              {insights.map((i, idx) => (
                <li
                  key={i.id}
                  className="flex gap-2.5 rounded-md px-2 py-1.5 animate-fade-up"
                  style={{ animationDelay: `${idx * 20}ms` }}
                >
                  {i.severity === 'warn' ? (
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
                  ) : (
                    <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className={cn('text-xs', i.severity === 'warn' && 'font-medium')}>
                      {i.title}
                    </div>
                    <div className="text-xs text-muted-foreground">{i.detail}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[11px] text-muted-foreground/60">
            Computed on this computer. Nothing is sent anywhere.
          </p>
        </Section>
      </div>
    </div>
  )
}
