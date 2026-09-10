import { Cell, Pie, PieChart, Tooltip } from 'recharts'
import type { CategoryTotal } from '@shared/ipc'
import { categoryLabel } from '@shared/categories'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { categoryColor } from '@/lib/category-colors'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

const TOP = 6

/** Donut of this period's spending by category, with a ranked legend that doubles as a filter. */
export function CategoryChart({
  rows,
  currency,
  title,
  active,
  onPick
}: {
  rows: CategoryTotal[]
  currency: string
  title: string
  active?: string
  onPick: (category: string | undefined) => void
}): React.JSX.Element {
  const total = rows.reduce((a, r) => a + r.spentCents, 0)
  const head = rows.slice(0, TOP)
  const tail = rows.slice(TOP)
  const data = [
    ...head.map((r) => ({
      id: r.category,
      label: categoryLabel(r.category),
      value: r.spentCents,
      count: r.count
    })),
    ...(tail.length > 0
      ? [
          {
            id: '__rest',
            label: `${tail.length} more`,
            value: tail.reduce((a, r) => a + r.spentCents, 0),
            count: tail.reduce((a, r) => a + r.count, 0)
          }
        ]
      : [])
  ]

  return (
    <Card>
      <CardHeader>
        <CardDescription>Spending by category</CardDescription>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No spending recorded yet.</p>
        ) : (
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <PieChart width={150} height={150}>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="label"
                  innerRadius={48}
                  outerRadius={70}
                  paddingAngle={2}
                  stroke="var(--card)"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {data.map((d) => (
                    <Cell
                      key={d.id}
                      fill={d.id === '__rest' ? '#bdbdb8' : categoryColor(d.id)}
                      opacity={active && active !== d.id ? 0.35 : 1}
                      cursor="pointer"
                      onClick={() =>
                        onPick(d.id === '__rest' || active === d.id ? undefined : d.id)
                      }
                    />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active: hover, payload }) => {
                    const p = payload?.[0]?.payload as (typeof data)[number] | undefined
                    if (!hover || !p) return null
                    return (
                      <div className="rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md">
                        <div className="font-medium">{p.label}</div>
                        <div className="tabular-nums">
                          {formatMoney(p.value, currency)} · {Math.round((p.value / total) * 100)}%
                        </div>
                      </div>
                    )
                  }}
                />
              </PieChart>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] text-muted-foreground">Total</span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatMoney(total, currency)}
                </span>
              </div>
            </div>
            <ol className="min-w-0 flex-1 space-y-1">
              {data.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    disabled={d.id === '__rest'}
                    onClick={() => onPick(active === d.id ? undefined : d.id)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent',
                      active === d.id && 'bg-accent font-medium'
                    )}
                  >
                    <span
                      className="size-2.5 shrink-0 rounded-sm"
                      style={{ background: d.id === '__rest' ? '#bdbdb8' : categoryColor(d.id) }}
                    />
                    <span className="min-w-0 flex-1 truncate">{d.label}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {formatMoney(d.value, currency)}
                    </span>
                    <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">
                      {Math.round((d.value / total) * 100)}%
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
