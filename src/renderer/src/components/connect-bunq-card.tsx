import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import type { BunqEnvironment } from '@shared/ipc'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { errorMessage, formatDateTime } from '@/lib/format'
import {
  progressLabel,
  queryKeys,
  useBunqStatus,
  useSyncNow,
  useSyncProgress
} from '@/hooks/use-sync'
import { cn } from '@/lib/utils'

export function ConnectBunqCard(): React.JSX.Element {
  const status = useBunqStatus()
  if (status.isLoading || !status.data) return <Card className="h-40 animate-pulse" />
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
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label>Environment</Label>
          <div className="flex gap-2">
            {(['production', 'sandbox'] as const).map((env) => (
              <Button
                key={env}
                type="button"
                size="sm"
                variant={environment === env ? 'default' : 'outline'}
                onClick={() => setEnvironment(env)}
                disabled={busy}
              >
                {env === 'production' ? 'My real account' : 'Sandbox'}
              </Button>
            ))}
          </div>
          {environment === 'sandbox' ? (
            <p className="text-xs text-muted-foreground">
              Sandbox uses a throwaway bunq test user with fake money. Nothing touches your real
              account.
            </p>
          ) : null}
        </div>

        <div className="space-y-2">
          <Label htmlFor="bunq-api-key">API key</Label>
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
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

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
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[11px] font-medium',
              data?.environment === 'sandbox'
                ? 'bg-warning/10 text-warning'
                : 'bg-positive/10 text-positive'
            )}
          >
            {data?.environment}
          </span>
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

        {sync.error ? <p className="text-sm text-destructive">{errorMessage(sync.error)}</p> : null}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <div className="border-t border-border/60 pt-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={wipeData}
              onChange={(e) => setWipeData(e.target.checked)}
            />
            Also delete synced accounts and transactions
          </label>
          <Button
            variant="destructive"
            size="sm"
            className="mt-3"
            onClick={() => disconnect.mutate()}
            disabled={syncing || disconnect.isPending}
          >
            Disconnect bunq
          </Button>
          <p className="mt-2 text-xs text-muted-foreground">
            Removes the API key, signing key and session from the keychain. bunq keeps the device
            registration on their side; revoke the key in the bunq app to fully cut access.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
