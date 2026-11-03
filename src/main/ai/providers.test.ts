import { is } from '@electron-toolkit/utils'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { allowedHosts, assertAllowedUrl } from '../network'
import { getDb } from '../db'
import { setting } from '../db/schema'
import { deleteAllSecrets, getSecret, setSecret } from '../keychain'
import { setSetting } from '../settings'
import { resetDb, teardownDb } from '../__tests__/helpers'
import {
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
  vi.stubEnv('OPENAI_API_KEY', '')
  vi.stubEnv('ANTHROPIC_API_KEY', '')
  vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', '')
  vi.stubEnv('OPENROUTER_API_KEY', '')
})
afterEach(() => {
  is.dev = true
  globalThis.fetch = originalFetch
  vi.unstubAllEnvs()
})
afterAll(() => teardownDb())

const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 })

describe('selected provider and models', () => {
  it('defaults new setups to OpenAI with Luna for both tasks', () => {
    expect(selectedProvider()).toBe('openai')
    expect(providerModel('openai', 'chat')).toBe('gpt-5.6-luna')
    expect(providerModel('openai', 'categorization')).toBe('gpt-5.6-luna')
  })

  it('keeps existing Claude installs on Anthropic with their defaults', () => {
    setSecret('ai.apiKey', anthropicKey)
    expect(selectedProvider()).toBe('anthropic')
    expect(providerModel('anthropic', 'chat')).toBe('claude-opus-5')
    expect(providerModel('anthropic', 'categorization')).toBe('claude-haiku-4-5')
    expect(providerKey('anthropic')).toBe(anthropicKey)
  })

  it('reads models chosen before providers were selectable, for their own provider only', () => {
    setSetting('ai.model', 'claude-sonnet-5')
    setSetting('ai.categorizationModel', 'gpt-5.6-luna')
    expect(selectedProvider()).toBe('anthropic')
    expect(providerModel('anthropic', 'chat')).toBe('claude-sonnet-5')
    expect(providerModel('anthropic', 'categorization')).toBe('claude-haiku-4-5')
    expect(providerModel('openai', 'categorization')).toBe('gpt-5.6-luna')
    setSetting('ai.model.anthropic', 'claude-haiku-4-5')
    expect(providerModel('anthropic', 'chat')).toBe('claude-haiku-4-5')
  })

  it('follows an explicit provider choice over any legacy hint', () => {
    setSecret('ai.apiKey', anthropicKey)
    setSetting('ai.provider', 'google')
    expect(selectedProvider()).toBe('google')
    expect(providerModel('google', 'chat')).toBeNull()
  })

  it('reports each provider, with Ollama needing no key, without leaking secrets', () => {
    setSecret('ai.openai.apiKey', openaiKey)
    setSecret('ai.apiKey', anthropicKey)
    const info = Object.fromEntries(providerInfo().map((p) => [p.id, p]))
    expect(info.openai).toMatchObject({ hasKey: true, needsKey: true, model: 'gpt-5.6-luna' })
    expect(info.google).toMatchObject({ hasKey: false, model: null })
    expect(info.ollama).toMatchObject({ hasKey: true, needsKey: false, local: true })
    expect(info.anthropic.categorizationModel).toBe('claude-haiku-4-5')
    const text = JSON.stringify(providerInfo())
    expect(text).not.toContain(openaiKey)
    expect(text).not.toContain(anthropicKey)
    expect(getSecret('ai.openai.apiKey')).toBe(openaiKey)
    expect(getDb().select().from(setting).all()).toEqual([])
  })

  it('uses environment keys only in development, with stored keys taking precedence', () => {
    vi.stubEnv('OPENAI_API_KEY', openaiKey)
    expect(providerKey('openai')).toBe(openaiKey)
    setSecret('ai.openai.apiKey', 'sk-stored-key-1234567890')
    expect(providerKey('openai')).toBe('sk-stored-key-1234567890')
    is.dev = false
    expect(providerKey('anthropic')).toBeNull()
    expect(providerKey('openai')).toBe('sk-stored-key-1234567890')
    deleteAllSecrets()
    expect(providerKey('openai')).toBeNull()
  })
})

