import { createVerify } from 'crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connect, getContext, clearContext, request, BunqApiError } from './api'
import { getSecret } from '../keychain'
import { resetDb, teardownDb } from '../__tests__/helpers'

type Call = { url: string; method: string; headers: Record<string, string>; body: string }

/** A fake bunq that records every call and answers the three registration endpoints. */
function fakeBunq(overrides: Partial<Record<string, () => Response>> = {}) {
  const calls: Call[] = []
  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

  const handlers: Record<string, () => Response> = {
    'POST /installation': () =>
      json(200, { Response: [{ Id: { id: 11 } }, { Token: { token: 'install-token' } }] }),
    'POST /device-server': () => json(200, { Response: [{ Id: { id: 22 } }] }),
    'POST /session-server': () =>
      json(200, {
        Response: [
          { Id: { id: 33 } },
          { Token: { token: 'session-token' } },
          { UserPerson: { id: 44, session_timeout: 3600 } }
        ]
      }),
    ...overrides
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const path = new URL(url).pathname.replace(/^\/v1/, '')
    const method = init?.method ?? 'GET'
    calls.push({
      url,
      method,
      headers: init?.headers as Record<string, string>,
      body: (init?.body as string | undefined) ?? ''
    })
    const handler = handlers[`${method} ${path}`]
    if (!handler) return json(404, { Error: [{ error_description: `no handler for ${path}` }] })
    return handler()
  })
  return { calls, fetchMock }
}

function verify(body: string, signatureB64: string, publicKeyPem: string): boolean {
  return createVerify('RSA-SHA256').update(body).verify(publicKeyPem, signatureB64, 'base64')
}

const originalFetch = globalThis.fetch

beforeEach(() => {
  resetDb()
  clearContext()
})
afterEach(() => {
  globalThis.fetch = originalFetch
})
afterAll(() => teardownDb())

describe('connect', () => {
  it('registers a keypair, signs every body, and stores secrets only in the keychain', async () => {
    const bunq = fakeBunq()
    globalThis.fetch = bunq.fetchMock as unknown as typeof fetch

    const context = await connect('my-api-key', 'sandbox')

    expect(bunq.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'POST /v1/installation',
      'POST /v1/device-server',
      'POST /v1/session-server'
    ])
    expect(bunq.calls.every((c) => c.url.startsWith('https://public-api.sandbox.bunq.com/'))).toBe(
      true
    )

    // The installation body carries the public key that must verify later signatures.
    const [installation, device, session] = bunq.calls
    const publicKey = (JSON.parse(installation.body) as { client_public_key: string })
      .client_public_key
    expect(publicKey).toMatch(/^-----BEGIN PUBLIC KEY-----/)
    expect(installation.headers['X-Bunq-Client-Signature']).toBeUndefined()
    expect(installation.headers['X-Bunq-Client-Authentication']).toBeUndefined()

    expect(device.headers['X-Bunq-Client-Authentication']).toBe('install-token')
    expect(verify(device.body, device.headers['X-Bunq-Client-Signature'], publicKey)).toBe(true)
    expect(JSON.parse(device.body)).toEqual({
      description: 'open-bunq',
      secret: 'my-api-key',
      permitted_ips: ['*']
    })

    expect(session.headers['X-Bunq-Client-Authentication']).toBe('install-token')
    expect(verify(session.body, session.headers['X-Bunq-Client-Signature'], publicKey)).toBe(true)
    expect(JSON.parse(session.body)).toEqual({ secret: 'my-api-key' })

    // A tampered body must not verify with the same signature.
    expect(verify(device.body + ' ', device.headers['X-Bunq-Client-Signature'], publicKey)).toBe(
      false
    )

    // Every request carries a fresh request id and our user agent.
    const ids = new Set(bunq.calls.map((c) => c.headers['X-Bunq-Client-Request-Id']))
    expect(ids.size).toBe(3)
    expect(device.headers['User-Agent']).toMatch(/^open-bunq\//)

    // Non-secret state lands in SQLite; secrets go to the keychain.
    expect(context).toMatchObject({
      environment: 'sandbox',
      installationId: 11,
      deviceId: 22,
      userId: 44
    })
    expect(context.sessionExpiresAt).toBeGreaterThan(Date.now() + 3000_000)
    expect(getSecret('bunq.apiKey')).toBe('my-api-key')
    expect(getSecret('bunq.installationToken')).toBe('install-token')
    expect(getSecret('bunq.sessionToken')).toBe('session-token')
    expect(getSecret('bunq.privateKeyPem')).toMatch(/^-----BEGIN PRIVATE KEY-----/)
    expect(JSON.stringify(getContext())).not.toContain('my-api-key')
    expect(JSON.stringify(getContext())).not.toContain('token')
  })

  it('surfaces the bunq error description and leaves nothing behind when installation fails', async () => {
    const bunq = fakeBunq({
      'POST /installation': () =>
        new Response(JSON.stringify({ Error: [{ error_description: 'Bad public key' }] }), {
          status: 400
        })
    })
    globalThis.fetch = bunq.fetchMock as unknown as typeof fetch
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(connect('key', 'production')).rejects.toThrow('Bad public key')
    expect(bunq.calls[0].url).toBe('https://api.bunq.com/v1/installation')
    expect(getContext()).toBeNull()
    expect(getSecret('bunq.apiKey')).toBeNull()
  })
})

describe('request', () => {
  it('reuses a fresh session and signs authenticated calls with the session token', async () => {
    const bunq = fakeBunq({
      'GET /user': () => new Response(JSON.stringify({ Response: [{ UserPerson: { id: 44 } }] }))
    })
    globalThis.fetch = bunq.fetchMock as unknown as typeof fetch
    await connect('my-api-key', 'sandbox')
    bunq.calls.length = 0

    const result = await request('GET', '/user')
    expect(result.Response).toEqual([{ UserPerson: { id: 44 } }])
    expect(bunq.calls).toHaveLength(1)
    expect(bunq.calls[0].headers['X-Bunq-Client-Authentication']).toBe('session-token')
    expect(bunq.calls[0].headers['X-Bunq-Client-Signature']).toBeUndefined()
  })

  it('opens a new session once after a 401 and retries', async () => {
    let userCalls = 0
    const bunq = fakeBunq({
      'GET /user': () => {
        userCalls++
        return userCalls === 1
          ? new Response(JSON.stringify({ Error: [{ error_description: 'expired' }] }), {
              status: 401
            })
          : new Response(JSON.stringify({ Response: [{ UserPerson: { id: 44 } }] }))
      }
    })
    globalThis.fetch = bunq.fetchMock as unknown as typeof fetch
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await connect('my-api-key', 'sandbox')
    bunq.calls.length = 0

    await request('GET', '/user')
    expect(bunq.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'GET /v1/user',
      'POST /v1/session-server',
      'GET /v1/user'
    ])
  })

  it('refuses to run when not connected', async () => {
    await expect(request('GET', '/user')).rejects.toThrow('bunq is not connected')
  })

  it('throws a typed error with the status for non-retryable failures', async () => {
    const bunq = fakeBunq({
      'GET /user': () => new Response('{"Error":[{"error_description":"nope"}]}', { status: 403 })
    })
    globalThis.fetch = bunq.fetchMock as unknown as typeof fetch
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await connect('my-api-key', 'sandbox')

    const error = await request('GET', '/user').catch((e) => e)
    expect(error).toBeInstanceOf(BunqApiError)
    expect(error.status).toBe(403)
    expect(error.message).toBe('nope')
  })
})
