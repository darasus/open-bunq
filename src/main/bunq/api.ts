import { createSign, generateKeyPairSync, randomUUID } from 'crypto'
import { eq } from 'drizzle-orm'
import { app } from 'electron'
import type { BunqEnvironment } from '../../shared/ipc'
import { getDb } from '../db'
import { bunqContext } from '../db/schema'
import { deleteSecrets, getSecret, setSecret } from '../keychain'

/**
 * Minimal bunq API client for the main process.
 *
 * Auth model (see docs/PLAN.md §7):
 *   POST /installation   register our RSA public key      → installation token
 *   POST /device-server  bind the API key to this device   → device id
 *   POST /session-server open a session                    → session token (expires)
 * Every request body is signed with the RSA private key (SHA256, PKCS#1 v1.5).
 * All secrets live in the OS keychain; only ids and expiry go to SQLite.
 */

const BASE_URLS: Record<BunqEnvironment, string> = {
  sandbox: 'https://public-api.sandbox.bunq.com/v1',
  production: 'https://api.bunq.com/v1'
}

const USER_AGENT = `open-bunq/${app.getVersion()}`
const SESSION_RENEW_MARGIN_MS = 60_000
const DEFAULT_SESSION_TIMEOUT_S = 60 * 60

// bunq allows roughly 70–140 requests per 30 seconds on data endpoints.
// Two per second stays well inside that and keeps 429s rare.
const MIN_INTERVAL_MS = 500
let lastRequestAt = 0

type BunqItem = Record<string, unknown>
export type BunqResponse<T = BunqItem> = { Response: T[]; Pagination?: Pagination }
export type Pagination = {
  older_url: string | null
  newer_url: string | null
  future_url: string | null
}

export class BunqApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message)
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function throttle(): Promise<void> {
  const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now()
  if (wait > 0) await sleep(wait)
  lastRequestAt = Date.now()
}

function baseHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache',
    'User-Agent': USER_AGENT,
    'X-Bunq-Language': 'en_US',
    'X-Bunq-Region': 'nl_NL',
    'X-Bunq-Geolocation': '0 0 0 0 000',
    'X-Bunq-Client-Request-Id': randomUUID()
  }
}

function sign(body: string, privateKeyPem: string): string {
  return createSign('RSA-SHA256').update(body).sign(privateKeyPem, 'base64')
}

function extractError(status: number, text: string): BunqApiError {
  try {
    const parsed = JSON.parse(text) as { Error?: { error_description?: string }[] }
    const description = parsed.Error?.map((e) => e.error_description)
      .filter(Boolean)
      .join('; ')
    if (description) return new BunqApiError(status, description)
  } catch {
    // fall through
  }
  return new BunqApiError(status, `bunq API error ${status}`)
}

type RawRequest = {
  environment: BunqEnvironment
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  path: string
  body?: unknown
  authToken?: string
  privateKeyPem?: string
}

/** One HTTP call with throttling and exponential backoff on 429 and 5xx. No session logic. */
async function rawRequest<T = BunqItem>(req: RawRequest): Promise<BunqResponse<T>> {
  const headers = baseHeaders()
  const bodyString = req.body === undefined ? '' : JSON.stringify(req.body)
  if (req.authToken) headers['X-Bunq-Client-Authentication'] = req.authToken
  if (bodyString && req.privateKeyPem)
    headers['X-Bunq-Client-Signature'] = sign(bodyString, req.privateKeyPem)

  for (let attempt = 0; ; attempt++) {
    await throttle()
    const response = await fetch(`${BASE_URLS[req.environment]}${req.path}`, {
      method: req.method,
      headers,
      body: bodyString || undefined
    })
    const text = await response.text()
    const retryable = response.status === 429 || response.status >= 500
    if (retryable && attempt < 5) {
      await sleep(2_000 * 2 ** attempt)
      continue
    }
    if (!response.ok) {
      console.error('[bunq]', req.method, req.path, response.status, text.slice(0, 300))
      throw extractError(response.status, text)
    }
    return JSON.parse(text) as BunqResponse<T>
  }
}

