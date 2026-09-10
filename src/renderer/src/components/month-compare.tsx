import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import type { MonthSummary } from '@shared/ipc'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { formatMoney } from '@/lib/format'
import { monthLabel } from '@/hooks/use-analysis'
import { cn } from '@/lib/utils'

function Delta({
  current,
  previous,
  goodWhenUp,
  currency,
  absolute = false
}: {
  current: number
  previous: number
  goodWhenUp: boolean
  currency: string
  /** Show the difference in money instead of a percentage (for values that can change sign). */
  absolute?: boolean
}): React.JSX.Element {
  const diff = current - previous
  if (previous === 0 && current === 0) return <span className="text-muted-foreground">—</span>
  const pct = absolute || previous === 0 ? null : Math.round((diff / Math.abs(previous)) * 100)
  const up = diff > 0
  const flat = diff === 0
  const good = flat ? null : up === goodWhenUp
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight
  return (
    <span
      className={cn(
        'num inline-flex items-center gap-0.5 text-xs',
        good === null && 'text-muted-foreground',
        good === true && 'text-positive',
        good === false && 'text-negative'
      )}
    >
      <Icon className="size-3" />
      {pct !== null
        ? `${pct > 0 ? '+' : ''}${pct}%`
        : absolute
          ? `${diff > 0 ? '+' : ''}${formatMoney(diff, currency)}`
          : 'new'}
    </span>
  )
}

/** This month against last month. Internal transfers are already excluded server-side. */
export function MonthCompare({
  months,
  currency
}: {
  months: MonthSummary[]
  currency: string
}): React.JSX.Element | null {
  const current = months.at(-1)
  const previous = months.at(-2)
  if (!current || !previous) return null

  const rows: { label: string; key: keyof MonthSummary & `${string}Cents`; goodWhenUp: boolean }[] =
    [
      { label: 'Income', key: 'incomeCents', goodWhenUp: true },
      { label: 'Spending', key: 'spendingCents', goodWhenUp: false },
      { label: 'Net', key: 'netCents', goodWhenUp: true }
    ]

  return (
    <Card>
      <CardHeader>
        <CardDescription className="eyebrow">This month</CardDescription>
        <CardTitle className="text-base">
          {monthLabel(current.month, 'long')}{' '}
          <span className="font-normal text-muted-foreground">/ {monthLabel(previous.month)}</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-3 divide-x divide-border/60">
          {rows.map(({ label, key, goodWhenUp }) => (
            <div key={key} className="px-4 first:pl-0 last:pr-0">
              <dt className="eyebrow">{label}</dt>
              <dd
                className={cn(
                  'num mt-1 text-xl font-semibold',
                  key === 'netCents' && current[key] < 0 && 'text-negative'
                )}
              >
                {formatMoney(current[key], currency)}
              </dd>
              <dd className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                <Delta
                  current={current[key]}
                  previous={previous[key]}
                  goodWhenUp={goodWhenUp}
                  currency={currency}
                  absolute={key === 'netCents'}
                />
                <span>· {formatMoney(previous[key], currency)}</span>
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}
