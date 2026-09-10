import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/format'

export function UpdatesSection({ version }: { version: string }): React.JSX.Element {
  const check = useMutation({ mutationFn: () => window.openbunq.app.checkForUpdates() })
  const result = check.data
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium">Updates</h2>
      <p className="text-sm text-muted-foreground">
        open-bunq {version}. Updates are fetched from GitHub Releases only when you ask.
      </p>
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
        <span className="text-xs text-muted-foreground">
          {result?.status === 'up-to-date' ? 'You are on the latest version.' : null}
          {result?.status === 'disabled' ? `Not available: ${result.reason}.` : null}
          {result?.status === 'error' ? result.message : null}
          {check.error ? errorMessage(check.error) : null}
        </span>
      </div>
    </section>
  )
}
