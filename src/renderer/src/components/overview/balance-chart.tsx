import { useMemo } from 'react'
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import type { BalancePoint } from '@shared/ipc'
import { formatCompact, formatMoney } from '@/lib/format'

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const longDate = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric'
})

/**
 * Full-width balance line for the hero. One series, a faint fill, a dashed grid,
 * compact ticks on the right so the line itself stays the loudest thing on screen.
 */
export function BalanceChart({
  points,
  currency,
  height = 176
}: {
  points: BalancePoint[]
  currency: string
  height?: number
}): React.JSX.Element {
  const data = useMemo(
    () => points.map((p) => ({ ...p, ts: Date.parse(`${p.day}T00:00:00`) })),
    [points]
  )
  const [min, max] = useMemo(() => {
    if (data.length === 0) return [0, 0]
    let lo = Infinity
    let hi = -Infinity
    for (const p of data) {
      lo = Math.min(lo, p.balanceCents)
      hi = Math.max(hi, p.balanceCents)
    }
    const pad = Math.max((hi - lo) * 0.15, 100)
    return [lo - pad, hi + pad]
  }, [data])

  if (data.length < 2) {
    return (
      <div
        className="flex items-center justify-center text-xs text-muted-foreground"
        style={{ height }}
      >
        Balance history appears after the first sync.
      </div>
    )
  }

  // Sparse x ticks: about one per 60px.
  const tickCount = Math.max(3, Math.min(8, Math.floor(data.length / 12)))
  const step = Math.max(1, Math.floor((data.length - 1) / (tickCount - 1)))
  const ticks = data.filter((_, i) => i % step === 0).map((p) => p.ts)

  return (
    <div style={{ height }} className="w-full animate-fade-in">
      <AreaChart
        width={800}
        height={height}
        data={data}
        margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
        style={{ width: '100%' }}
        responsive
      >
        <defs>
          <linearGradient id="balance-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--viz-income)" stopOpacity={0.18} />
            <stop offset="100%" stopColor="var(--viz-income)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="2 4" stroke="oklch(1 0 0 / 6%)" />
        <XAxis
          dataKey="ts"
          type="number"
          scale="time"
          domain={['dataMin', 'dataMax']}
          ticks={ticks}
          tickFormatter={(v: number) => shortDate.format(v)}
          tickLine={false}
          axisLine={false}
          tickMargin={10}
          fontSize={11}
          stroke="var(--muted-foreground)"
        />
        <YAxis
          orientation="right"
          domain={[min, max]}
          tickFormatter={formatCompact}
          tickLine={false}
          axisLine={false}
          width={44}
          tickCount={4}
          fontSize={11}
          stroke="var(--muted-foreground)"
        />
        <Tooltip
          cursor={{ stroke: 'oklch(1 0 0 / 20%)', strokeWidth: 1 }}
          isAnimationActive={false}
          content={({ active, payload }) => {
            const p = payload?.[0]?.payload as (typeof data)[number] | undefined
            if (!active || !p) return null
            return (
              <div className="glass rounded-md px-2.5 py-1.5 text-xs shadow-lg">
                <div className="text-muted-foreground">{longDate.format(p.ts)}</div>
                <div className="num mt-0.5 font-medium">
                  {formatMoney(p.balanceCents, currency)}
                </div>
              </div>
            )
          }}
        />
        <Area
          type="monotone"
          dataKey="balanceCents"
          stroke="var(--viz-income)"
          strokeWidth={1.5}
          fill="url(#balance-fill)"
          isAnimationActive={false}
          dot={false}
          activeDot={{ r: 3, strokeWidth: 2, stroke: 'var(--background)' }}
        />
      </AreaChart>
    </div>
  )
}
