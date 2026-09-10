import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import type { MonthSummary } from '@shared/ipc'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig
} from '@/components/ui/chart'
import { formatMoney } from '@/lib/format'
import { monthLabel } from '@/hooks/use-analysis'

const config = {
  incomeCents: { label: 'Income', color: 'var(--viz-income)' },
  spendingCents: { label: 'Spending', color: 'var(--viz-spending)' }
} satisfies ChartConfig

function compact(cents: number): string {
  const euros = cents / 100
  if (Math.abs(euros) >= 1000) return `${Math.round(euros / 1000)}k`
  return String(Math.round(euros))
}

/** Grouped bars, one pair per month. Two series, so a legend is always shown. */
export function CashflowChart({
  months,
  currency
}: {
  months: MonthSummary[]
  currency: string
}): React.JSX.Element {
  const data = months.map((m) => ({ ...m, label: monthLabel(m.month) }))
  return (
    <ChartContainer config={config} className="h-48 w-full">
      <BarChart data={data} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} barGap={2}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} fontSize={11} />
        <YAxis tickLine={false} axisLine={false} width={36} fontSize={11} tickFormatter={compact} />
        <ChartTooltip
          cursor={{ fill: 'var(--muted)' }}
          content={
            <ChartTooltipContent
              formatter={(value, name) => (
                <div className="flex w-full items-center justify-between gap-4">
                  <span className="text-muted-foreground">
                    {config[name as keyof typeof config].label}
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(Number(value), currency)}
                  </span>
                </div>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar
          dataKey="incomeCents"
          fill="var(--color-incomeCents)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
        <Bar
          dataKey="spendingCents"
          fill="var(--color-spendingCents)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ChartContainer>
  )
}
