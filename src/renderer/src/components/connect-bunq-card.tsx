import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, RefreshCw } from 'lucide-react'
import type { BunqEnvironment } from '@shared/ipc'
import { Segmented } from '@/components/segmented'
import { SettingsBlock, SettingsCard, SettingsHeader, SettingsRow } from '@/components/settings'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage, formatDateTime } from '@/lib/format'
import {
  isSyncActive,
  progressLabel,
  queryKeys,
  useBunqStatus,
  useSyncNow,
  useSyncProgress
} from '@/hooks/use-sync'
import { cn } from '@/lib/utils'

const HEADER = (
  <SettingsHeader
    title="bunq"
    description="Your API key and signing key are stored in the OS keychain and only ever sent to bunq. The app only reads: it never makes payments or moves money."
  />
)

export function ConnectBunqCard(): React.JSX.Element {
  const status = useBunqStatus()
  if (status.isLoading || !status.data) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-3 w-80" />
        <Skeleton className="mt-6 h-40 w-full" />
      </div>
    )
  }
  return status.data.connected ? <Connected /> : <ConnectForm />
}

const STEPS = [
  'In the bunq app, open Profile → Security & Preferences → Developers → API keys.',
  'Create a key. bunq asks for wildcard IP access so the key works wherever your laptop is.',
  'Copy the key and paste it below. The first sync backfills your full history.'
]

