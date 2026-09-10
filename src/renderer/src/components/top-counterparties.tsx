import type { CounterpartyTotal } from '@shared/ipc'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { formatMoney } from '@/lib/format'
import { monthLabel } from '@/hooks/use-analysis'

/** Where the money went this month, as a ranked list with proportional bars. */
export function TopCounterparties({
  rows,
  month,
  currency,
  onPick
}: {
  rows: CounterpartyTotal[]
  month: string
  currency: string
  onPick: (name: string) => void
}): React.JSX.Element {
  const max = rows[0]?.spentCents ?? 0
  return (
    <Card>
      <CardHeader>
        <CardDescription className="eyebrow">Top spending</CardDescription>
        <CardTitle className="text-base">{monthLabel(month, 'long')}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No spending recorded yet this month.</p>
        ) : (
          <ol className="space-y-2.5">
            {rows.map((r) => (
              <li key={r.name}>
                <button
                  type="button"
                  onClick={() => onPick(r.name)}
                  className="group w-full text-left"
                  title={`Show transactions with ${r.name || 'unknown'}`}
                >
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate transition-colors group-hover:text-foreground group-hover:underline">
                      {r.name || '—'}
                    </span>
                    <span className="num shrink-0 text-[13px]">
                      {formatMoney(r.spentCents, currency)}
                      <span className="ml-1.5 text-[10px] text-muted-foreground">×{r.count}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-muted/60">
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{
                        width: `${max ? Math.max(2, (r.spentCents / max) * 100) : 0}%`,
                        background: 'var(--viz-spending)'
                      }}
                    />
                  </div>
                </button>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
