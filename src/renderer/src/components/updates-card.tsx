import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { errorMessage } from '@/lib/format'

export function UpdatesSection({ version }: { version: string }): React.JSX.Element {
  const check = useMutation({ mutationFn: () => window.openbunq.app.checkForUpdates() })
  const result = check.data
  return (
    <Card>
      <CardHeader>
        <CardTitle>Updates</CardTitle>
        <CardDescription>
          open-bunq {version || '…'}. Updates are fetched from GitHub Releases only when you ask.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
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
        </div>
        {result?.status === 'up-to-date' ? (
          <p className="text-xs text-muted-foreground">You are on the latest version.</p>
        ) : null}
        {result?.status === 'disabled' ? (
          <p className="text-xs text-muted-foreground">Not available: {result.reason}.</p>
        ) : null}
        {result?.status === 'error' || check.error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {result?.status === 'error' ? result.message : errorMessage(check.error)}
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}