function pick<T>(items: BunqItem[], key: string): T | undefined {
  const item = items.find((entry) => key in entry)
  return item ? (item[key] as T) : undefined
}

// ---------------------------------------------------------------------------
// Context: what we know about the current connection (non-secret part in SQLite)

export type BunqContextRow = typeof bunqContext.$inferSelect

export function getContext(): BunqContextRow | null {
  return getDb().select().from(bunqContext).where(eq(bunqContext.id, 1)).get() ?? null
}

function saveContext(
  values: Partial<Omit<BunqContextRow, 'id'>> & Pick<BunqContextRow, 'environment'>
): void {
  getDb()
    .insert(bunqContext)
    .values({ id: 1, ...values })
    .onConflictDoUpdate({ target: bunqContext.id, set: values })
    .run()
}

export function clearContext(): void {
  getDb().delete(bunqContext).where(eq(bunqContext.id, 1)).run()
  deleteSecrets([
    'bunq.apiKey',
    'bunq.privateKeyPem',
    'bunq.installationToken',
    'bunq.sessionToken'
  ])
}

// ---------------------------------------------------------------------------
// Connect flow

export async function createSandboxApiKey(): Promise<string> {
  const result = await rawRequest<{ ApiKey?: { api_key: string } }>({
    environment: 'sandbox',
    method: 'POST',
    path: '/sandbox-user-person'
  })
  const key = pick<{ api_key: string }>(result.Response as BunqItem[], 'ApiKey')?.api_key
  if (!key) throw new Error('Sandbox did not return an API key')
  return key
}

/** Full registration. Only ever called from the Connect flow, since bunq limits these endpoints to ~10/day. */
export async function connect(
  apiKey: string,
  environment: BunqEnvironment
): Promise<BunqContextRow> {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  })

  const installation = await rawRequest({
    environment,
    method: 'POST',
    path: '/installation',
    body: { client_public_key: publicKey }
  })
  const installationToken = pick<{ token: string }>(installation.Response, 'Token')?.token
  const installationId = pick<{ id: number }>(installation.Response, 'Id')?.id
  if (!installationToken || !installationId) throw new Error('Installation did not return a token')

  const device = await rawRequest({
    environment,
    method: 'POST',
    path: '/device-server',
    authToken: installationToken,
    privateKeyPem: privateKey,
    body: { description: 'open-bunq', secret: apiKey, permitted_ips: ['*'] }
  })
  const deviceId = pick<{ id: number }>(device.Response, 'Id')?.id
  if (!deviceId) throw new Error('Device registration did not return an id')

  // Persist before opening the session so a failure there does not force a re-install.
  setSecret('bunq.apiKey', apiKey)
  setSecret('bunq.privateKeyPem', privateKey)
  setSecret('bunq.installationToken', installationToken)
  saveContext({
    environment,
    installationId,
    deviceId,
    userId: null,
    sessionExpiresAt: null,
    connectedAt: Date.now(),
    lastSyncedAt: null
  })

  await openSession()
  const context = getContext()
  if (!context) throw new Error('Context missing after connect')
  return context
}

type SessionUser = { id: number; session_timeout?: number }

async function openSession(): Promise<string> {
  const context = getContext()
  const apiKey = getSecret('bunq.apiKey')
  const privateKeyPem = getSecret('bunq.privateKeyPem')
  const installationToken = getSecret('bunq.installationToken')
  if (!context || !apiKey || !privateKeyPem || !installationToken) {
    throw new Error('bunq is not connected')
  }

  const session = await rawRequest({
    environment: context.environment,
    method: 'POST',
    path: '/session-server',
    authToken: installationToken,
    privateKeyPem,
    body: { secret: apiKey }
  })
  const token = pick<{ token: string }>(session.Response, 'Token')?.token
  if (!token) throw new Error('Session did not return a token')

  const user =
    pick<SessionUser>(session.Response, 'UserPerson') ??
    pick<SessionUser>(session.Response, 'UserCompany') ??
    pick<{ id: number; requested_by_user?: Record<string, SessionUser> }>(
      session.Response,
      'UserApiKey'
    )
  const timeoutS = (user as SessionUser | undefined)?.session_timeout ?? DEFAULT_SESSION_TIMEOUT_S

  let userId = context.userId
  if (user && 'session_timeout' in user) {
    userId = user.id
  } else if (user && 'requested_by_user' in user && user.requested_by_user) {
    userId = Object.values(user.requested_by_user)[0]?.id ?? userId
  }

  setSecret('bunq.sessionToken', token)
  saveContext({
    environment: context.environment,
    userId,
    sessionExpiresAt: Date.now() + timeoutS * 1000
  })
  return token
}

