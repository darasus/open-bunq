import { useQuery } from '@tanstack/react-query'
import { AiSettingsCard } from '@/components/ai-settings-card'
import { ConnectBunqCard } from '@/components/connect-bunq-card'
import { WipeEverythingButton } from '@/components/danger-zone'
import { PageHeader } from '@/components/page-header'
import { UpdatesSection } from '@/components/updates-card'
import { Button } from '@/components/ui/button'

export function SettingsPage(): React.JSX.Element {
  const info = useQuery({ queryKey: ['app-info'], queryFn: () => window.openbunq.app.getInfo() })

  return (
    <>
      <PageHeader title="Settings" />
      <div className="max-w-2xl space-y-8">
        <ConnectBunqCard />
        <AiSettingsCard />

        <section className="space-y-3">
          <h2 className="text-sm font-medium">Storage</h2>
          <p className="text-sm text-muted-foreground">
            All data is stored in a single SQLite file on this computer. Delete the file to remove
            everything.
          </p>
          <code className="block select-text rounded-md bg-muted px-3 py-2 text-xs">
            {info.data?.dbPath ?? '…'}
          </code>
          <Button variant="outline" size="sm" onClick={() => window.openbunq.app.openDataDir()}>
            Reveal data folder
          </Button>
        </section>

        <UpdatesSection version={info.data?.version ?? ''} />

        <section className="space-y-3">
          <h2 className="text-sm font-medium">Danger zone</h2>
          <WipeEverythingButton />
        </section>
      </div>
    </>
  )
}
