import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AiSettingsCard } from '@/components/ai-settings-card'
import { ConnectBunqCard } from '@/components/connect-bunq-card'
import { WipeEverythingButton } from '@/components/danger-zone'
import { Page, SettingsGroup } from '@/components/section'
import { UpdatesSection } from '@/components/updates-card'
import { Button } from '@/components/ui/button'

const TABS = [
  { id: 'connection', label: 'Connection' },
  { id: 'ai', label: 'AI' },
  { id: 'app', label: 'App' }
] as const
type Tab = (typeof TABS)[number]['id']

export function SettingsPage(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('connection')
  const info = useQuery({ queryKey: ['app-info'], queryFn: () => window.openbunq.app.getInfo() })

  return (
    <div className="flex min-h-0 flex-1">
      <nav className="w-44 shrink-0 space-y-px border-r border-border/60 px-2 pt-4">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            data-active={tab === t.id}
            onClick={() => setTab(t.id)}
            className="flex h-7 w-full items-center rounded-md px-2 text-left text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-[active=true]:bg-accent data-[active=true]:text-foreground"
          >
            {t.label}
          </button>
        ))}
      </nav>
      <Page className="animate-fade-in" key={tab}>
        <div className="max-w-3xl">
          {tab === 'connection' ? <ConnectBunqCard /> : null}
          {tab === 'ai' ? <AiSettingsCard /> : null}
          {tab === 'app' ? (
            <>
              <SettingsGroup
                title="Storage"
                description="All data is stored in a single SQLite file on this computer. Delete the file to remove everything."
              >
                <code className="block select-text rounded-md border border-border/60 bg-muted/40 px-3 py-2 font-mono text-[11px] text-muted-foreground">
                  {info.data?.dbPath ?? '…'}
                </code>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => window.openbunq.app.openDataDir()}
                >
                  Reveal data folder
                </Button>
              </SettingsGroup>
              <UpdatesSection version={info.data?.version ?? ''} />
              <SettingsGroup
                title="Danger zone"
                description="This cannot be undone from inside the app."
                tone="destructive"
              >
                <WipeEverythingButton />
              </SettingsGroup>
            </>
          ) : null}
        </div>
      </Page>
    </div>
  )
}
