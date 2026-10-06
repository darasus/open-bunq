import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEvent } from '../../shared/ipc'
import { resetDb, seedAccount, seedTransaction, teardownDb } from '../__tests__/helpers'
import {
  aiCategorize,
  counterpartyCategory,
  ensureCounterparties,
  isCategorizing,
  setCounterpartyCategory
} from '../categories'
import { deleteAllSecrets, setSecret } from '../keychain'
import { createCategoryRule } from '../category-review'
import { setSetting } from '../settings'
import { streamChat } from './chat'

const openaiKey = 'sk-openai-test-key-123456789'
const anthropicKey = 'sk-ant-test-key-123456789'
const usage = { input_tokens: 10, output_tokens: 10, total_tokens: 20 }
const originalFetch = globalThis.fetch
const fetchMock = vi.fn<typeof fetch>()

function openaiObject(assignments: { name: string; category: string }[]): Response {
  return Response.json({
    id: 'resp_1',
    created_at: 1,
    model: 'gpt-5.6-luna',
    status: 'completed',
    output: [
      {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: JSON.stringify({ assignments }), annotations: [] }]
      }
    ],
    usage
  })
}
function anthropicObject(assignments: { name: string; category: string }[]): Response {
  return Response.json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-4-5',
    content: [{ type: 'text', text: JSON.stringify({ assignments }) }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 }
  })
}
function sse(events: unknown[]): Response {
  return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' }
  })
}
function openaiText(): Response {
  return sse([
    { type: 'response.created', response: { id: 'resp_2', created_at: 1, model: 'gpt-5.6-luna' } },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'msg_2' } },
    {
      type: 'response.output_text.delta',
      item_id: 'msg_2',
      output_index: 0,
      delta: 'Your balance is €123.'
    },
    { type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'msg_2' } },
    { type: 'response.completed', response: { usage } }
  ])
}

beforeEach(() => {
  resetDb()
  deleteAllSecrets()
  vi.stubEnv('OPENAI_API_KEY', '')
  vi.stubEnv('ANTHROPIC_API_KEY', '')
  setSecret('ai.key.openai', openaiKey)
  setSecret('ai.key.anthropic', anthropicKey)
  setSetting('ai.provider', 'openai')
  fetchMock.mockReset().mockRejectedValue(new Error('Unexpected provider request'))
  globalThis.fetch = fetchMock
  seedAccount({ id: 1, name: 'Daily', balanceCents: 12300 })
})
afterEach(() => {
  globalThis.fetch = originalFetch
  vi.unstubAllEnvs()
  deleteAllSecrets()
})
afterAll(teardownDb)

function seedMerchant(name: string): void {
  seedTransaction({
    accountId: 1,
    amountCents: -54321,
    createdAt: Date.UTC(2026, 8, 19),
    description: 'PRIVATE DESCRIPTION',
    counterpartyName: name,
    counterpartyIban: 'PRIVATE IBAN'
  })
  ensureCounterparties()
}

