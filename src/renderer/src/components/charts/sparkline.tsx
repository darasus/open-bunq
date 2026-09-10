import { Area, AreaChart, Tooltip } from 'recharts'
import type { BalancePoint } from '@shared/ipc'
import { formatDate, formatMoney } from '@/lib/format'

/**
 * Single-series balance sparkline. No axes, no legend: the card title names the
 * series. Hovering shows the day and balance so the shape is never read blind.
 */
export function Sparkline({
  points,
  currency,
  height = 40,
  tone = 'default'
}: {
  points: BalancePoint[]
  currency: string
  height?: number
  tone?: 'default' | 'inverse'
}): React.JSX.Element | null {
  if (points.length < 2) return null
  const stroke = tone === 'inverse' ? 'var(--viz-income-inverse)' : 'var(--viz-income)'
  const id = `spark-${tone}`
  return (
    <AreaChart
      width={200}
      height={height}
      data={points}
      margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
      style={{ width: '100%' }}
      responsive
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity={0.22} />
          <stop offset="100%" stopColor={stroke} stopOpacity={0} />
        </linearGradient>
      </defs>
      <Tooltip
        cursor={{ stroke, strokeWidth: 1, strokeDasharray: '3 3' }}
        content={({ active, payload }) => {
          const point = payload?.[0]?.payload as BalancePoint | undefined
          if (!active || !point) return null
          return (
            <div className="glass rounded-md px-2.5 py-1.5 text-xs text-popover-foreground">
              <div className="text-muted-foreground">{formatDate(Date.parse(point.day))}</div>
              <div className="num font-medium">{formatMoney(point.balanceCents, currency)}</div>
            </div>
          )
        }}
      />
      <Area
        type="monotone"
        dataKey="balanceCents"
        stroke={stroke}
        strokeWidth={1.5}
        fill={`url(#${id})`}
        isAnimationActive={false}
        dot={false}
        activeDot={{ r: 3, strokeWidth: 2, stroke: 'var(--card)' }}
      />
    </AreaChart>
  )
}
