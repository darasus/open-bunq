import type { AccountRow, BalancePoint } from '@shared/ipc'
import { AccountLabelToggle, LABELS } from '@/components/account-label'
import { Delta } from '@/components/delta'
import { BalanceChart } from '@/components/overview/balance-chart'
import { Segmented } from '@/components/segmented'
import { formatIban, formatMoney } from '@/lib/format'

export type Range = 30 | 90 | 365
export const RANGES: { value: Range; label: string }[] = [
  { value: 30, label: '30d' },
  { value: 90, label: '90d' },
  { value: 365, label: '1y' }
]

function sumByCurrency(accounts: AccountRow[]): string {
  const totals = new Map<string, number>()
  for (const a of accounts) totals.set(a.currency, (totals.get(a.currency) ?? 0) + a.balanceCents)
  return (
    [...totals.entries()].map(([currency, cents]) => formatMoney(cents, currency)).join(' + ') ||
    formatMoney(0)
  )
}

/**
 * The one number that matters, as large as the page allows, with the balance line
 * running the full width beneath it. Everything else on the page is smaller than this.
 */
export function Hero({
  accounts,
  selected,
  scope,
  history,
  currency,
  range,
  onRange
}: {
  accounts: AccountRow[]
  selected?: AccountRow
  scope?: 'personal' | 'business'
  history: BalancePoint[]
  currency: string
  range: Range
  onRange: (next: Range) => void
}): React.JSX.Element {
  const first = history[0]?.balanceCents
  const last = history.at(-1)?.balanceCents
  const hasBoth = new Set(accounts.map((a) => a.label)).size > 1
  const label = selected ? selected.name : scope ? `${LABELS[scope].text} balance` : 'Total balance'
  const amount = selected
    ? formatMoney(selected.balanceCents, selected.currency)
    : sumByCurrency(accounts)

  return (
    <section className="animate-fade-up">
      <div className="flex items-end justify-between gap-6">
        <div className="min-w-0">
          <div className="eyebrow">{label}</div>
          <div className="display mt-1.5 text-[38px] leading-none font-semibold text-foreground">
            {amount}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {first !== undefined && last !== undefined ? (
              <span className="inline-flex items-center gap-1.5">
                <Delta current={last} previous={first} goodWhenUp currency={currency} absolute />
                <span>over {RANGES.find((r) => r.value === range)?.label}</span>
              </span>
            ) : null}
            {selected ? (
              <>
                <span className="text-muted-foreground/40">·</span>
                <span className="select-text font-mono text-[11px]">
                  {formatIban(selected.iban)}
                </span>
                <span className="text-muted-foreground/40">·</span>
                <AccountLabelToggle account={selected} />
                {!selected.backfillDone ? (
                  <span className="text-warning">history loading…</span>
                ) : null}
              </>
            ) : hasBoth && !scope ? (
              <>
                <span className="text-muted-foreground/40">·</span>
                <span className="num">
                  <span className="text-blue">Personal</span>{' '}
                  {sumByCurrency(accounts.filter((a) => a.label === 'personal'))}
                </span>
                <span className="num">
                  <span className="text-violet">Business</span>{' '}
                  {sumByCurrency(accounts.filter((a) => a.label === 'business'))}
                </span>
              </>
            ) : null}
          </div>
        </div>
        <Segmented value={range} onChange={onRange} options={RANGES} aria-label="Chart range" />
      </div>
      <div className="mt-5">
        <BalanceChart points={history} currency={currency} />
      </div>
    </section>
  )
}