describe('resolveModel', () => {
  it('explains what blocks each task', () => {
    expect(resolveModel('chat')).toMatchObject({ ok: false, reason: 'no-key' })
    expect(() => modelConfig('chat')).toThrow('OpenAI API key')

    setSecret('ai.openai.apiKey', openaiKey)
    expect(resolveModel('chat')).toMatchObject({
      ok: true,
      provider: 'openai',
      modelId: 'gpt-5.6-luna'
    })

    setSetting('ai.provider', 'ollama')
    expect(resolveModel('chat')).toMatchObject({ ok: false, reason: 'no-model' })
    setSetting('ai.model.ollama', 'qwen3:8b')
    setSetting('ai.localOnly', 'true')
    expect(resolveModel('chat')).toMatchObject({ ok: true, provider: 'ollama' })
    expect(resolveModel('categorization')).toMatchObject({ ok: false, reason: 'no-model' })

    setSetting('ai.provider', 'openai')
    expect(resolveModel('chat')).toMatchObject({ ok: false, reason: 'local-only' })
    expect(() => modelConfig('categorization')).toThrow('Local-only mode')
  })

  it('gives Luna its OpenAI options and Claude its thinking options, never the other way round', () => {
    setSecret('ai.openai.apiKey', openaiKey)
    setSecret('ai.apiKey', anthropicKey)
    setSetting('ai.provider', 'openai')
    const luna = modelConfig('categorization')
    expect(luna.model).toMatchObject({ provider: 'openai.responses', modelId: 'gpt-5.6-luna' })
    expect(luna.providerOptions).toEqual({ openai: { store: false, reasoningEffort: 'low' } })
    expect(modelConfig('chat').providerOptions).toEqual({
      openai: { store: false, reasoningEffort: 'medium' }
    })
    // A non-reasoning model gets no effort parameter, which OpenAI would reject.
    setSetting('ai.model.openai', 'gpt-4.1')
    expect(modelConfig('chat').providerOptions).toEqual({ openai: { store: false } })

    setSetting('ai.provider', 'anthropic')
    expect(modelConfig('chat').model).toMatchObject({
      provider: 'anthropic.messages',
      modelId: 'claude-opus-5'
    })
    expect(modelConfig('chat').providerOptions).toEqual({
      anthropic: { thinking: { type: 'adaptive', display: 'summarized' } }
    })
    expect(modelConfig('categorization').providerOptions).toEqual({})
  })
})

describe('network allow-list per provider', () => {
  it('only lets the selected cloud provider through', () => {
    expect(() => assertAllowedUrl('https://api.openai.com/v1/responses')).not.toThrow()
    expect(() => assertAllowedUrl('https://api.anthropic.com/v1/messages')).toThrow(
      /not the selected AI provider/
    )

    setSetting('ai.provider', 'anthropic')
    expect(() => assertAllowedUrl('https://api.anthropic.com/v1/messages')).not.toThrow()
    expect(() => assertAllowedUrl('https://api.openai.com/v1/responses')).toThrow(
      /not the selected AI provider/
    )
    expect(allowedHosts()).toContain('api.anthropic.com')
    expect(allowedHosts()).not.toContain('api.openai.com')
  })

  it('blocks cloud providers in local-only mode', () => {
    setSetting('ai.provider', 'google')
    setSetting('ai.localOnly', 'true')
    expect(() =>
      assertAllowedUrl('https://generativelanguage.googleapis.com/v1beta/models')
    ).toThrow(/local-only/)
  })

  it('allows only the configured local Ollama origin, even in local-only mode', () => {
    expect(() => assertAllowedUrl('http://localhost:11434/api/tags')).toThrow(/only https/)

    setSetting('ai.provider', 'ollama')
    setSetting('ai.localOnly', 'true')
    expect(() => assertAllowedUrl('http://localhost:11434/v1/chat/completions')).not.toThrow()
    expect(() => assertAllowedUrl('http://localhost:8080/')).toThrow(/only https/)
    expect(() => assertAllowedUrl('https://api.openai.com/v1/responses')).toThrow(
      /not the selected AI provider/
    )
    expect(allowedHosts()).toContain('http://localhost:11434')
  })
})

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

describe('live model lists', () => {
  it('keeps only OpenAI chat models', async () => {
    setSecret('ai.openai.apiKey', openaiKey)
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () =>
      json({
        data: [
          { id: 'gpt-5.6-luna' },
          { id: 'text-embedding-3-large' },
          { id: 'o4-mini' },
          { id: 'gpt-realtime' },
          { id: 'dall-e-3' },
          { id: 'whisper-1' }
        ]
      })
    )
    globalThis.fetch = fetch as unknown as typeof globalThis.fetch
    expect((await listSelectedModels()).map((m) => m.id)).toEqual(['gpt-5.6-luna', 'o4-mini'])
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
    await expect(listSelectedModels()).rejects.toThrow(/Add an OpenAI API key first/)
    setSecret('ai.openai.apiKey', 'sk-bad-key-0000000000000000')
    globalThis.fetch = vi.fn(
      async () => new Response('', { status: 401 })
    ) as unknown as typeof globalThis.fetch
    await expect(listSelectedModels()).rejects.toThrow(/rejected the API key/)
  })
})
