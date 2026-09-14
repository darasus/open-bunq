import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import type { BunqEnvironment } from '@shared/ipc'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { errorMessage, formatDateTime } from '@/lib/format'
import {
  progressLabel,
  queryKeys,
  useBunqStatus,
  useSyncNow,
  useSyncProgress
} from '@/hooks/use-sync'

export function ConnectBunqCard(): React.JSX.Element {
  const status = useBunqStatus()
  if (status.isLoading || !status.data) {
    return (
      <Card className="h-40">
        <CardHeader>
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-64" />
        </CardHeader>
      </Card>
    )
  }
  return status.data.connected ? <ConnectedCard /> : <ConnectForm />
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
    <Card>
      <CardHeader>
        <CardTitle>Connect bunq</CardTitle>
        <CardDescription>
          Your API key is stored in the OS keychain and only ever sent to bunq. Get one in the bunq
          app under Profile → Security &amp; Preferences → Developers → API keys.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup className="gap-5">
          <Field>
            <FieldLabel>Environment</FieldLabel>
            <ToggleGroup
              type="single"
              value={environment}
              onValueChange={(value) => {
                if (value === 'production' || value === 'sandbox') setEnvironment(value)
              }}
              variant="outline"
              size="sm"
              spacing={2}
              disabled={busy}
            >
              <ToggleGroupItem value="production">My real account</ToggleGroupItem>
              <ToggleGroupItem value="sandbox">Sandbox</ToggleGroupItem>
            </ToggleGroup>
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
              placeholder={environment === 'sandbox' ? 'sandbox_…' : 'Paste your bunq API key'}
              disabled={busy}
              className="select-text font-mono"
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>

          <div className="flex items-center gap-2">
            <Button onClick={() => connect.mutate()} disabled={busy || apiKey.trim().length === 0}>
              {connect.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Connect
            </Button>
            {environment === 'sandbox' ? (
              <Button variant="outline" onClick={() => sandboxKey.mutate()} disabled={busy}>
                {sandboxKey.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Create sandbox key
              </Button>
            ) : null}
          </div>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

function ConnectedCard(): React.JSX.Element {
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
  const syncing =
    data?.syncing ||
    sync.isPending ||
    (progress !== null && progress.phase !== 'done' && progress.phase !== 'error')

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          bunq connected
          <Badge
            variant="outline"
            className={
              data?.environment === 'sandbox'
                ? 'border-warning/30 bg-warning/10 text-warning'
                : 'border-positive/30 bg-positive/10 text-positive'
            }
          >
            {data?.environment}
          </Badge>
        </CardTitle>
        <CardDescription>
          {data?.lastSyncedAt
            ? `Last synced ${formatDateTime(data.lastSyncedAt)}.`
            : 'Not synced yet.'}{' '}
          The app syncs on launch and every 15 minutes while open.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3">
          <Button size="sm" onClick={() => sync.mutate()} disabled={syncing}>
            {syncing ? <Loader2 className="size-4 animate-spin" /> : null}
            Sync now
          </Button>
          {data?.environment === 'sandbox' ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => topUp.mutate()}
              disabled={syncing || topUp.isPending}
            >
              {topUp.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Add €500 test money
            </Button>
          ) : null}
          {data?.environment === 'sandbox' && !label ? (
            <span className="text-xs text-muted-foreground">
              Test money can take a few seconds to land. Sync again if nothing shows.
            </span>
          ) : null}
          {label ? <span className="text-sm text-muted-foreground">{label}</span> : null}
        </div>

        {sync.error ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(sync.error)}</AlertDescription>
          </Alert>
        ) : null}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <div className="border-t border-border/60 pt-4">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={wipeData}
              onCheckedChange={(checked) => setWipeData(checked === true)}
            />
            Also delete synced accounts and transactions
          </label>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="destructive"
                size="sm"
                className="mt-3"
                disabled={syncing || disconnect.isPending}
              >
                Disconnect bunq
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
          <p className="mt-2 text-xs text-muted-foreground">
            Removes the API key, signing key and session from the keychain. bunq keeps the device
            registration on their side; revoke the key in the bunq app to fully cut access.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
