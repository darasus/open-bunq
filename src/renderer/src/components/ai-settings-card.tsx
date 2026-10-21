import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Cpu } from 'lucide-react'
import type { AiBlockedReason, AiProviderId, AiProviderInfo, AiStatus } from '@shared/ipc'
import { ModelPicker } from '@/components/model-picker'
import { SettingsCard, SettingsHeader, SettingsRow } from '@/components/settings'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { errorMessage } from '@/lib/format'
import { cn } from '@/lib/utils'

const key = ['ai-status'] as const
const catKey = ['categorization'] as const

export function AiSettingsCard(): React.JSX.Element {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: key, queryFn: () => window.openbunq.ai.getStatus() })
  const refresh = (): Promise<void> => queryClient.invalidateQueries({ queryKey: key })

  const setProvider = useMutation({
    mutationFn: (provider: AiProviderId) => window.openbunq.ai.setProvider(provider),
    onSuccess: refresh
  })
  const setLocalOnly = useMutation({
    mutationFn: (on: boolean) =>
      window.openbunq.settings.set('ai.localOnly', on ? 'true' : 'false'),
    onSuccess: refresh
  })

  const data = status.data
  const selected = data?.providers.find((p) => p.id === data.provider)

  return (
    <>
      <SettingsHeader
        title="AI"
        description="The chat and monthly briefs run their analysis on this computer and send only the results to the provider you pick, with your own key. Categorization sends counterparty names only. Every chat answer shows exactly what was sent."
      />

      <SettingsCard title="Provider" description="Only the provider you pick can be reached.">
        <div className="grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-5">
          {(data?.providers ?? []).map((p) => (
            <ProviderTile
              key={p.id}
              provider={p}
              active={p.id === data?.provider}
              blocked={Boolean(data?.localOnly && !p.local)}
              onSelect={() => setProvider.mutate(p.id)}
            />
          ))}
        </div>
      </SettingsCard>

      {data && selected ? (
        <ProviderSettings key={selected.id} status={data} provider={selected} onChange={refresh} />
      ) : null}

      <CategorizationCard status={data} />

      <SettingsCard title="Privacy">
        <SettingsRow
          label="Local-only mode"
          htmlFor="local-only"
          description={
            data?.localOnly
              ? 'On: cloud providers are blocked. Ollama keeps working because it never leaves this computer.'
              : 'Blocks every cloud AI call. The overview keeps working, and so does Ollama.'
          }
        >
          <Switch
            id="local-only"
            checked={data?.localOnly ?? false}
            onCheckedChange={(on) => setLocalOnly.mutate(on)}
          />
        </SettingsRow>
      </SettingsCard>
    </>
  )
}

function ProviderTile({
  provider,
  active,
  blocked,
  onSelect
}: {
  provider: AiProviderInfo
  active: boolean
  blocked: boolean
  onSelect: () => void
}): React.JSX.Element {
  const ready = provider.hasKey && provider.model && provider.categorizationModel
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onSelect}
      className={cn(
        'relative flex min-h-24 flex-col items-start gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors',
        active
          ? 'border-foreground/40 bg-accent'
          : 'border-border/60 hover:border-border hover:bg-accent/50'
      )}
    >
      <span className="flex w-full items-center gap-1.5 text-[13px] font-medium">
        {provider.local ? <Cpu className="size-3.5 text-positive" strokeWidth={1.75} /> : null}
        {provider.name}
        {active ? <Check className="ml-auto size-3.5" /> : null}
      </span>
      <span className="text-[11px] leading-snug text-muted-foreground">{provider.description}</span>
      <span
        className={cn(
          'mt-auto pt-1 text-[10.5px] font-medium',
          blocked ? 'text-warning' : ready ? 'text-positive' : 'text-muted-foreground/70'
        )}
      >
        {blocked
          ? 'Blocked by local-only'
          : ready
            ? 'Ready'
            : provider.needsKey && !provider.hasKey
              ? 'Needs a key'
              : 'Needs a model'}
      </span>
    </button>
  )
}

