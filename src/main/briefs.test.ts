import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDb, seedAccount, seedTransaction, teardownDb } from './__tests__/helpers'
import {
  briefEvidence,
  deleteAllBriefs,
  deleteBrief,
  generateBrief,
  getBrief,
  listBriefs
} from './briefs'
import { setSetting } from './settings'
import { deleteAllSecrets, setSecret } from './keychain'
import { setCounterpartyCategory } from './categories'
import { wipeFinancialData } from './bunq/sync'

const input = { month: '2026-09', scope: {} }
const now = new Date(2026, 8, 19, 12)
const narrative = {
  findings: [
    {
      title: 'Spending changed',
      explanation: 'The merchant mix accounts for the spending change.',
      factIds: ['f1']
    }
  ]
}
const fetchMock = vi.fn<typeof fetch>()
const originalFetch = globalThis.fetch
function response(object: unknown = narrative) {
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
        content: [{ type: 'output_text', text: JSON.stringify(object), annotations: [] }]
      }
    ],
    usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 }
  })
}
beforeEach(() => {
  resetDb()
  deleteAllSecrets()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  vi.stubEnv('OPENAI_API_KEY', '')
  vi.stubEnv('ANTHROPIC_API_KEY', '')
  setSecret('ai.key.openai', 'sk-openai-testing-key-1234567')
  setSetting('ai.provider', 'openai')
  setSetting('ai.model.openai', 'gpt-5.6-luna')
  setSetting('ai.categorizationModel.openai', 'gpt-5.6-luna')
  seedAccount({ id: 1, name: 'PRIVATE ACCOUNT', backfillDone: true, lastSyncedAt: now.getTime() })
  seedTransaction({
    id: 987654,
    accountId: 1,
    amountCents: -5000,
    counterpartyName: 'Bookshop',
    description: 'PRIVATE DESCRIPTION',
    counterpartyIban: 'PRIVATE IBAN',
    createdAt: new Date(2026, 8, 10).getTime()
  })
  fetchMock.mockReset().mockImplementation(async () => response())
  globalThis.fetch = fetchMock
})
afterEach(() => {
  globalThis.fetch = originalFetch
  vi.useRealTimers()
  vi.unstubAllEnvs()
  deleteAllSecrets()
})
afterAll(teardownDb)

