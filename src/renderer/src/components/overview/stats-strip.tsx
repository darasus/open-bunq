import type { MonthSummary, RecurringItem } from '@shared/ipc'
import { Delta } from '@/components/delta'
import { monthLabel } from '@/hooks/use-analysis'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

function Stat({
  label,
  value,
  foot,
  tone
}: {
  label: string
  value: string
  foot: React.ReactNode
  tone?: 'negative'
}): React.JSX.Element {
  return (
    <div className="min-w-0 px-5 py-3.5 first:pl-0 last:pr-0">
      <div className="eyebrow">{label}</div>
      <div
        className={cn(
          'num mt-1 text-lg leading-none font-semibold',
          tone === 'negative' && 'text-negative'
        )}
      >
        {value}
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">{foot}</div>
    </div>
  )
}

/** This month at a glance, four figures in a row divided by hairlines. */
export function StatsStrip({
  months,
  recurring,
  currency
}: {
  months: MonthSummary[]
  recurring: RecurringItem[]
  currency: string
}): React.JSX.Element | null {
  const current = months.at(-1)
  const previous = months.at(-2)
  if (!current) return null
  const monthly = recurring.reduce((a, r) => a + r.monthlyCents, 0)
  const prevLabel = previous ? monthLabel(previous.month) : null

  const compare = (
    key: 'incomeCents' | 'spendingCents' | 'netCents',
    goodWhenUp: boolean
  ): React.ReactNode =>
    previous ? (
      <>
        <Delta
          current={current[key]}
          previous={previous[key]}
          goodWhenUp={goodWhenUp}
          currency={currency}
          absolute={key === 'netCents'}
        />
        <span className="truncate">vs {prevLabel}</span>
      </>
    ) : (
      <span>{monthLabel(current.month, 'long')}</span>
    )

  return (
    <div className="grid grid-cols-4 divide-x divide-border/60 border-y border-border/60 animate-fade-up [animation-delay:60ms]">
      <Stat
        label="Income"
        value={formatMoney(current.incomeCents, currency)}
        foot={compare('incomeCents', true)}
      />
      <Stat
        label="Spending"
        value={formatMoney(current.spendingCents, currency)}
        foot={compare('spendingCents', false)}
      />
      <Stat
        label="Net"
        value={formatMoney(current.netCents, currency)}
        tone={current.netCents < 0 ? 'negative' : undefined}
        foot={compare('netCents', true)}
      />
      <Stat
        label="Recurring"
        value={recurring.length === 0 ? '—' : formatMoney(monthly, currency)}
        foot={
          recurring.length === 0 ? (
            <span>No regular payments detected yet</span>
          ) : (
            <span>
              {recurring.length} {recurring.length === 1 ? 'payment' : 'payments'} / month
            </span>
          )
        }
      />
    </div>
  )
}
