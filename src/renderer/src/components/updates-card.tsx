import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { SettingsGroup } from '@/components/section'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/format'

export function UpdatesSection({ version }: { version: string }): React.JSX.Element {
  const check = useMutation({ mutationFn: () => window.openbunq.app.checkForUpdates() })
  const result = check.data
  return (
    <SettingsGroup
      title="Updates"
      description={`open-bunq ${version || '…'}. Updates are fetched from GitHub Releases only when you ask.`}
    >
      <div className="flex items-center gap-3">
        <Button
          size="sm"
          variant="outline"
          onClick={() => check.mutate()}
          disabled={check.isPending}
        >
          {check.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
          Check for updates
        </Button>
        {result?.status === 'available' ? (
          <Button size="sm" onClick={() => window.openbunq.app.installUpdate()}>
            Restart to install {result.version}
          </Button>
        ) : null}
        {result?.status === 'up-to-date' ? (
          <span className="text-xs text-muted-foreground">You are on the latest version.</span>
        ) : null}
        {result?.status === 'disabled' ? (
          <span className="text-xs text-muted-foreground">Not available: {result.reason}.</span>
        ) : null}
      </div>
      {result?.status === 'error' || check.error ? (
        <Alert variant="destructive" className="mt-3">
          <AlertDescription>
            {result?.status === 'error' ? result.message : errorMessage(check.error)}
          </AlertDescription>
        </Alert>
      ) : null}
    </SettingsGroup>
  )
}
