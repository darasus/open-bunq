import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { is } from '@electron-toolkit/utils'
import type { streamText } from 'ai'
import type { AiModel, AiProvider, AiStatus } from '../../shared/ipc'
import { deleteSecret, getSecret, setSecret, type SecretKey } from '../keychain'
import { getSetting, setSetting } from '../settings'

export const MODELS: AiModel[] = [
  {
    id: 'gpt-5.6-luna',
    provider: 'openai',
    name: 'GPT-5.6 Luna',
    note: 'Fast, low-cost analysis and categorization'
  },
  { id: 'claude-opus-5', provider: 'anthropic', name: 'Claude Opus 5', note: 'Best reasoning' },
  {
    id: 'claude-sonnet-5',
    provider: 'anthropic',
    name: 'Claude Sonnet 5',
    note: 'Fast and capable'
  },
  {
    id: 'claude-haiku-4-5',
    provider: 'anthropic',
    name: 'Claude Haiku 4.5',
    note: 'Low-cost categorization'
  }
]

const SECRET_KEYS: Record<AiProvider, SecretKey> = {
  // Keep the original key location so existing Claude users need no migration.
  anthropic: 'ai.apiKey',
  openai: 'ai.openai.apiKey'
}
export const PROVIDER_NAMES: Record<AiProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic'
}
export type AiTask = 'chat' | 'categorization'

export function assertProvider(provider: unknown): asserts provider is AiProvider {
  if (provider !== 'openai' && provider !== 'anthropic') throw new Error('Unknown AI provider')
}

export function getProviderKey(provider: AiProvider): string | null {
  const stored = getSecret(SECRET_KEYS[provider])
  if (stored) return stored
  // Environment keys are a development convenience only, never used by packaged builds.
  if (!is.dev) return null
  return (
    (provider === 'openai' ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY) || null
  )
}

export function setProviderKey(provider: unknown, key: unknown): void {
  assertProvider(provider)
  if (typeof key !== 'string' || key.trim().length < 20)
    throw new Error('That does not look like an API key')
  setSecret(SECRET_KEYS[provider], key.trim())
}

export function clearProviderKey(provider: unknown): void {
  assertProvider(provider)
  deleteSecret(SECRET_KEYS[provider])
}

export function findModel(id: string): AiModel {
  const model = MODELS.find((entry) => entry.id === id)
  if (!model) throw new Error('Unknown AI model. Choose a model in Settings.')
  return model
}

export function selectedModel(task: AiTask): AiModel {
  let chat = getSetting('ai.model')
  let categorization = getSetting('ai.categorizationModel')
  if (!chat || !categorization) {
    // Resolve both defaults once, before adding/removing keys or changing one selector.
    // Existing Anthropic installations keep their defaults; new setups start with Luna.
    const legacy = getProviderKey('anthropic') !== null || chat?.startsWith('claude-')
    if (!chat) {
      chat = legacy ? 'claude-opus-5' : 'gpt-5.6-luna'
      setSetting('ai.model', chat)
    }
    if (!categorization) {
      categorization = legacy ? 'claude-haiku-4-5' : 'gpt-5.6-luna'
      setSetting('ai.categorizationModel', categorization)
    }
  }
  return findModel(task === 'chat' ? chat : categorization)
}

export function getAiStatus(): AiStatus {
  const chat = selectedModel('chat')
  const categorization = selectedModel('categorization')
  const providers = (['openai', 'anthropic'] as const).map((id) => ({
    id,
    name: PROVIDER_NAMES[id],
    hasKey: getProviderKey(id) !== null,
    hasStoredKey: getSecret(SECRET_KEYS[id]) !== null
  }))
  return {
    hasKey: providers.some((p) => p.id === chat.provider && p.hasKey),
    categorizationHasKey: providers.some((p) => p.id === categorization.provider && p.hasKey),
    model: chat.id,
    categorizationModel: categorization.id,
    localOnly: getSetting('ai.localOnly') === 'true',
    models: MODELS,
    providers
  }
}

/** Both tasks share credential routing and privacy settings; only reasoning effort differs. */
export function modelConfig(
  task: AiTask
): Pick<Parameters<typeof streamText>[0], 'model' | 'providerOptions'> {
  if (getSetting('ai.localOnly') === 'true')
    throw new Error('Local-only mode is on. Turn it off in Settings to use AI.')
  const selected = selectedModel(task)
  const apiKey = getProviderKey(selected.provider)
  if (!apiKey)
    throw new Error(`Add an ${PROVIDER_NAMES[selected.provider]} API key in Settings first.`)
  if (selected.provider === 'openai') {
    return {
      model: createOpenAI({ apiKey }).responses(selected.id),
      providerOptions: {
        openai: { store: false, reasoningEffort: task === 'chat' ? 'medium' : 'low' }
      }
    }
  }
  return {
    model: createAnthropic({ apiKey })(selected.id),
    providerOptions:
      task === 'chat' && !selected.id.startsWith('claude-haiku')
        ? { anthropic: { thinking: { type: 'adaptive', display: 'summarized' } } }
        : {}
  }
}