function ProviderSettings({
  status,
  provider,
  onChange
}: {
  status: AiStatus
  provider: AiProviderInfo
  onChange: () => Promise<void>
}): React.JSX.Element {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState('')
  const [url, setUrl] = useState(status.ollamaUrl)
  const [error, setError] = useState<string | null>(null)
  const reloadModels = (): Promise<void> =>
    queryClient.invalidateQueries({ queryKey: ['ai-models', provider.id] })

  const setKey = useMutation({
    mutationFn: () => window.openbunq.ai.setKey({ provider: provider.id, key: draft }),
    onSuccess: async () => {
      setDraft('')
      setError(null)
      await onChange()
      await reloadModels()
    },
    onError: (e) => setError(errorMessage(e))
  })
  const clearKey = useMutation({
    mutationFn: () => window.openbunq.ai.clearKey(provider.id),
    onSuccess: onChange
  })
  const setChatModel = useMutation({
    mutationFn: (model: string) =>
      window.openbunq.ai.setModel({ provider: provider.id, task: 'chat', model }),
    onSuccess: onChange,
    onError: (e) => setError(errorMessage(e))
  })
  const setCategorizationModel = useMutation({
    mutationFn: (model: string) =>
      window.openbunq.ai.setModel({ provider: provider.id, task: 'categorization', model }),
    onSuccess: onChange,
    onError: (e) => setError(errorMessage(e))
  })
  const saveUrl = useMutation({
    mutationFn: () => window.openbunq.ai.setOllamaUrl(url),
    onSuccess: async () => {
      setError(null)
      await onChange()
      await reloadModels()
    },
    onError: (e) => setError(errorMessage(e))
  })

  const openKeyPage = (): void => {
    if (provider.keyUrl) void window.openbunq.app.openExternal(provider.keyUrl)
  }
  const note = (model: string | null, fallback: string): string =>
    model ? (provider.suggested.find((m) => m.id === model)?.note ?? fallback) : fallback

  return (
    <SettingsCard title={provider.name}>
      {provider.needsKey ? (
        <SettingsRow
          label="API key"
          htmlFor={provider.hasKey ? undefined : 'ai-key'}
          description={
            error ? (
              <span className="text-destructive">{error}</span>
            ) : provider.hasKey ? (
              `Stored in the OS keychain. Usage is billed to your own ${provider.name} account.`
            ) : (
              <>
                Create one at{' '}
                <button
                  type="button"
                  onClick={openKeyPage}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  {provider.keyUrl?.replace(/^https:\/\//, '')}
                </button>
                . It stays in the OS keychain.
              </>
            )
          }
        >
          {provider.hasKey ? (
            <>
              <code className="rounded-md border border-border/60 bg-muted/50 px-2.5 py-1.5 font-mono text-xs text-muted-foreground">
                {provider.keyPlaceholder.replace('…', '')}••••••••••
              </code>
              <Button size="sm" variant="outline" onClick={() => clearKey.mutate()}>
                Remove
              </Button>
            </>
          ) : (
            <>
              <Input
                id="ai-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && draft.trim()) setKey.mutate()
                }}
                placeholder={provider.keyPlaceholder}
                className="w-72 select-text font-mono"
              />
              <Button size="sm" onClick={() => setKey.mutate()} disabled={!draft.trim()}>
                Save
              </Button>
            </>
          )}
        </SettingsRow>
      ) : (
        <SettingsRow
          label="Server"
          htmlFor="ollama-url"
          description={
            error ? (
              <span className="text-destructive">{error}</span>
            ) : (
              <>
                Install{' '}
                <button
                  type="button"
                  onClick={openKeyPage}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Ollama
                </button>{' '}
                and pull a model that supports tool calling. Must be on this computer.
              </>
            )
          }
        >
          <Input
            id="ollama-url"
            spellCheck={false}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveUrl.mutate()
            }}
            className="w-60 select-text font-mono"
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => saveUrl.mutate()}
            disabled={url.trim() === status.ollamaUrl}
          >
            Save
          </Button>
        </SettingsRow>
      )}
      <SettingsRow
        label="Chat & analysis model"
        description={note(
          provider.model,
          provider.model
            ? 'Answers in the chat and writes monthly briefs. Tool results are shown in the chat.'
            : provider.local
              ? 'Pick one of the models installed in Ollama.'
              : 'Pick a model. The list loads from your account.'
        )}
      >
        <ModelPicker
          provider={`${provider.id}:chat`}
          value={provider.model}
          suggested={provider.suggested}
          enabled={provider.hasKey}
          onChange={(model) => setChatModel.mutate(model)}
        />
      </SettingsRow>
      <SettingsRow
        label="Categorization model"
        description={note(
          provider.categorizationModel,
          'Sees counterparty names only, never amounts, dates or IBANs. A small, cheap model is enough.'
        )}
      >
        <ModelPicker
          provider={`${provider.id}:categorization`}
          value={provider.categorizationModel}
          suggested={provider.suggested}
          enabled={provider.hasKey}
          onChange={(model) => setCategorizationModel.mutate(model)}
        />
      </SettingsRow>
    </SettingsCard>
  )
}

const BLOCKED_COPY: Record<NonNullable<AiBlockedReason>, string> = {
  'local-only': 'Blocked while local-only mode is on.',
  'no-key': 'Add an API key for the selected provider first.',
  'no-model': 'Pick a categorization model first.'
}

function CategorizationCard({ status }: { status: AiStatus | undefined }): React.JSX.Element {
  const queryClient = useQueryClient()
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
      void queryClient.invalidateQueries({ queryKey: ['category-review'] })
    }
  })
  const blocked = status?.categorizationBlocked ?? null
  const running = runAi.isPending || cat.data?.running === true
  const pending = cat.data
    ? `${cat.data.uncategorized.toLocaleString('nl-NL')} of ${cat.data.total.toLocaleString('nl-NL')} counterparties uncategorized.`
    : null

  return (
    <SettingsCard
      title="Categorization"
      description="Keyword rules run first and your own edits always win; the model only sees what the rules missed."
    >
      <SettingsRow
        label="Categorize after each sync"
        htmlFor="auto-categorize"
        description="Sends newly seen counterparty names to the categorization model as soon as a sync finishes."
      >
        <Switch
          id="auto-categorize"
          checked={cat.data?.autoCategorize ?? true}
          disabled={!cat.data || setAuto.isPending}
          onCheckedChange={(on) => setAuto.mutate(on)}
        />
      </SettingsRow>
      <SettingsRow
        label="Categorize now"
        description={
          runAi.error ? (
            <span className="text-destructive">{errorMessage(runAi.error)}</span>
          ) : runAi.data ? (
            runAi.data.skipped ? (
              `Skipped: ${runAi.data.skipped}.`
            ) : (
              `Categorized ${runAi.data.categorized} counterparties.`
            )
          ) : blocked ? (
            BLOCKED_COPY[blocked]
          ) : (
            pending
          )
        }
      >
        <Button
          size="sm"
          variant="outline"
          onClick={() => runAi.mutate()}
          disabled={running || blocked !== null}
        >
          {running ? 'Categorizing…' : 'Categorize now'}
        </Button>
      </SettingsRow>
    </SettingsCard>
  )
}
