import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { errorMessage } from '@/lib/format'

const key = ['ai-status'] as const
const catKey = ['categorization'] as const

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

  const cat = useQuery({
    queryKey: catKey,
    queryFn: () => window.openbunq.categories.status(),
    refetchInterval: 5000
  })
  const setAuto = useMutation({
    mutationFn: (on: boolean) =>
      window.openbunq.settings.set('ai.autoCategorize', on ? 'true' : 'false'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: catKey })
  })
  const runAi = useMutation({
    mutationFn: () => window.openbunq.categories.runAi(),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: catKey })
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['analysis'] })
    }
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

        <div className="space-y-2 border-t pt-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="auto-categorize">Categorise with AI after each sync</Label>
              <p className="text-xs text-muted-foreground">
                Sends only counterparty names (never amounts, dates or IBANs) to Claude Haiku 4.5 in
                batches. Keyword rules run first and your own edits always win.
              </p>
            </div>
            <Switch
              id="auto-categorize"
              checked={cat.data?.autoCategorize ?? true}
              onCheckedChange={(on) => setAuto.mutate(on)}
            />
          </div>
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              onClick={() => runAi.mutate()}
              disabled={runAi.isPending || cat.data?.running || !data?.hasKey || data?.localOnly}
            >
              {runAi.isPending || cat.data?.running ? 'Categorising…' : 'Categorise now'}
            </Button>
            <span className="text-xs text-muted-foreground tabular-nums">
              {cat.data
                ? `${cat.data.uncategorized.toLocaleString('nl-NL')} of ${cat.data.total.toLocaleString('nl-NL')} counterparties still uncategorised`
                : ''}
            </span>
          </div>
          {runAi.data?.skipped ? (
            <p className="text-xs text-muted-foreground">Skipped: {runAi.data.skipped}.</p>
          ) : null}
          {runAi.error ? (
            <p className="text-sm text-destructive">{errorMessage(runAi.error)}</p>
          ) : null}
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
