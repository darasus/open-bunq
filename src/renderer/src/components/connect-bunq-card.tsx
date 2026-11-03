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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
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

export function ConnectBunqCard(): React.JSX.Element {
  const status = useBunqStatus()
  if (status.isLoading || !status.data) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-64" />
      </div>
    )
  }
  return status.data.connected ? <Connected /> : <ConnectForm />
}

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
      <SettingsHeader
        title="bunq"
        description="Your API key is stored in the OS keychain and only ever sent to bunq. Get one in the bunq app under Profile → Security & Preferences → Developers → API keys."
      />
      <SettingsCard title="Connect">
        <SettingsBlock>
          <FieldGroup className="gap-5">
            <Field>
              <FieldLabel>Environment</FieldLabel>
              <Segmented
                value={environment}
                onChange={setEnvironment}
                options={[
                  { value: 'production', label: 'My real account' },
                  { value: 'sandbox', label: 'Sandbox' }
                ]}
                className={cn('w-fit', busy && 'pointer-events-none opacity-50')}
                aria-label="Environment"
              />
              {environment === 'sandbox' ? (
                <FieldDescription>
                  Sandbox uses a throwaway bunq test user with fake money. Nothing touches your real
                  account.
                </FieldDescription>
              ) : null}
            </Field>

            <Field>
              <FieldLabel htmlFor="bunq-api-key">API key</FieldLabel>
              <Input
                id="bunq-api-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && apiKey.trim() && !busy) connect.mutate()
                }}
                placeholder={environment === 'sandbox' ? 'sandbox_…' : 'Paste your bunq API key'}
                disabled={busy}
                className="max-w-md select-text font-mono"
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>

            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => connect.mutate()}
                disabled={busy || apiKey.trim().length === 0}
              >
                {connect.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Connect
              </Button>
              {environment === 'sandbox' ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => sandboxKey.mutate()}
                  disabled={busy}
                >
                  {sandboxKey.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                  Create sandbox key
                </Button>
              ) : null}
            </div>
          </FieldGroup>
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
      <SettingsHeader
        title="bunq"
        description="The app syncs on launch and every 15 minutes while open. Nothing runs when it is closed."
      />
      <SettingsCard title="Connection">
        <SettingsRow
          label={
            <span className="flex items-center gap-2">
              <span
                className={cn('size-1.5 rounded-full', sandbox ? 'bg-warning' : 'bg-positive')}
              />
              Connected
              <span className="font-normal text-muted-foreground">
                · {sandbox ? 'sandbox' : 'my real account'}
              </span>
            </span>
          }
          description={
            sync.error ? (
              <span className="text-destructive">{errorMessage(sync.error)}</span>
            ) : label ? (
              label
            ) : data?.lastSyncedAt ? (
              `Last synced ${formatDateTime(data.lastSyncedAt)}.`
            ) : (
              'Not synced yet.'
            )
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
            description="Asks bunq's sandbox to send €500. It can take a few seconds to land; sync again if nothing shows."
          >
            <Button
              size="sm"
              variant="outline"
              onClick={() => topUp.mutate()}
              disabled={syncing || topUp.isPending}
            >
              {topUp.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Add €500 test money
            </Button>
          </SettingsRow>
        ) : null}
      </SettingsCard>

      <SettingsCard title="Disconnect" tone="destructive">
        <SettingsRow
          label="Disconnect bunq"
          description="Removes the API key, signing key and session from the keychain. bunq keeps the device registration on their side; revoke the key in the bunq app to fully cut access."
        >
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Checkbox
              checked={wipeData}
              onCheckedChange={(checked) => setWipeData(checked === true)}
            />
            Also delete synced data
          </label>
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
                    ? ' Synced accounts and transactions on this computer will also be deleted.'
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
