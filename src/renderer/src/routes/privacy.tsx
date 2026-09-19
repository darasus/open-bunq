import { useQuery } from '@tanstack/react-query'
import { WipeEverythingButton } from '@/components/danger-zone'
import { Page, Section } from '@/components/section'
import { Button } from '@/components/ui/button'

const rows: { data: string; where: string; leaves: string }[] = [
  {
    data: 'bunq API key',
    where: 'OS keychain (macOS Keychain / Windows DPAPI)',
    leaves: 'Only to bunq, inside signed session requests'
  },
  { data: 'RSA signing key', where: 'OS keychain', leaves: 'Never' },
  { data: 'bunq session token', where: 'Memory and OS keychain', leaves: 'Only to bunq' },
  {
    data: 'Accounts, balances, transactions',
    where: 'Local SQLite file',
    leaves:
      'Account context and data returned by chat tools are sent to your selected chat provider'
  },
  {
    data: 'Chat history',
    where: 'Local SQLite file',
    leaves: 'Messages in the current conversation are sent to your selected chat provider'
  },
  {
    data: 'What the AI sees',
    where: 'Shown to you per question',
    leaves:
      'Chat messages, account context and tool results; categorization sends counterparty names only'
  },
  {
    data: 'Monthly briefs and evidence',
    where: 'Local SQLite file',
    leaves:
      'Generation sends period dates, merchant names, categories and calculated findings to the Chat & analysis provider; no IBANs, descriptions or raw transaction records'
  },
  { data: 'AI provider key', where: 'OS keychain', leaves: 'Only to that provider' },
  { data: 'open-bunq server', where: 'Does not exist', leaves: '' }
]

function List({ items }: { items: React.ReactNode[] }): React.JSX.Element {
  return (
    <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <span className="mt-[7px] size-1 shrink-0 rounded-full bg-muted-foreground/50" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}

export function PrivacyPage(): React.JSX.Element {
  const hosts = useQuery({
    queryKey: ['allowed-hosts'],
    queryFn: () => window.openbunq.app.allowedHosts()
  })
  return (
    <Page>
      <div className="mx-auto flex max-w-[1180px] flex-col gap-8 animate-fade-up">
        <p className="max-w-xl text-sm text-muted-foreground">
          open-bunq has no server. Your data is stored locally; AI features send the context
          described below directly to your selected provider.
        </p>

        <Section title="What is stored where" bodyClassName="pt-0">
          <div className="grid grid-cols-[minmax(160px,1fr)_minmax(200px,1.2fr)_minmax(0,1.6fr)] text-xs">
            <div className="eyebrow contents text-[10.5px] text-muted-foreground/70">
              <span className="h-8 content-center border-b border-border/60">Data</span>
              <span className="h-8 content-center border-b border-border/60">Where it lives</span>
              <span className="h-8 content-center border-b border-border/60">
                Leaves this computer?
              </span>
            </div>
            {rows.map((r) => (
              <div key={r.data} className="contents">
                <span className="content-center border-b border-border/60 py-2 pr-3 font-medium">
                  {r.data}
                </span>
                <span className="content-center border-b border-border/60 py-2 pr-3 text-muted-foreground">
                  {r.where}
                </span>
                <span className="content-center border-b border-border/60 py-2 text-muted-foreground">
                  {r.leaves || '—'}
                </span>
              </div>
            ))}
          </div>
        </Section>

        <div className="grid gap-x-10 gap-y-8 xl:grid-cols-2">
          <Section title="Enforced, not just promised" subtitle="Hard limits in the process">
            <List
              items={[
                <>
                  The app can only reach these hosts; every other request is refused before it
                  leaves:{' '}
                  <code className="select-text rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    {(hosts.data ?? []).join(', ')}
                  </code>
                  . The OpenAI and Anthropic hosts are blocked too while local-only mode is on.
                </>,
                'The window that renders this UI is sandboxed and blocked from the network entirely.',
                'Every chat tool call shows the exact data that was sent to the AI, before you read the answer.',
                'Local-only mode turns off all AI calls. The dashboard keeps working offline.',
                'Wipe everything deletes the database and the keychain entries in one click.',
                'The code is open source. Watch outbound connections yourself with Little Snitch or lsof.'
              ]}
            />
          </Section>
          <Section title="Honest limits" subtitle="What this app cannot promise">
            <List
              items={[
                'bunq requires wildcard IP permissions for a laptop that moves between networks, so your API key works from any IP.',
                'Sync only happens while the app is open. There is nothing running for you in the cloud.',
                'Categorisation sends counterparty names, never amounts or IBANs, to the AI unless local-only mode is on.'
              ]}
            />
          </Section>
        </div>

        <div className="flex flex-wrap items-start gap-6 border-t border-border/60 pt-6">
          <WipeEverythingButton />
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.openbunq.app.openExternal('https://github.com/darasus/open-bunq')}
          >
            Read the source on GitHub
          </Button>
        </div>
      </div>
    </Page>
  )
}
