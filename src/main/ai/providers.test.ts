import { is } from '@electron-toolkit/utils'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteAllSecrets, setSecret } from '../keychain'
import { setSetting } from '../settings'
import { resetDb, teardownDb } from '../__tests__/helpers'
import {
  hasStoredKey,
  listSelectedModels,
  modelConfig,
  parseOllamaUrl,
  providerInfo,
  providerKey,
  providerModel,
  resolveModel,
  selectedProvider
} from './providers'

const openaiKey = 'sk-openai-test-key-123456789'
const anthropicKey = 'sk-ant-test-key-123456789'
const originalFetch = globalThis.fetch
beforeEach(() => {
  resetDb()
  deleteAllSecrets()
  vi.stubEnv('OPENAI_API_KEY', '')
  vi.stubEnv('ANTHROPIC_API_KEY', '')
})
afterEach(() => {
  is.dev = true
  globalThis.fetch = originalFetch
  vi.unstubAllEnvs()
  deleteAllSecrets()
})
afterAll(() => teardownDb())

const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 })

describe('parseOllamaUrl', () => {
  it('accepts loopback addresses and normalises to the origin', () => {
    expect(parseOllamaUrl(' http://localhost:11434/ ')).toBe('http://localhost:11434')
    expect(parseOllamaUrl('http://127.0.0.1:9000/v1')).toBe('http://127.0.0.1:9000')
    expect(parseOllamaUrl('http://[::1]:11434')).toBe('http://[::1]:11434')
  })

  it('refuses anything that is not on this computer', () => {
    expect(() => parseOllamaUrl('http://192.168.1.10:11434')).toThrow(/this computer/)
    expect(() => parseOllamaUrl('https://ollama.example.com')).toThrow(/this computer/)
    expect(() => parseOllamaUrl('ftp://localhost')).toThrow(/http/)
    expect(() => parseOllamaUrl('not a url')).toThrow(/like http/)
  })
})

describe('provider choice', () => {
  it('defaults new setups to OpenAI with Luna for both tasks', () => {
    expect(selectedProvider()).toBe('openai')
    expect(providerModel('openai', 'chat')).toBe('gpt-5.6-luna')
    expect(providerModel('openai', 'categorization')).toBe('gpt-5.6-luna')
  })

  it('keeps installs from before the provider choice on what they used', () => {
    setSecret('ai.apiKey', anthropicKey)
    expect(selectedProvider()).toBe('anthropic')
    expect(providerModel('anthropic', 'chat')).toBe('claude-opus-5')
    expect(providerModel('anthropic', 'categorization')).toBe('claude-haiku-4-5')

    setSetting('ai.model', 'claude-sonnet-5')
    setSetting('ai.categorizationModel', 'gpt-5.6-luna')
    setSecret('ai.openai.apiKey', openaiKey)
    // The chat model decides the provider; a categorization model from another provider is
    // ignored rather than silently routed elsewhere.
    expect(selectedProvider()).toBe('anthropic')
    expect(providerModel('anthropic', 'chat')).toBe('claude-sonnet-5')
    expect(providerModel('anthropic', 'categorization')).toBe('claude-haiku-4-5')
    expect(providerKey('anthropic')).toBe(anthropicKey)
    expect(providerKey('openai')).toBe(openaiKey)

    setSetting('ai.provider', 'openai')
    expect(selectedProvider()).toBe('openai')
    expect(providerModel('openai', 'categorization')).toBe('gpt-5.6-luna')
  })

  it('stores chat and categorization models per provider', () => {
    setSetting('ai.model.anthropic', 'claude-sonnet-5')
    setSetting('ai.categorizationModel.anthropic', 'claude-haiku-4-5')
    setSetting('ai.model.openrouter', 'lab/model')
    expect(providerModel('anthropic', 'chat')).toBe('claude-sonnet-5')
    expect(providerModel('anthropic', 'categorization')).toBe('claude-haiku-4-5')
    // Without its own categorization model a provider categorizes with its chat model.
    expect(providerModel('openrouter', 'categorization')).toBe('lab/model')
  })

  it('reports each provider without exposing keys, with Ollama needing no key', () => {
    setSecret('ai.key.openai', openaiKey)
    const info = Object.fromEntries(providerInfo().map((p) => [p.id, p]))
    expect(info.openai).toMatchObject({ hasKey: true, needsKey: true, model: 'gpt-5.6-luna' })
    expect(info.google).toMatchObject({ hasKey: false, model: null })
    expect(info.ollama).toMatchObject({ hasKey: true, needsKey: false, local: true })
    expect(info.anthropic.model).toBe('claude-opus-5')
    expect(JSON.stringify(info)).not.toContain(openaiKey)
  })

  it('uses environment keys only in development, with stored keys taking precedence', () => {
    vi.stubEnv('OPENAI_API_KEY', openaiKey)
    vi.stubEnv('ANTHROPIC_API_KEY', anthropicKey)
    expect(providerKey('openai')).toBe(openaiKey)
    expect(hasStoredKey('openai')).toBe(false)
    setSecret('ai.key.openai', 'sk-stored-key-1234567890')
    expect(providerKey('openai')).toBe('sk-stored-key-1234567890')
    is.dev = false
    expect(providerKey('anthropic')).toBeNull()
    expect(providerKey('openai')).toBe('sk-stored-key-1234567890')
  })
})

