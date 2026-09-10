import { PageHeader } from '@/components/page-header'

export function OverviewPage(): React.JSX.Element {
  return (
    <>
      <PageHeader
        title="Overview"
        description="Balances, transactions and analysis across all your bunq accounts."
      />
      <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
        Connect your bunq account in Settings to start syncing. Everything stays on this computer.
      </div>
    </>
  )
}
