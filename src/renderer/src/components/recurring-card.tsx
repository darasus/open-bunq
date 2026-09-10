import { useState } from 'react'
import { CalendarClock } from 'lucide-react'
import type { RecurringItem } from '@shared/ipc'
import { categoryLabel } from '@shared/categories'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { categoryColor } from '@/lib/category-colors'
import { formatDate, formatMoney } from '@/lib/format'

const CADENCE: Record<RecurringItem['cadence'], string> = {
  weekly: 'weekly',
  monthly: 'monthly',
  quarterly: 'quarterly',
  yearly: 'yearly'
}

/** Subscriptions and other regular payments, with the normalised monthly total. */
export function RecurringCard({
  rows,
  currency,
  onPick
}: {
  rows: RecurringItem[]
  currency: string
  onPick: (name: string) => void
}): React.JSX.Element {
  const monthly = rows.reduce((a, r) => a + r.monthlyCents, 0)
  // Snapshot the clock once per mount so render stays pure.
  const [now] = useState(() => Date.now())
  const soon = now + 7 * 86_400_000
  return (
    <Card>
      <CardHeader>
        <CardDescription>Recurring payments</CardDescription>
        <CardTitle className="text-base">
          {rows.length === 0 ? 'None detected yet' : `${formatMoney(monthly, currency)} per month`}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Needs at least three regular payments to the same counterparty in the last six months.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {rows.slice(0, 8).map((r) => (
              <li key={r.counterparty}>
                <button
                  type="button"
                  onClick={() => onPick(r.counterparty)}
                  className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-accent"
                  title={`${categoryLabel(r.category)} · ${r.payments} payments · last ${formatDate(r.lastPaidAt)}`}
                >
                  <span
                    className="size-2.5 shrink-0 rounded-sm"
                    style={{ background: categoryColor(r.category) }}
                  />
                  <span className="min-w-0 flex-1 truncate">{r.counterparty}</span>
                  {r.nextExpectedAt <= soon ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-amber-600">
                      <CalendarClock className="size-3" />
                      {r.nextExpectedAt < now ? 'due' : formatDate(r.nextExpectedAt)}
                    </span>
                  ) : null}
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {formatMoney(r.averageCents, currency)}
                    <span className="ml-1 text-[10px]">{CADENCE[r.cadence]}</span>
                  </span>
                </button>
              </li>
            ))}
            {rows.length > 8 ? (
              <li className="px-1 text-[11px] text-muted-foreground">and {rows.length - 8} more</li>
            ) : null}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