describe('resolveModel', () => {
  it('explains what blocks a task', () => {
    expect(resolveModel('chat')).toMatchObject({ ok: false, reason: 'no-key' })
    expect(() => modelConfig('chat')).toThrow('Add an OpenAI API key')

    setSecret('ai.key.openai', openaiKey)
    expect(resolveModel('chat')).toMatchObject({
      ok: true,
      provider: 'openai',
      modelId: 'gpt-5.6-luna'
    })

    setSetting('ai.provider', 'ollama')
    expect(resolveModel('categorization')).toMatchObject({ ok: false, reason: 'no-model' })
    setSetting('ai.model.ollama', 'qwen3:8b')
    setSetting('ai.localOnly', 'true')
    expect(resolveModel('chat')).toMatchObject({ ok: true, provider: 'ollama' })
    expect(resolveModel('categorization')).toMatchObject({ ok: true, modelId: 'qwen3:8b' })

    setSetting('ai.provider', 'openai')
    expect(resolveModel('chat')).toMatchObject({ ok: false, reason: 'local-only' })
    expect(resolveModel('categorization')).toMatchObject({ ok: false, reason: 'local-only' })
  })

  it('keeps conversations out of OpenAI storage and reasons less for categorization', () => {
    setSecret('ai.key.openai', openaiKey)
    const luna = modelConfig('categorization')
    expect(luna.model).toMatchObject({ provider: 'openai.responses', modelId: 'gpt-5.6-luna' })
    expect(luna.providerOptions).toEqual({ openai: { store: false, reasoningEffort: 'low' } })
    expect(modelConfig('chat').providerOptions).toEqual({
      openai: { store: false, reasoningEffort: 'medium' }
    })
  })

  it('asks Claude for visible reasoning in chat only, and never on Haiku', () => {
    setSetting('ai.provider', 'anthropic')
    setSecret('ai.key.anthropic', anthropicKey)
    expect(modelConfig('chat').model).toMatchObject({
      provider: 'anthropic.messages',
      modelId: 'claude-opus-5'
    })
    expect(modelConfig('chat').providerOptions).toEqual({
      anthropic: { thinking: { type: 'adaptive', display: 'summarized' } }
    })
    expect(modelConfig('categorization').providerOptions).toEqual({})
    setSetting('ai.model.anthropic', 'claude-haiku-4-5')
    expect(modelConfig('chat').providerOptions).toEqual({})
  })
})

describe('live model lists', () => {
  it('keeps only OpenAI chat models', async () => {
    setSetting('ai.provider', 'openai')
    setSecret('ai.key.openai', 'sk-openai-key-0000000000000')
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () =>
      json({
        data: [
          { id: 'gpt-5' },
          { id: 'text-embedding-3-large' },
          { id: 'o4-mini' },
          { id: 'gpt-realtime' },
          { id: 'dall-e-3' },
          { id: 'whisper-1' }
        ]
      })
    )
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch
    expect((await listSelectedModels()).map((m) => m.id)).toEqual(['gpt-5', 'o4-mini'])
    expect(fetch.mock.calls[0][0]).toBe('https://api.openai.com/v1/models')
  })

  it('keeps Gemini models that generate content and strips the models/ prefix', async () => {
    setSetting('ai.provider', 'google')
    setSecret('ai.key.google', 'AIza-google-key-00000000000')
    globalThis.fetch = vi.fn(async () =>
      json({
        models: [
          {
            name: 'models/gemini-3-pro',
            displayName: 'Gemini 3 Pro',
            supportedGenerationMethods: ['generateContent']
          },
          { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/gemini-embedding', supportedGenerationMethods: ['embedContent'] }
        ]
      })
    ) as unknown as typeof globalThis.fetch
    expect(await listSelectedModels()).toEqual([
      { id: 'gemini-3-pro', name: 'Gemini 3 Pro', note: 'gemini-3-pro' }
    ])
  })

  it('keeps only OpenRouter models that can call tools', async () => {
    setSetting('ai.provider', 'openrouter')
    setSecret('ai.key.openrouter', 'sk-or-key-000000000000000000')
    globalThis.fetch = vi.fn(async () =>
      json({
        data: [
          {
            id: 'lab/tools-model',
            name: 'Tools Model',
            supported_parameters: ['tools', 'temperature']
          },
          { id: 'lab/plain-model', name: 'Plain Model', supported_parameters: ['temperature'] }
        ]
      })
    ) as unknown as typeof globalThis.fetch
    expect((await listSelectedModels()).map((m) => m.id)).toEqual(['lab/tools-model'])
  })

  it('lists local Ollama models from the configured URL', async () => {
    setSetting('ai.provider', 'ollama')
    setSetting('ai.ollamaUrl', 'http://127.0.0.1:9999')
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () =>
      json({ models: [{ name: 'qwen3:8b' }, { name: 'llama3.3' }] })
    )
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch
    expect((await listSelectedModels()).map((m) => m.id)).toEqual(['llama3.3', 'qwen3:8b'])
    expect(fetch.mock.calls[0][0]).toBe('http://127.0.0.1:9999/api/tags')
  })

  it('needs a key before listing a cloud provider, and reports a rejected key', async () => {
    vi.stubEnv('OPENAI_API_KEY', '')
    setSetting('ai.provider', 'openai')
    await expect(listSelectedModels()).rejects.toThrow(/Add an OpenAI API key first/)
    setSecret('ai.key.openai', 'sk-bad-key-0000000000000000')
    globalThis.fetch = vi.fn(
      async () => new Response('', { status: 401 })
    ) as unknown as typeof globalThis.fetch
    await expect(listSelectedModels()).rejects.toThrow(/rejected the API key/)
  })
})
