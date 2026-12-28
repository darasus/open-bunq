import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import type { MonthSummary, TransactionFlow } from '@shared/ipc'
import { formatCompact, formatMoney } from '@/lib/format'
import { monthLabel } from '@/hooks/use-analysis'

/** Grouped bars, one pair per month. Quiet grid, no chart legend: the caller labels the series. */
export function CashflowChart({
  months,
  currency,
  onMonth,
  height = 168
}: {
  months: MonthSummary[]
  currency: string
  onMonth: (month: string, flow: TransactionFlow) => void
  height?: number
}): React.JSX.Element {
  const data = months.map((m) => ({ ...m, label: monthLabel(m.month) }))
  return (
    <div style={{ height }} className="w-full">
      <BarChart
        width={600}
        height={height}
        data={data}
        margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
        barGap={3}
        barCategoryGap="30%"
        style={{ width: '100%' }}
        responsive
      >
        <CartesianGrid vertical={false} strokeDasharray="2 4" stroke="oklch(1 0 0 / 6%)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          fontSize={11}
          stroke="var(--muted-foreground)"
        />
        <YAxis
          orientation="right"
          tickLine={false}
          axisLine={false}
          width={40}
          tickCount={4}
          fontSize={11}
          tickFormatter={formatCompact}
          stroke="var(--muted-foreground)"
        />
        <Tooltip
          cursor={{ fill: 'oklch(1 0 0 / 3%)' }}
          isAnimationActive={false}
          content={({ active, payload, label }) => {
            const p = payload?.[0]?.payload as MonthSummary | undefined
            if (!active || !p) return null
            return (
              <div className="glass min-w-40 rounded-md px-2.5 py-1.5 text-xs shadow-lg">
                <div className="text-muted-foreground">{String(label)}</div>
                <div className="mt-1 space-y-0.5">
                  <Row
                    color="var(--viz-income)"
                    label="Income"
                    value={formatMoney(p.incomeCents, currency)}
                  />
                  <Row
                    color="var(--viz-spending)"
                    label="Spending"
                    value={formatMoney(p.spendingCents, currency)}
                  />
                  <Row label="Net" value={formatMoney(p.netCents, currency)} />
                </div>
                <p className="mt-2 text-muted-foreground">Select a bar to see transactions</p>
              </div>
            )
          }}
        />
        <Bar
          cursor="pointer"
          onClick={(_, index) => onMonth(months[index].month, 'income')}
          dataKey="incomeCents"
          fill="var(--viz-income)"
          radius={[2, 2, 0, 0]}
          maxBarSize={18}
          isAnimationActive={false}
        />
        <Bar
          cursor="pointer"
          onClick={(_, index) => onMonth(months[index].month, 'spending')}
          dataKey="spendingCents"
          fill="var(--viz-spending)"
          radius={[2, 2, 0, 0]}
          maxBarSize={18}
          isAnimationActive={false}
        />
      </BarChart>
    </div>
  )
}

function Row({
  color,
  label,
  value
}: {
  color?: string
  label: string
  value: string
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        {color ? (
          <span className="size-1.5 rounded-full" style={{ background: color }} />
        ) : (
          <span className="size-1.5" />
        )}
        {label}
      </span>
      <span className="num font-medium">{value}</span>
    </div>
  )
}