describe('saved financial briefs', () => {
  it('uses the real Luna adapter with minimized facts and no stored provider response', async () => {
    const id = await generateBrief(input)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('https://api.openai.com/v1/responses')
    const body = JSON.parse(String(init?.body))
    expect(body.model).toBe('gpt-5.6-luna')
    expect(body.store).toBe(false)
    expect(body.text.format.type).toBe('json_schema')
    expect(String(init?.body)).toContain('Bookshop')
    for (const secret of [
      'PRIVATE ACCOUNT',
      'PRIVATE IBAN',
      'PRIVATE DESCRIPTION',
      '987654',
      'transactionIds',
      'accountId'
    ])
      expect(String(init?.body)).not.toContain(secret)
    expect(getBrief(id)).toMatchObject({
      model: 'gpt-5.6-luna',
      narrative,
      stale: false,
      snapshot: { scopeLabel: 'All accounts' }
    })
    expect(listBriefs()).toHaveLength(1)
  })
  it('honors the selected Anthropic analysis provider', async () => {
    setSecret('ai.key.anthropic', 'sk-ant-testing-key-1234567')
    setSetting('ai.provider', 'anthropic')
    setSetting('ai.model.anthropic', 'claude-haiku-4-5')
    fetchMock.mockImplementationOnce(async () =>
      Response.json({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-haiku-4-5',
        content: [{ type: 'text', text: JSON.stringify(narrative) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 }
      })
    )
    const id = await generateBrief(input)
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.anthropic.com/v1/messages')
    expect(getBrief(id)?.model).toBe('claude-haiku-4-5')
  })
  it('keeps old revisions and evidence unchanged after corrections and regeneration', async () => {
    const first = await generateBrief(input)
    const saved = getBrief(first)!
    setCounterpartyCategory('Bookshop', 'shopping')
    expect(getBrief(first)?.stale).toBe(true)
    expect(getBrief(first)?.snapshot).toEqual(saved.snapshot)
    const second = await generateBrief(input)
    expect(second).not.toBe(first)
    expect(getBrief(second)?.stale).toBe(false)
    expect(listBriefs().map((r) => r.id)).toEqual([second, first])
    expect(briefEvidence({ id: first, factId: 'f1', offset: 0 }).rows[0].category).toBe('other')
    expect(briefEvidence({ id: second, factId: 'f1', offset: 0 }).rows[0].category).toBe('shopping')
  })
  it('rejects unknown citations and preserves previous reports on provider failure', async () => {
    const id = await generateBrief(input)
    fetchMock.mockImplementationOnce(async () =>
      response({ findings: [{ ...narrative.findings[0], factIds: ['invented'] }] })
    )
    await expect(generateBrief(input)).rejects.toThrow('unknown fact')
    fetchMock.mockRejectedValue(new Error('Provider offline'))
    await expect(generateBrief(input)).rejects.toThrow()
    expect(listBriefs().map((r) => r.id)).toEqual([id])
  })
  it('rejects malformed output without saving', async () => {
    fetchMock.mockImplementation(async () => response({ findings: [] }))
    await expect(generateBrief(input)).rejects.toThrow()
    expect(listBriefs()).toHaveLength(0)
  })
  it('does not call a provider in local-only mode, without a key, or without period data', async () => {
    setSetting('ai.localOnly', 'true')
    await expect(generateBrief(input)).rejects.toThrow('Local-only')
    setSetting('ai.localOnly', 'false')
    deleteAllSecrets()
    await expect(generateBrief(input)).rejects.toThrow('API key')
    setSecret('ai.key.openai', 'sk-openai-testing-key-1234567')
    await expect(generateBrief({ month: '2025-01', scope: {} })).rejects.toThrow('No transactions')
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('reads reports and paginated evidence offline and validates evidence requests', async () => {
    for (let i = 0; i < 60; i++)
      seedTransaction({ accountId: 1, amountCents: -100, createdAt: now.getTime() - 10000 - i })
    const id = await generateBrief(input)
    setSetting('ai.localOnly', 'true')
    deleteAllSecrets()
    fetchMock.mockClear()
    expect(getBrief(id)).not.toBeNull()
    expect(briefEvidence({ id, factId: 'f1', offset: 0 })).toMatchObject({ total: 61 })
    expect(briefEvidence({ id, factId: 'f1', offset: 0 }).rows).toHaveLength(50)
    expect(briefEvidence({ id, factId: 'f1', offset: 50 }).rows).toHaveLength(11)
    expect(() => briefEvidence({ id, factId: 'missing', offset: 0 })).toThrow('Unknown')
    expect(() => briefEvidence({ id, factId: 'f1', offset: -1 })).toThrow()
    expect(() => getBrief(NaN)).toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
    deleteBrief(id)
    expect(getBrief(id)).toBeNull()
  })
  it('prevents concurrent requests and data wipes from resurrecting a report', async () => {
    let resolve!: (response: Response) => void
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((r) => {
          resolve = r
        })
    )
    const pending = generateBrief(input)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    await expect(generateBrief(input)).rejects.toThrow('already being generated')
    deleteAllBriefs()
    resolve(response())
    await expect(pending).rejects.toThrow()
    expect(listBriefs()).toHaveLength(0)
    // The in-flight lock is released on failure.
    expect(await generateBrief(input)).toBeGreaterThan(0)
  })
  it('removes stored financial reports when disconnecting with data deletion', async () => {
    await generateBrief(input)
    wipeFinancialData()
    expect(listBriefs()).toHaveLength(0)
  })
  it('does not save a generation if local-only mode was enabled while it ran', async () => {
    fetchMock.mockImplementationOnce(async () => {
      setSetting('ai.localOnly', 'true')
      return response()
    })
    await expect(generateBrief(input)).rejects.toThrow('Local-only')
    expect(listBriefs()).toHaveLength(0)
  })
})
