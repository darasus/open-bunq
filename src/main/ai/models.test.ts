import { is } from '@electron-toolkit/utils'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDb, teardownDb } from '../__tests__/helpers'
import { deleteAllSecrets, getSecret, setSecret } from '../keychain'
import { getDb } from '../db'
import { setting } from '../db/schema'
import { setSetting } from '../settings'
import {
  clearProviderKey,
  findModel,
  getAiStatus,
  getProviderKey,
  modelConfig,
  selectedModel,
  setProviderKey
} from './models'

const openaiKey = 'sk-openai-test-key-123456789'
const anthropicKey = 'sk-ant-test-key-123456789'

beforeEach(() => {
  resetDb()
  deleteAllSecrets()
  vi.stubEnv('OPENAI_API_KEY', '')
  vi.stubEnv('ANTHROPIC_API_KEY', '')
})
afterEach(() => {
  is.dev = true
  vi.unstubAllEnvs()
  deleteAllSecrets()
})
afterAll(teardownDb)

describe('AI configuration', () => {
  it('defaults new setups to Luna and preserves existing Claude settings and credentials', () => {
    expect(selectedModel('chat').id).toBe('gpt-5.6-luna')
    expect(selectedModel('categorization').id).toBe('gpt-5.6-luna')
    resetDb() // An existing installation has a key before the first model lookup.
    setSecret('ai.apiKey', anthropicKey)
    expect(selectedModel('chat').id).toBe('claude-opus-5')
    expect(selectedModel('categorization').id).toBe('claude-haiku-4-5')
    setSetting('ai.model', 'claude-sonnet-5')
    setProviderKey('openai', openaiKey)
    expect(selectedModel('chat').id).toBe('claude-sonnet-5')
    expect(selectedModel('categorization').id).toBe('claude-haiku-4-5')
    expect(getProviderKey('anthropic')).toBe(anthropicKey)
  })

  it('keeps defaults independent when keys are added or one model is changed', () => {
    expect(selectedModel('chat').id).toBe('gpt-5.6-luna')
    setProviderKey('anthropic', anthropicKey)
    expect(selectedModel('chat').id).toBe('gpt-5.6-luna')
    setSetting('ai.model', 'claude-sonnet-5')
    expect(selectedModel('categorization').id).toBe('gpt-5.6-luna')
  })

  it('stores and removes each key independently without putting secrets in settings or status', () => {
    setProviderKey('openai', ` ${openaiKey} `)
    setProviderKey('anthropic', anthropicKey)
    expect(getSecret('ai.openai.apiKey')).toBe(openaiKey)
    expect(getSecret('ai.apiKey')).toBe(anthropicKey)
    expect(getDb().select().from(setting).all()).toEqual([])
    const status = JSON.stringify(getAiStatus())
    expect(status).not.toContain(openaiKey)
    expect(status).not.toContain(anthropicKey)
    clearProviderKey('openai')
    expect(getProviderKey('openai')).toBeNull()
    expect(getProviderKey('anthropic')).toBe(anthropicKey)
    deleteAllSecrets()
    expect(getProviderKey('anthropic')).toBeNull()
  })

  it('reports readiness for the selected task rather than any saved key', () => {
    setProviderKey('openai', openaiKey)
    setSetting('ai.model', 'claude-sonnet-5')
    setSetting('ai.categorizationModel', 'gpt-5.6-luna')
    expect(getAiStatus()).toMatchObject({ hasKey: false, categorizationHasKey: true })
    expect(() => modelConfig('chat')).toThrow('Anthropic API key')
    const luna = modelConfig('categorization')
    expect(luna.model).toMatchObject({ provider: 'openai.responses', modelId: 'gpt-5.6-luna' })
    expect(luna.providerOptions).toEqual({ openai: { store: false, reasoningEffort: 'low' } })
    setSetting('ai.model', 'gpt-5.6-luna')
    expect(modelConfig('chat').providerOptions).toEqual({
      openai: { store: false, reasoningEffort: 'medium' }
    })
  })

  it('keeps Anthropic options out of Luna calls and OpenAI options out of Claude calls', () => {
    setProviderKey('anthropic', anthropicKey)
    expect(modelConfig('chat').model).toMatchObject({
      provider: 'anthropic.messages',
      modelId: 'claude-opus-5'
    })
    expect(modelConfig('chat').providerOptions).toEqual({
      anthropic: { thinking: { type: 'adaptive', display: 'summarized' } }
    })
    expect(modelConfig('categorization').providerOptions).toEqual({})
  })

  it('uses environment keys only in development, with stored keys taking precedence', () => {
    vi.stubEnv('OPENAI_API_KEY', openaiKey)
    vi.stubEnv('ANTHROPIC_API_KEY', anthropicKey)
    expect(getProviderKey('openai')).toBe(openaiKey)
    expect(getProviderKey('anthropic')).toBe(anthropicKey)
    expect(getAiStatus().providers[0]).toMatchObject({ hasKey: true, hasStoredKey: false })
    setProviderKey('openai', 'sk-stored-key-1234567890')
    expect(getProviderKey('openai')).toBe('sk-stored-key-1234567890')
    is.dev = false
    expect(getProviderKey('anthropic')).toBeNull()
    expect(getProviderKey('openai')).toBe('sk-stored-key-1234567890')
  })

  it('rejects invalid providers, keys and models', () => {
    expect(() => setProviderKey('other', openaiKey)).toThrow('Unknown AI provider')
    expect(() => clearProviderKey('__proto__')).toThrow('Unknown AI provider')
    expect(() => setProviderKey('openai', 'short')).toThrow('API key')
    expect(() => findModel('arbitrary-model')).toThrow('Unknown AI model')
  })

  it.each(['gpt-5.6-luna', 'claude-haiku-4-5'])(
    'blocks both tasks in local-only mode with %s',
    (id) => {
      setProviderKey('openai', openaiKey)
      setProviderKey('anthropic', anthropicKey)
      setSetting('ai.model', id)
      setSetting('ai.categorizationModel', id)
      setSetting('ai.localOnly', 'true')
      expect(() => modelConfig('chat')).toThrow('Local-only mode')
      expect(() => modelConfig('categorization')).toThrow('Local-only mode')
    }
  )
})
