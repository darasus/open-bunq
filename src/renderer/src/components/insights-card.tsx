import { AlertTriangle, Info } from 'lucide-react'
import type { Insight } from '@shared/ipc'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

/** Rule-based observations computed locally on every render. No model involved. */
export function InsightsCard({ rows }: { rows: Insight[] }): React.JSX.Element {
  return (
    <Card>
      <CardHeader>
        <CardDescription className="eyebrow">Insights</CardDescription>
        <CardTitle className="text-base">This month so far</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing notable yet. Check back after a few days of activity.
          </p>
        ) : (
          <ul className="space-y-3">
            {rows.map((i) => (
              <li key={i.id} className="flex gap-2.5">
                {i.severity === 'warn' ? (
                  <span className="grid size-6 shrink-0 place-items-center rounded-md bg-warning/10">
                    <AlertTriangle className="size-3.5 text-warning" />
                  </span>
                ) : (
                  <span className="grid size-6 shrink-0 place-items-center rounded-md bg-accent">
                    <Info className="size-3.5 text-muted-foreground" />
                  </span>
                )}
                <div className="min-w-0">
                  <div className={cn('text-sm', i.severity === 'warn' && 'font-medium')}>
                    {i.title}
                  </div>
                  <div className="text-xs text-muted-foreground">{i.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-[11px] text-muted-foreground/70">
          Computed on this computer from your local history. Nothing is sent anywhere.
        </p>
      </CardContent>
    </Card>
  )
}
