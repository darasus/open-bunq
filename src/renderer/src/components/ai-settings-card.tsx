import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { errorMessage } from '@/lib/format'

const key = ['ai-status'] as const

export function AiSettingsCard(): React.JSX.Element {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: key, queryFn: () => window.openbunq.ai.getStatus() })
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const refresh = (): Promise<void> => queryClient.invalidateQueries({ queryKey: key })

  const setKey = useMutation({
    mutationFn: () => window.openbunq.ai.setKey(draft),
    onSuccess: () => {
      setDraft('')
      setError(null)
      void refresh()
    },
    onError: (e) => setError(errorMessage(e))
  })
  const clearKey = useMutation({
    mutationFn: () => window.openbunq.ai.clearKey(),
    onSuccess: refresh
  })
  const setModel = useMutation({
    mutationFn: (model: string) => window.openbunq.settings.set('ai.model', model),
    onSuccess: refresh
  })
  const setLocalOnly = useMutation({
    mutationFn: (on: boolean) =>
      window.openbunq.settings.set('ai.localOnly', on ? 'true' : 'false'),
    onSuccess: refresh
  })

  const data = status.data

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI chat</CardTitle>
        <CardDescription>
          Bring your own Anthropic key. It is stored in the OS keychain and used only to talk to
          Anthropic directly from this app. There is no open-bunq server in between.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label htmlFor="local-only">Local-only mode</Label>
            <p className="text-xs text-muted-foreground">
              Turns off every AI call. The dashboard keeps working.
            </p>
          </div>
          <Switch
            id="local-only"
            checked={data?.localOnly ?? false}
            onCheckedChange={(on) => setLocalOnly.mutate(on)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="anthropic-key">Anthropic API key</Label>
          {data?.hasKey ? (
            <div className="flex items-center gap-2">
              <code className="rounded-md bg-muted px-3 py-2 text-xs">sk-ant-••••••••••••</code>
              <Button size="sm" variant="outline" onClick={() => clearKey.mutate()}>
                Remove
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Input
                id="anthropic-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="sk-ant-…"
                className="select-text font-mono"
              />
              <Button
                size="sm"
                onClick={() => setKey.mutate()}
                disabled={draft.trim().length === 0}
              >
                Save
              </Button>
            </div>
          )}
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <p className="text-xs text-muted-foreground">
            Get one at console.anthropic.com. Usage is billed to your own account.
          </p>
        </div>

        <div className="space-y-2">
          <Label>Model</Label>
          <div className="flex flex-wrap gap-2">
            {data?.models.map((m) => (
              <Button
                key={m.id}
                type="button"
                size="sm"
                variant={data.model === m.id ? 'default' : 'outline'}
                onClick={() => setModel.mutate(m.id)}
                title={m.note}
              >
                {m.name}
              </Button>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