describe('provider integration', () => {
  it.each(['openai', 'anthropic'] as const)(
    'categorizes through %s with names only and the correct key',
    async (provider) => {
      seedMerchant('Mystery Merchant')
      const id = provider === 'openai' ? 'gpt-5.6-luna' : 'claude-haiku-4-5'
      setSetting('ai.provider', provider)
      setSetting(`ai.categorizationModel.${provider}`, id)
      fetchMock.mockResolvedValueOnce(
        (provider === 'openai' ? openaiObject : anthropicObject)([
          { name: 'Mystery Merchant', category: 'shopping' }
        ])
      )
      expect(await aiCategorize()).toEqual({ categorized: 1, skipped: null })
      expect(counterpartyCategory('Mystery Merchant')).toBe('shopping')
      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe(
        provider === 'openai'
          ? 'https://api.openai.com/v1/responses'
          : 'https://api.anthropic.com/v1/messages'
      )
      const headers = new Headers(init?.headers)
      expect(headers.get(provider === 'openai' ? 'authorization' : 'x-api-key')).toBe(
        provider === 'openai' ? `Bearer ${openaiKey}` : anthropicKey
      )
      const bodyText = String(init?.body)
      const body = JSON.parse(bodyText)
      expect(body.model).toBe(id)
      expect(bodyText).toContain('Mystery Merchant')
      for (const privateValue of [
        'PRIVATE DESCRIPTION',
        'PRIVATE IBAN',
        '54321',
        '2026-09-19',
        openaiKey,
        anthropicKey
      ])
        expect(bodyText).not.toContain(privateValue)
      if (provider === 'openai') {
        expect(body.store).toBe(false)
        expect(body.text.format.type).toBe('json_schema')
        expect(body.reasoning.effort).toBe('low')
      }
    }
  )

  it('ignores invented names and duplicate assignments and preserves edits made during a batch', async () => {
    seedMerchant('Merchant A')
    seedMerchant('Merchant B')
    seedMerchant('Jumbo')
    fetchMock.mockImplementationOnce(async () => {
      setCounterpartyCategory('Merchant B', 'business_expenses')
      return openaiObject([
        { name: 'Merchant A', category: 'shopping' },
        { name: 'Merchant A', category: 'dining' },
        { name: 'Merchant B', category: 'dining' },
        { name: 'Jumbo', category: 'dining' },
        { name: 'Invented', category: 'shopping' }
      ])
    })
    expect(await aiCategorize()).toEqual({ categorized: 1, skipped: null })
    expect(counterpartyCategory('Merchant A')).toBe('shopping')
    expect(counterpartyCategory('Merchant B')).toBe('business_expenses')
    expect(counterpartyCategory('Jumbo')).toBe('groceries')
    expect(counterpartyCategory('Invented')).toBe('other')
  })

  it('preserves a saved rule created while an AI batch is running', async () => {
    seedMerchant('Merchant A')
    fetchMock.mockImplementationOnce(async () => {
      createCategoryRule({
        pattern: 'Merchant A',
        matchType: 'equals',
        category: 'business_expenses'
      })
      return openaiObject([{ name: 'Merchant A', category: 'shopping' }])
    })
    expect(await aiCategorize()).toEqual({ categorized: 0, skipped: null })
    expect(counterpartyCategory('Merchant A')).toBe('business_expenses')
  })

  it('does not send names covered by saved rules to the model, even for Other', async () => {
    seedMerchant('Merchant A')
    createCategoryRule({ pattern: 'Merchant A', matchType: 'equals', category: 'other' })
    expect(await aiCategorize()).toEqual({ categorized: 0, skipped: null })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects invalid categories without writing changes and permits a retry', async () => {
    seedMerchant('Merchant A')
    fetchMock.mockResolvedValueOnce(openaiObject([{ name: 'Merchant A', category: 'invalid' }]))
    await expect(aiCategorize()).rejects.toThrow()
    expect(counterpartyCategory('Merchant A')).toBe('other')
    expect(isCategorizing()).toBe(false)
    fetchMock.mockResolvedValueOnce(openaiObject([{ name: 'Merchant A', category: 'shopping' }]))
    expect(await aiCategorize()).toEqual({ categorized: 1, skipped: null })
  })

  it.each(['openai', 'anthropic'] as const)(
    'makes no AI requests in local-only mode with %s',
    async (provider) => {
      seedMerchant('Merchant A')
      setSetting('ai.provider', provider)
      setSetting('ai.localOnly', 'true')
      expect(await aiCategorize()).toEqual({ categorized: 0, skipped: 'local-only mode' })
      await expect(streamChat('blocked', 'blocked', [], vi.fn())).rejects.toThrow('Local-only mode')
      expect(fetchMock).not.toHaveBeenCalled()
    }
  )

  it('requires the selected provider key rather than silently using another provider', async () => {
    seedMerchant('Merchant A')
    deleteAllSecrets()
    setSecret('ai.key.anthropic', anthropicKey)
    expect(await aiCategorize()).toEqual({ categorized: 0, skipped: 'no API key' })
    await expect(streamChat('missing-key', 'missing-key', [], vi.fn())).rejects.toThrow(
      'OpenAI API key'
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('streams Luna tool calls, executes them locally and sends the result back for the answer', async () => {
    const call = {
      type: 'function_call',
      id: 'fc_1',
      call_id: 'call_1',
      name: 'list_accounts',
      arguments: '{}',
      status: 'completed'
    }
    fetchMock
      .mockResolvedValueOnce(
        sse([
          {
            type: 'response.created',
            response: { id: 'resp_1', created_at: 1, model: 'gpt-5.6-luna' }
          },
          {
            type: 'response.output_item.added',
            output_index: 0,
            item: { ...call, status: 'in_progress', arguments: '' }
          },
          { type: 'response.output_item.done', output_index: 0, item: call },
          { type: 'response.completed', response: { usage } }
        ])
      )
      .mockResolvedValueOnce(openaiText())
    const events: ChatEvent[] = []
    await streamChat(
      'luna-chat',
      'luna-chat',
      [{ id: 'user_1', role: 'user', parts: [{ type: 'text', text: 'What is my balance?' }] }],
      (event) => events.push(event)
    )
    expect(events.filter((event) => event.type === 'error')).toEqual([])
    expect(events).toContainEqual({
      type: 'chunk',
      chunk: expect.objectContaining({
        type: 'tool-output-available',
        toolCallId: 'call_1',
        output: expect.arrayContaining([expect.objectContaining({ name: 'Daily', balance: 123 })])
      })
    })
    expect(events).toContainEqual({
      type: 'chunk',
      chunk: expect.objectContaining({ type: 'text-delta', delta: 'Your balance is €123.' })
    })
    expect(events.at(-1)).toEqual({ type: 'done' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const second = JSON.parse(String(fetchMock.mock.calls[1][1]?.body))
    expect(second.store).toBe(false)
    expect(second.model).toBe('gpt-5.6-luna')
    expect(second.reasoning.effort).toBe('medium')
    expect(second.input).toContainEqual(
      expect.objectContaining({
        type: 'function_call_output',
        call_id: 'call_1',
        output: expect.stringContaining('123')
      })
    )
  })

  it('continues streaming Claude chat with its own credentials', async () => {
    setSetting('ai.provider', 'anthropic')
    setSetting('ai.model.anthropic', 'claude-haiku-4-5')
    fetchMock.mockResolvedValueOnce(
      sse([
        {
          type: 'message_start',
          message: {
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'claude-haiku-4-5',
            content: [],
            usage: { input_tokens: 10, output_tokens: 0 }
          }
        },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'Hello from Claude.' }
        },
        { type: 'content_block_stop', index: 0 },
        {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: 5 }
        },
        { type: 'message_stop' }
      ])
    )
    const events: ChatEvent[] = []
    await streamChat(
      'claude-chat',
      'claude-chat',
      [{ id: 'user_1', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }],
      (event) => events.push(event)
    )
    expect(events).toContainEqual({
      type: 'chunk',
      chunk: expect.objectContaining({ type: 'text-delta', delta: 'Hello from Claude.' })
    })
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('x-api-key')).toBe(anthropicKey)
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).not.toHaveProperty('store')
  })
})
