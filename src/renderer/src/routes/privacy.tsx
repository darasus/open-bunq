import { useQuery } from '@tanstack/react-query'
import { WipeEverythingButton } from '@/components/danger-zone'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'

const rows: { data: string; where: string; leaves: string }[] = [
  {
    data: 'bunq API key',
    where: 'OS keychain (macOS Keychain / Windows DPAPI)',
    leaves: 'Only to bunq, inside signed session requests'
  },
  { data: 'RSA signing key', where: 'OS keychain', leaves: 'Never' },
  { data: 'bunq session token', where: 'Memory and OS keychain', leaves: 'Only to bunq' },
  { data: 'Accounts, balances, transactions', where: 'Local SQLite file', leaves: 'Never' },
  { data: 'Chat history', where: 'Local SQLite file', leaves: 'Never' },
  {
    data: 'What the AI sees',
    where: 'Shown to you per question',
    leaves:
      'Only the tool results for that one question, to the provider you configured with your own key'
  },
  { data: 'AI provider key', where: 'OS keychain', leaves: 'Only to that provider' },
  { data: 'open-bunq server', where: 'Does not exist', leaves: '' }
]

export function PrivacyPage(): React.JSX.Element {
  const hosts = useQuery({
    queryKey: ['allowed-hosts'],
    queryFn: () => window.openbunq.app.allowedHosts()
  })
  return (
    <>
      <PageHeader
        title="Privacy"
        description="open-bunq has no server. Your keys and your transaction history never leave this computer."
      />

      <div className="glass animate-fade-up overflow-hidden rounded-xl">
        <table className="w-full text-sm">
          <thead className="bg-muted/30 text-left">
            <tr>
              <th className="eyebrow px-4 py-2.5">Data</th>
              <th className="eyebrow px-4 py-2.5">Where it lives</th>
              <th className="eyebrow px-4 py-2.5">Leaves this computer?</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.data} className="border-t border-border/60">
                <td className="px-4 py-2 font-medium">{r.data}</td>
                <td className="px-4 py-2 text-muted-foreground">{r.where}</td>
                <td className="px-4 py-2 text-muted-foreground">{r.leaves}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-8 text-sm font-semibold">Enforced, not just promised</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          The app can only reach these hosts; every other request is refused before it leaves:{' '}
          <code className="select-text rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
            {(hosts.data ?? []).join(', ')}
          </code>
          . The Anthropic host is blocked too while local-only mode is on.
        </li>
        <li>The window that renders this UI is sandboxed and blocked from the network entirely.</li>
        <li>
          Every chat tool call shows the exact data that was sent to the AI, before you read the
          answer.
        </li>
        <li>Local-only mode turns off all AI calls. The dashboard keeps working offline.</li>
        <li>Wipe everything deletes the database and the keychain entries in one click.</li>
        <li>
          The code is open source. Watch outbound connections yourself with Little Snitch or lsof.
        </li>
      </ul>

      <h2 className="mt-8 text-sm font-semibold">Honest limits</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          bunq requires wildcard IP permissions for a laptop that moves between networks, so your
          API key works from any IP.
        </li>
        <li>
          Sync only happens while the app is open. There is nothing running for you in the cloud.
        </li>
        <li>
          Categorisation sends counterparty names, never amounts or IBANs, to the AI unless
          local-only mode is on.
        </li>
      </ul>

      <div className="mt-8 flex flex-wrap items-start gap-6">
        <WipeEverythingButton />
        <Button
          variant="outline"
          size="sm"
          onClick={() => window.openbunq.app.openExternal('https://github.com/darasus/open-bunq')}
        >
          Read the source on GitHub
        </Button>
      </div>
    </>
  )
}
