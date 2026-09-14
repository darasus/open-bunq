import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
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
      <CardContent>
        <FieldGroup className="gap-5">
          <Field orientation="horizontal">
            <FieldLabel htmlFor="local-only">
              Local-only mode
              <FieldDescription>
                Turns off every AI call. The dashboard keeps working.
              </FieldDescription>
            </FieldLabel>
            <Switch
              id="local-only"
              checked={data?.localOnly ?? false}
              onCheckedChange={(on) => setLocalOnly.mutate(on)}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="anthropic-key">Anthropic API key</FieldLabel>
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
            {error ? <FieldError>{error}</FieldError> : null}
            <FieldDescription>
              Get one at console.anthropic.com. Usage is billed to your own account.
            </FieldDescription>
          </Field>

          <Field>
            <Field orientation="horizontal">
              <FieldLabel htmlFor="auto-categorize">
                Categorise with AI after each sync
                <FieldDescription>
                  Sends only counterparty names (never amounts, dates or IBANs) to Claude Haiku 4.5
                  in batches. Keyword rules run first and your own edits always win.
                </FieldDescription>
              </FieldLabel>
              <Switch
                id="auto-categorize"
                checked={cat.data?.autoCategorize ?? true}
                onCheckedChange={(on) => setAuto.mutate(on)}
              />
            </Field>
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
              <Alert variant="destructive">
                <AlertDescription>{errorMessage(runAi.error)}</AlertDescription>
              </Alert>
            ) : null}
          </Field>

          <Field>
            <FieldLabel>Model</FieldLabel>
            <ToggleGroup
              type="single"
              value={data?.model}
              onValueChange={(value) => {
                if (value) setModel.mutate(value)
              }}
              variant="outline"
              size="sm"
              spacing={2}
            >
              {data?.models.map((m) => (
                <ToggleGroupItem key={m.id} value={m.id} title={m.note}>
                  {m.name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}
