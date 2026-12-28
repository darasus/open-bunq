import { ChevronRight } from 'lucide-react'
import type { MonthSummary, RecurringItem, TransactionFlow } from '@shared/ipc'
import { Delta } from '@/components/delta'
import { monthLabel } from '@/hooks/use-analysis'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

function Stat({
  label,
  value,
  foot,
  tone,
  onClick
}: {
  label: string
  value: string
  foot: React.ReactNode
  tone?: 'negative'
  onClick?: () => void
}): React.JSX.Element {
  const Element = onClick ? 'button' : 'div'
  return (
    <Element
      onClick={onClick}
      className={cn(
        'group min-w-0 px-4 py-4 text-left',
        onClick && 'transition-colors hover:bg-accent/70 focus-visible:bg-accent'
      )}
    >
      <div className="eyebrow flex items-center justify-between">
        {label}
        {onClick && (
          <ChevronRight className="size-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-blue" />
        )}
      </div>
      <div
        className={cn(
          'num mt-2 text-xl leading-none font-semibold',
          tone === 'negative' && 'text-negative'
        )}
      >
        {value}
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">{foot}</div>
    </Element>
  )
}

/** This month at a glance, four figures in a row divided by hairlines. */
export function StatsStrip({
  months,
  recurring,
  onPick,
  onRecurring,
  currency
}: {
  onRecurring: () => void
  onPick: (flow: TransactionFlow) => void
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
    <div className="grid grid-cols-2 @min-[680px]:grid-cols-4 [&>*:nth-child(odd)]:border-r [&>*:nth-child(-n+2)]:border-b @min-[680px]:[&>*:nth-child(-n+2)]:border-b-0 @min-[680px]:[&>*:nth-child(2)]:border-r overflow-hidden rounded-xl border bg-card animate-fade-up [animation-delay:60ms]">
      <Stat
        label="Income"
        onClick={() => onPick('income')}
        value={formatMoney(current.incomeCents, currency)}
        foot={compare('incomeCents', true)}
      />
      <Stat
        label="Spending"
        onClick={() => onPick('spending')}
        value={formatMoney(current.spendingCents, currency)}
        foot={compare('spendingCents', false)}
      />
      <Stat
        label="Net"
        onClick={() => onPick('external')}
        value={formatMoney(current.netCents, currency)}
        tone={current.netCents < 0 ? 'negative' : undefined}
        foot={compare('netCents', true)}
      />
      <Stat
        label="Recurring"
        onClick={onRecurring}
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