async function getSessionToken(): Promise<string> {
  const context = getContext()
  const token = getSecret('bunq.sessionToken')
  const fresh =
    context?.sessionExpiresAt && context.sessionExpiresAt - SESSION_RENEW_MARGIN_MS > Date.now()
  if (token && fresh) return token
  return openSession()
}

// ---------------------------------------------------------------------------
// Authenticated requests

/** Authenticated request with automatic session renewal on expiry or 401. */
export async function request<T = BunqItem>(
  method: RawRequest['method'],
  path: string,
  body?: unknown
): Promise<BunqResponse<T>> {
  const context = getContext()
  const privateKeyPem = getSecret('bunq.privateKeyPem')
  if (!context || !privateKeyPem) throw new Error('bunq is not connected')

  const attempt = async (token: string): Promise<BunqResponse<T>> =>
    rawRequest<T>({
      environment: context.environment,
      method,
      path,
      body,
      authToken: token,
      privateKeyPem
    })

  try {
    return await attempt(await getSessionToken())
  } catch (error) {
    if (error instanceof BunqApiError && error.status === 401) {
      return attempt(await openSession())
    }
    throw error
  }
}

export async function requireUserId(): Promise<number> {
  const context = getContext()
  if (context?.userId) return context.userId
  await openSession()
  const refreshed = getContext()
  if (!refreshed?.userId) {
    // Fall back to listing users; the API key's own user comes first.
    const users = await request('GET', '/user')
    const user =
      pick<{ id: number }>(users.Response, 'UserPerson') ??
      pick<{ id: number }>(users.Response, 'UserCompany')
    if (!user) throw new Error('Could not determine the bunq user id')
    saveContext({ environment: refreshed?.environment ?? 'production', userId: user.id })
    return user.id
  }
  return refreshed.userId
}

export type BunqUser = { id: number; kind: 'person' | 'company' }

/** Every user the API key can act for. A personal key that was granted business access sees both. */
export async function listUsers(): Promise<BunqUser[]> {
  const result = await request('GET', '/user')
  const users: BunqUser[] = []
  for (const item of result.Response) {
    const person = item['UserPerson'] as { id: number } | undefined
    const company = item['UserCompany'] as { id: number } | undefined
    if (person) users.push({ id: person.id, kind: 'person' })
    if (company) users.push({ id: company.id, kind: 'company' })
  }
  if (users.length === 0) users.push({ id: await requireUserId(), kind: 'person' })
  return users
}

export function markSynced(): void {
  const context = getContext()
  if (context) saveContext({ environment: context.environment, lastSyncedAt: Date.now() })
}

/**
 * Sandbox only. bunq's sandbox ships a "Sugar Daddy" counterparty that pays any request,
 * which is the documented way to get test money. Refused outside the sandbox.
 */
export async function requestSandboxTopUp(accountId: number): Promise<void> {
  const context = getContext()
  if (context?.environment !== 'sandbox')
    throw new Error('Test money is only available in the sandbox')
  const userId = await requireUserId()
  await request('POST', `/user/${userId}/monetary-account/${accountId}/request-inquiry`, {
    amount_inquired: { value: '500.00', currency: 'EUR' },
    counterparty_alias: { type: 'EMAIL', value: 'sugardaddy@bunq.com', name: 'Sugar Daddy' },
    description: 'open-bunq sandbox top-up',
    allow_bunqme: false
  })
}
