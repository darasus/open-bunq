import { useQuery } from '@tanstack/react-query'
import { WipeEverythingButton } from '@/components/danger-zone'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'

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
      <PageHeader description="open-bunq has no server. Your keys and your transaction history never leave this computer." />

      <Card className="gap-0 overflow-hidden py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Where it lives</TableHead>
              <TableHead>Leaves this computer?</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.data}>
                <TableCell className="font-medium">{r.data}</TableCell>
                <TableCell className="text-muted-foreground">{r.where}</TableCell>
                <TableCell className="text-muted-foreground">{r.leaves}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Enforced, not just promised</CardTitle>
            <CardDescription>Hard limits in the process, not copy on a page.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
              <li>
                The app can only reach these hosts; every other request is refused before it leaves:{' '}
                <code className="select-text rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                  {(hosts.data ?? []).join(', ')}
                </code>
                . The Anthropic host is blocked too while local-only mode is on.
              </li>
              <li>
                The window that renders this UI is sandboxed and blocked from the network entirely.
              </li>
              <li>
                Every chat tool call shows the exact data that was sent to the AI, before you read
                the answer.
              </li>
              <li>Local-only mode turns off all AI calls. The dashboard keeps working offline.</li>
              <li>Wipe everything deletes the database and the keychain entries in one click.</li>
              <li>
                The code is open source. Watch outbound connections yourself with Little Snitch or
                lsof.
              </li>
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Honest limits</CardTitle>
            <CardDescription>What this app cannot promise.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
              <li>
                bunq requires wildcard IP permissions for a laptop that moves between networks, so
                your API key works from any IP.
              </li>
              <li>
                Sync only happens while the app is open. There is nothing running for you in the
                cloud.
              </li>
              <li>
                Categorisation sends counterparty names, never amounts or IBANs, to the AI unless
                local-only mode is on.
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 flex flex-wrap items-start gap-6">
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