function ConnectForm(): React.JSX.Element {
  const queryClient = useQueryClient()
  const [environment, setEnvironment] = useState<BunqEnvironment>('production')
  const [apiKey, setApiKey] = useState('')
  const [error, setError] = useState<string | null>(null)

  const connect = useMutation({
    mutationFn: () => window.openbunq.bunq.connect({ apiKey, environment }),
    onSuccess: () => {
      setApiKey('')
      void queryClient.invalidateQueries({ queryKey: queryKeys.bunqStatus })
    },
    onError: (e) => setError(errorMessage(e))
  })

  const sandboxKey = useMutation({
    mutationFn: () => window.openbunq.bunq.createSandboxKey(),
    onSuccess: (key) => setApiKey(key),
    onError: (e) => setError(errorMessage(e))
  })

  const busy = connect.isPending || sandboxKey.isPending

  return (
    <>
      {HEADER}
      <SettingsCard title="Get an API key">
        <SettingsBlock>
          <ol className="space-y-2 text-xs text-muted-foreground">
            {STEPS.map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="num flex size-5 shrink-0 items-center justify-center rounded-full bg-accent text-[10.5px] font-medium text-foreground">
                  {i + 1}
                </span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
        </SettingsBlock>
      </SettingsCard>

      <SettingsCard title="Connect">
        <SettingsRow
          label="Account"
          description={
            environment === 'sandbox'
              ? 'Sandbox uses a throwaway bunq test user with fake money. Nothing touches your real account.'
              : 'Personal and business accounts sync with the same key.'
          }
        >
          <Segmented
            value={environment}
            onChange={setEnvironment}
            options={[
              { value: 'production', label: 'My real account' },
              { value: 'sandbox', label: 'Sandbox' }
            ]}
            className={cn(busy && 'pointer-events-none opacity-50')}
            aria-label="Account"
          />
        </SettingsRow>
        <SettingsRow
          label="API key"
          htmlFor="bunq-api-key"
          description={
            environment === 'sandbox' ? 'No sandbox key yet? Create one in a click.' : undefined
          }
        >
          {environment === 'sandbox' ? (
            <Button size="sm" variant="outline" onClick={() => sandboxKey.mutate()} disabled={busy}>
              {sandboxKey.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Create sandbox key
            </Button>
          ) : null}
          <Input
            id="bunq-api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={environment === 'sandbox' ? 'sandbox_…' : 'Paste your bunq API key'}
            disabled={busy}
            className="w-80 select-text font-mono"
          />
        </SettingsRow>
        <SettingsBlock className="flex items-center justify-end gap-3 bg-accent/30">
          {error ? <span className="mr-auto text-xs text-destructive">{error}</span> : null}
          <Button
            size="sm"
            onClick={() => connect.mutate()}
            disabled={busy || apiKey.trim().length === 0}
          >
            {connect.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            Connect
          </Button>
        </SettingsBlock>
      </SettingsCard>
    </>
  )
}

function Connected(): React.JSX.Element {
  const queryClient = useQueryClient()
  const status = useBunqStatus()
  const progress = useSyncProgress()
  const sync = useSyncNow()
  const [wipeData, setWipeData] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const disconnect = useMutation({
    mutationFn: () => window.openbunq.bunq.disconnect({ wipeData }),
    onSuccess: () => {
      void queryClient.invalidateQueries()
    },
    onError: (e) => setError(errorMessage(e))
  })

  const topUp = useMutation({
    mutationFn: () => window.openbunq.bunq.sandboxTopUp(),
    onError: (e) => setError(errorMessage(e))
  })

  const data = status.data
  const label = progressLabel(progress)
  const syncing = data?.syncing || sync.isPending || isSyncActive(progress)
  const sandbox = data?.environment === 'sandbox'

  return (
    <>
      {HEADER}
      <SettingsCard title="Connection">
        <SettingsRow
          label={
            <span className="flex items-center gap-2">
              <span className={cn('size-2 rounded-full', sandbox ? 'bg-warning' : 'bg-positive')} />
              Connected
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[10.5px] font-medium',
                  sandbox ? 'bg-warning/10 text-warning' : 'bg-positive/10 text-positive'
                )}
              >
                {sandbox ? 'Sandbox' : 'Production'}
              </span>
            </span>
          }
          description={data?.userId ? `bunq user ${data.userId}` : undefined}
        />
        <SettingsRow
          label="Sync"
          description={
            label ??
            (data?.lastSyncedAt
              ? `Last synced ${formatDateTime(data.lastSyncedAt)}. Runs on launch and every 15 minutes while the app is open.`
              : 'Not synced yet.')
          }
        >
          <Button size="sm" variant="outline" onClick={() => sync.mutate()} disabled={syncing}>
            {syncing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            Sync now
          </Button>
        </SettingsRow>
        {sandbox ? (
          <SettingsRow
            label="Test money"
            description="Asks bunq's sandbox to send €500 to your first account. It can take a few seconds to land; sync again if nothing shows."
          >
            <Button
              size="sm"
              variant="outline"
              onClick={() => topUp.mutate()}
              disabled={syncing || topUp.isPending}
            >
              {topUp.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Add €500
            </Button>
          </SettingsRow>
        ) : null}
        {sync.error ? (
          <SettingsBlock>
            <Alert variant="destructive">
              <AlertDescription>{errorMessage(sync.error)}</AlertDescription>
            </Alert>
          </SettingsBlock>
        ) : null}
      </SettingsCard>

      <SettingsCard title="Disconnect" tone="destructive">
        <SettingsRow
          label="Disconnect bunq"
          description="Removes the API key, signing key and session from the keychain. bunq keeps the device registration on their side; revoke the key in the bunq app to fully cut access."
        >
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" size="sm" disabled={syncing || disconnect.isPending}>
                Disconnect
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Disconnect bunq?</AlertDialogTitle>
                <AlertDialogDescription>
                  Removes the API key, signing key and session from the keychain.
                  {wipeData
                    ? ' Synced accounts, transactions and chats on this computer will also be deleted.'
                    : ''}{' '}
                  bunq keeps the device registration on their side; revoke the key in the bunq app
                  to fully cut access.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => disconnect.mutate()}>
                  Disconnect
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </SettingsRow>
        <SettingsRow
          label="Also delete synced data"
          htmlFor="wipe-on-disconnect"
          description="Accounts, transactions, briefs and chats stored on this computer."
        >
          <Checkbox
            id="wipe-on-disconnect"
            checked={wipeData}
            onCheckedChange={(checked) => setWipeData(checked === true)}
          />
        </SettingsRow>
        {error ? (
          <SettingsBlock>
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </SettingsBlock>
        ) : null}
      </SettingsCard>
    </>
  )
}
